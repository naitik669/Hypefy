import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { afterFailure, heldFiles, resumeFrom, type Landed } from "@/lib/post-resume";

/**
 * Retry carries on from where a post upload stopped, instead of throwing
 * away the photos that had landed and sending every one again.
 */

const photo = (n: number): Landed => ({
  slot: { kind: "image", url: `https://x/p${n}.jpg`, alt: null },
  files: [
    { bucket: "post-images", path: `u/p${n}.jpg` },
    { bucket: "post-images", path: `u/p${n}-thumb.jpg` },
  ],
});

describe("resumeFrom", () => {
  it("a first try starts at the first file", () => {
    expect(resumeFrom(4, undefined)).toEqual({ start: 0, slots: [], stored: [] });
    expect(resumeFrom(4, [])).toEqual({ start: 0, slots: [], stored: [] });
  });

  it("a retry starts after the files that landed, keeping them in order", () => {
    const r = resumeFrom(4, [photo(1), photo(2)]);
    expect(r.start).toBe(2);
    expect(r.slots.map((s) => s.url)).toEqual(["https://x/p1.jpg", "https://x/p2.jpg"]);
    // Still counted as stored, so a later failure or Cancel can take them out.
    expect(r.stored).toHaveLength(4);
  });

  it("every file landed: nothing left to send, only the row to write", () => {
    expect(resumeFrom(2, [photo(1), photo(2)]).start).toBe(2);
  });

  it("a kept list longer than the post is not trusted", () => {
    expect(resumeFrom(1, [photo(1), photo(2)])).toEqual({ start: 0, slots: [], stored: [] });
  });
});

describe("afterFailure", () => {
  const landed = [photo(1), photo(2)];
  const half = { bucket: "post-images", path: "u/p3.jpg" };
  const stored = [...landed.flatMap((l) => l.files), half];

  it("a failure Retry can fix keeps the whole files and takes out the half-sent one", () => {
    const r = afterFailure(stored, landed, true);
    expect(r.keep).toEqual(landed);
    expect(r.discard).toEqual([half]);
  });

  it("Cancel or a failure Retry can't fix takes out everything", () => {
    const r = afterFailure(stored, landed, false);
    expect(r.keep).toEqual([]);
    expect(r.discard).toEqual(stored);
  });

  it("dismissing takes out every file that was kept", () => {
    expect(heldFiles(landed)).toEqual(landed.flatMap((l) => l.files));
    expect(heldFiles(undefined)).toEqual([]);
  });
});

/** Source without comments or imports, so neither can satisfy a check. */
const code = (p: string) =>
  readFileSync(p, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/^import[\s\S]*?;$/gm, "");

describe("the post upload uses it", () => {
  const up = code("src/components/upload/UploadProvider.tsx");
  const run = up.slice(up.indexOf("const runPost = useCallback"), up.indexOf("const runShot = useCallback"));

  it("starts the loop where the last try stopped", () => {
    expect(run).toContain("const resume = resumeFrom(a.files.length, a.done);");
    expect(run).toContain("stored.push(...resume.stored);");
    expect(run).toContain("const slots: PostSlot[] = [...resume.slots];");
    expect(run).toContain("for (let i = resume.start; i < a.files.length; i++) {");
  });

  it("records each whole file as it lands, photo and clip alike", () => {
    expect(run.match(/landed\.push\(\{ slot, files: stored\.slice\(before\) \}\);/g) ?? []).toHaveLength(2);
  });

  it("keeps them for Retry only when Retry can work, and takes the rest out", () => {
    const fail = run.slice(run.indexOf("} catch (err) {"));
    expect(fail).toContain("const retryable = !isCancelled(err) && worthRetrying(err);");
    expect(fail).toContain("const split = afterFailure(stored, landed, retryable);");
    expect(fail).toContain("await discardUploaded(supabase, split.discard);");
    expect(fail).toContain("const again: PostUpload = { ...a, done: split.keep };");
    expect(fail).toContain("post: again,");
  });

  it("and writes them down, so a banner after a restart can still clean up", () => {
    const fail = run.slice(run.indexOf("} catch (err) {"));
    expect(fail).toContain("if (split.keep.length) void keepPending({ ...pending, done: split.keep });");
  });

  it("dismissing the banner takes them out", () => {
    const fn = up.slice(up.indexOf("const dismissFailed = useCallback"));
    expect(fn.slice(0, 500)).toContain('if (failed?.kind === "post") void discardUploaded(supabase, heldFiles(failed.post.done));');
  });
});
