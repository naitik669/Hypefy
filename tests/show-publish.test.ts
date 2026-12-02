import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { publishShow, publishFailureMessage } from "@/lib/show-publish";

// Node cannot decode a frame; capturing one would only wait out its timeout.
vi.mock("@/lib/video-poster", () => ({ capturePoster: async () => { throw new Error("no decoder"); } }));

const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");

// The read policy that let a Show's own author see it during INSERT ...
// RETURNING (0187) is covered in show-audience.test.ts.

/** A Supabase client that records what was asked of it. */
function fakeClient({ upload = null, insert = null, hide = null }: { upload?: unknown; insert?: unknown; hide?: unknown } = {}) {
  const calls: string[] = [];
  const removed: string[][] = [];
  const bucket = {
    upload: vi.fn(async (path: string) => (calls.push(`upload ${path}`), { error: upload })),
    getPublicUrl: (path: string) => ({ data: { publicUrl: `https://cdn/${path}` } }),
    remove: vi.fn(async (paths: string[]) => (removed.push(paths), calls.push("remove"), { error: null })),
  };
  const inserted: Record<string, unknown>[] = [];
  const client = {
    storage: { from: () => bucket },
    from: (table: string) => ({
      insert: (row: Record<string, unknown> | Record<string, unknown>[]) => {
        calls.push(`insert ${table}`);
        if (table === "shows") inserted.push(row as Record<string, unknown>);
        if (table === "show_hidden_from") return Promise.resolve({ error: hide });
        return {
          select: () => ({
            single: async () => (insert ? { data: null, error: insert } : { data: { id: "show-1" }, error: null }),
          }),
        };
      },
      delete: () => ({ eq: async () => (calls.push(`delete ${table}`), { error: null }) }),
    }),
  };
  return { client: client as never, calls, removed, inserted };
}

const photo = new File(["x"], "a.jpg", { type: "image/jpeg" });
const draft = {
  userId: "u1",
  file: photo,
  caption: "  hi @sam  ",
  track: null,
  layers: [],
  audience: "everyone" as const,
  hiddenFrom: [],
};

describe("publishShow", () => {
  it("uploads into the author's folder, then writes the row with the caption's mentions", async () => {
    const f = fakeClient();
    const r = await publishShow(f.client, draft);
    expect(r).toEqual({ ok: true, id: "show-1" });
    expect(f.calls[0]).toMatch(/^upload u1\/\d+\.jpg$/);
    expect(f.inserted[0]).toMatchObject({ user_id: "u1", caption: "hi @sam", mentions: ["sam"], audience: "everyone" });
  });

  it("gives each Show of an album its own file", async () => {
    const f = fakeClient();
    await publishShow(f.client, draft, 3);
    expect(f.calls[0]).toMatch(/^upload u1\/\d+-3\.jpg$/);
  });

  // Taken back through the server now (media-release), not by a browser
  // remove, which has silently removed nothing in show-media since 23 Oct.
  const released = () => {
    const files: { bucket: string; path: string }[][] = [];
    return { files, release: async (f: { bucket: string; path: string }[]) => void files.push(f) };
  };

  it("a refused row takes its upload back down", async () => {
    const f = fakeClient({ insert: { code: "42501" } });
    const r0 = released();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await publishShow(f.client, draft, 0, r0.release);
    expect(r).toEqual({ ok: false, reason: "insert" });
    expect(r0.files).toHaveLength(1);
    expect(r0.files[0]).toEqual([{ bucket: "show-media", path: expect.stringMatching(/^u1\/\d+\.jpg$/) }]);
    expect(f.removed).toHaveLength(0);
  });

  it("a failed upload writes nothing", async () => {
    const f = fakeClient({ upload: { message: "413" } });
    const r = await publishShow(f.client, draft);
    expect(r).toEqual({ ok: false, reason: "upload" });
    expect(f.calls.some((c) => c.startsWith("insert"))).toBe(false);
  });

  it("if who it is hidden from cannot be written, the Show comes back down with its file", async () => {
    const f = fakeClient({ hide: { message: "nope" } });
    const r0 = released();
    const r = await publishShow(f.client, { ...draft, hiddenFrom: ["u2"] }, 0, r0.release);
    expect(r).toEqual({ ok: false, reason: "hidden" });
    expect(f.calls).toContain("delete shows");
    expect(r0.files).toHaveLength(1);
  });

  it("says what went wrong in words", () => {
    expect(publishFailureMessage("upload")).toContain("connection");
    expect(publishFailureMessage("hidden")).toContain("Nothing was posted");
  });

  it("the single-Show preview publishes through it", () => {
    const src = read("src/components/create/ShotPreview.tsx");
    expect(src).toContain("const result = await publishShow(supabase, {");
    expect(src).not.toContain('from("shows").insert');
  });
});

/**
 * A photo Show went up exactly as picked. Posts have long been shrunk to
 * 2048px first (shrinkForUpload); Shows never were, and on 2 Dec show-media
 * averaged 1.54 MB a photo against 0.23 MB in post-images. Shows are viewed
 * full screen on a phone, so 2048px on the long edge loses nothing visible.
 */
describe("a photo Show is shrunk before it goes up", () => {
  function recordingClient() {
    const bodies: { path: string; body: Blob }[] = [];
    const bucket = {
      upload: async (path: string, body: Blob) => (bodies.push({ path, body }), { error: null }),
      getPublicUrl: (path: string) => ({ data: { publicUrl: `https://cdn/${path}` } }),
    };
    const client = {
      storage: { from: () => bucket },
      rpc: async () => ({ data: null, error: null }),
      from: () => ({
        insert: () => ({ select: () => ({ single: async () => ({ data: { id: "show-1" }, error: null }) }) }),
      }),
    };
    return { client: client as never, bodies };
  }

  const big = new File([new Uint8Array(3_000_000)], "big.jpg", { type: "image/jpeg" });
  const small = new File([new Uint8Array(400_000)], "big.jpg", { type: "image/jpeg" });

  it("stores the shrunk photo, not the original", async () => {
    const f = recordingClient();
    const seen: File[] = [];
    const shrink = async (file: File) => (seen.push(file), small);
    const r = await publishShow(f.client, { ...draft, file: big }, 0, async () => {}, shrink);
    expect(r).toEqual({ ok: true, id: "show-1" });
    expect(seen).toEqual([big]);
    expect(f.bodies).toHaveLength(1);
    expect(f.bodies[0].body).toBe(small);
    expect(f.bodies[0].path).toMatch(/^u1\/\d+\.jpg$/);
  });

  it("a video Show is never handed to the photo shrinker", async () => {
    const f = recordingClient();
    const seen: File[] = [];
    const shrink = async (file: File) => (seen.push(file), small);
    const clip = new File([new Uint8Array(10)], "c.mp4", { type: "video/mp4" });
    // Node has no object URLs, and no decoder to take a poster with; a
    // Show with no poster is one publishShow already allows.
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} }));
    await publishShow(f.client, { ...draft, file: clip }, 0, async () => {}, shrink);
    expect(seen).toEqual([]);
    expect(f.bodies[0].body).toBe(clip);
  });

  it("by default it is the post path's shrinker", () => {
    const src = readFileSync("src/lib/show-publish.ts", "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "")
      .replace(/^import[\s\S]*?;$/gm, "");
    expect(src).toContain("shrink: (file: File) => Promise<File> = shrinkForUpload,");
  });
});
