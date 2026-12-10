import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createUploadLine } from "@/lib/upload-line";

/**
 * Two uploads at once used to share one bar, one Cancel switch and one
 * resume record, so each could wreck the other. They run in turn now.
 */

/** An upload that finishes when told to. */
function gate() {
  let open!: () => void;
  let fail!: () => void;
  const done = new Promise<void>((res, rej) => {
    open = res;
    fail = () => rej(new Error("upload failed"));
  });
  return { done, open, fail };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("createUploadLine", () => {
  it("runs one upload at a time, in the order they came", async () => {
    const started: string[] = [];
    const gates: Record<string, ReturnType<typeof gate>> = { a: gate(), b: gate(), c: gate() };
    const line = createUploadLine<string>((j) => {
      started.push(j);
      return gates[j].done;
    }, () => {});

    line.add("a");
    line.add("b");
    line.add("c");
    expect(started).toEqual(["a"]);
    expect(line.busy).toBe(true);

    gates.a.open();
    await tick();
    expect(started).toEqual(["a", "b"]);
    gates.b.open();
    await tick();
    expect(started).toEqual(["a", "b", "c"]);
    gates.c.open();
    await tick();
    expect(line.busy).toBe(false);
  });

  it("says how many are waiting behind the running one", async () => {
    const counts: number[] = [];
    const g = { a: gate(), b: gate() };
    const line = createUploadLine<"a" | "b">((j) => g[j].done, (n) => counts.push(n));
    line.add("a"); // added (1), then taken (0)
    line.add("b"); // waiting behind a (1)
    expect(counts).toEqual([1, 0, 1]);
    g.a.open();
    await tick();
    expect(counts.at(-1)).toBe(0);
  });

  it("a failed upload doesn't stop the ones behind it", async () => {
    const started: string[] = [];
    const g = { a: gate(), b: gate() };
    const line = createUploadLine<"a" | "b">((j) => {
      started.push(j);
      return g[j].done;
    }, () => {});
    line.add("a");
    line.add("b");
    g.a.fail();
    await tick();
    expect(started).toEqual(["a", "b"]);
  });

  it("runs the newest work it was given, not the first", async () => {
    const seen: string[] = [];
    const line = createUploadLine<string>(async (j) => {
      seen.push(`old:${j}`);
    }, () => {});
    line.setRun(async (j) => {
      seen.push(`new:${j}`);
    });
    line.add("x");
    await tick();
    expect(seen).toEqual(["new:x"]);
  });
});

/** Source without comments or imports, so neither can satisfy a check. */
const code = (p: string) =>
  readFileSync(p, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/^import[\s\S]*?;$/gm, "");

describe("the uploader queues through it", () => {
  const up = code("src/components/upload/UploadProvider.tsx");
  const status = code("src/components/upload/UploadStatus.tsx");

  it("sharing a post or a Shot adds it to the line instead of starting it", () => {
    expect(up).toContain('const uploadPost = useCallback((a: PostUpload) => enqueue({ kind: "post", post: a }), [enqueue]);');
    expect(up).toContain('const uploadShot = useCallback((a: ShotUpload) => enqueue({ kind: "shot", shot: a }), [enqueue]);');
    expect(up).toContain("const enqueue = line.add;");
    expect(up).toContain('line.setRun((j) => (j.kind === "post" ? runPost(j.post) : runShot(j.shot)));');
  });

  it("starting an upload no longer wipes an earlier one's failure", () => {
    for (const name of ["const runPost = useCallback", "const runShot = useCallback"]) {
      const head = up.slice(up.indexOf(name), up.indexOf(name) + 300);
      expect(head, name).not.toContain("setFailed(null)");
    }
    const retry = up.slice(up.indexOf("const retryUpload = useCallback"));
    expect(retry.slice(0, 200)).toContain("setFailed(null);");
  });

  // Changed 9 Dec 2026. This guarded a race: the bar was cleared 700ms after
  // an upload finished, and a newer upload starting inside that gap had its
  // live bar hidden, so the timer checked a job counter first. The timer is
  // gone (the bar now clears with the toast, see
  // upload-bar-after-share.test.ts), and with it the race. What is left to
  // hold is that nothing clears the bar later, on a timer, at all.
  it("nothing clears the bar on a timer, so a newer upload's bar is never hidden", () => {
    // Each timer's body: the 160 characters after it opens.
    const timers = [...up.matchAll(/setTimeout\(/g)].map((m) => up.slice(m.index, m.index + 160));
    expect(timers.filter((t) => t.includes("setProgress("))).toEqual([]);
    expect(up).toContain("const finishBar = () => {\n    stopTrickle();\n    setProgress(null);\n  };");
  });

  it("dismissing a failure leaves the running upload's resume record alone", () => {
    const fn = up.slice(up.indexOf("const dismissFailed = useCallback"));
    expect(fn.slice(0, 200)).toContain("if (!line.busy) void clearPending();");
  });

  it("the tray says how many are waiting", () => {
    expect(status).toContain("{waiting > 0 && (");
    expect(status).toContain('{waiting === 1 ? "1 more waiting" : `${waiting} more waiting`}');
  });
});
