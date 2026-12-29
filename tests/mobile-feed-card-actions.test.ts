import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { galleryHeight, loadSaved, noteShare, postLink, setSaved, slotsOf, stillOf } from "../apps/mobile/src/feed/post-view";
import { isOpenPath } from "@/lib/invite-gate";

/**
 * The phone's feed card, as the web's: every photo of a post swiped at the
 * post's own shape, Save to the Library, and Share through the phone's sheet.
 */

function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .split("\n")
    .filter((line) => !/^\s*import\b/.test(line))
    .join("\n");
}

const u = (n: string) => `https://x.supabase.co/storage/v1/object/public/post-images/${n}.jpg`;

describe("the gallery", () => {
  it("every photo of the post, not only the first", () => {
    const slots = slotsOf({ image_urls: [u("a"), u("b"), u("c")], image_url: u("a"), media: null });
    expect(slots.map(stillOf)).toEqual([u("a"), u("b"), u("c")]);
  });

  it("media wins over the photo columns, and a clip draws its poster", () => {
    const slots = slotsOf({
      image_urls: [u("old")],
      image_url: null,
      media: [
        { kind: "image", url: u("p1") },
        { kind: "video", url: u("v1"), poster: u("v1-poster"), duration: 4 },
      ],
    });
    expect(slots.map((s) => s.kind)).toEqual(["image", "video"]);
    expect(slots.map(stillOf)).toEqual([u("p1"), u("v1-poster")]);
  });

  it("at the post's own shape, clamped as the web clamps it, square when unknown", () => {
    expect(galleryHeight(400, 0.8)).toBe(500);
    expect(galleryHeight(400, null)).toBe(400);
    expect(galleryHeight(400, 0.1)).toBeLessThan(4000);
    expect(galleryHeight(400, 0.1)).toBe(galleryHeight(400, 0.05));
  });

  it("the card draws every slot, paged, with the web's dots", () => {
    const card = code("apps/mobile/src/feed/FeedCard.tsx");
    expect(card).toMatch(/data=\{slots\}\s*horizontal\s*pagingEnabled/);
    expect(card).toMatch(/height: galleryHeight\(width, post\.aspect_ratio\)/);
    expect(card).toMatch(/slots\.length > 1 && \(\s*<View style=\{styles\.dots\}/);
    expect(card).toMatch(/dotOn: \{ width: 16, backgroundColor: "#fff" \}/);
    // isRenderable moved to post-view, where tests/mobile-everyday drives it (25 Dec).
  });
});

type Call = { table?: string; fn?: string; args?: unknown; ops: [string, unknown[]][] };
function fake(error: { message: string } | null, data: unknown = []) {
  const calls: Call[] = [];
  const client = {
    from(table: string) {
      const call: Call = { table, ops: [] };
      calls.push(call);
      const b: Record<string, unknown> = {};
      for (const op of ["select", "eq", "in", "delete", "insert"]) {
        b[op] = (...a: unknown[]) => {
          call.ops.push([op, a]);
          return b;
        };
      }
      b.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data, error }).then(ok);
      return b;
    },
    rpc(fn: string, args: unknown) {
      calls.push({ fn, args, ops: [] });
      return Promise.resolve({ data: null, error });
    },
  };
  return { client: client as never, calls };
}

describe("saving", () => {
  it("a save is your row in saved_posts; an unsave deletes only yours", async () => {
    const save = fake(null);
    expect(await setSaved(save.client, "me", "p", true)).toBe(true);
    expect(save.calls[0].ops).toEqual([["insert", [{ user_id: "me", post_id: "p" }]]]);
    const unsave = fake(null);
    expect(await setSaved(unsave.client, "me", "p", false)).toBe(true);
    expect(unsave.calls[0].ops).toEqual([["delete", []], ["eq", ["user_id", "me"]], ["eq", ["post_id", "p"]]]);
  });

  it("already saved is what a save wanted; any other refusal puts the bookmark back", async () => {
    expect(await setSaved(fake({ message: "duplicate key value" }).client, "me", "p", true)).toBe(true);
    expect(await setSaved(fake({ message: "permission denied" }).client, "me", "p", true)).toBe(false);
    expect(await setSaved(fake({ message: "duplicate key value" }).client, "me", "p", false)).toBe(false);
  });

  it("the bookmark arrives filled for what you saved, asked for these posts only", async () => {
    const f = fake(null, [{ post_id: "b" }]);
    expect(await loadSaved(f.client, "me", ["a", "b"])).toEqual(new Set(["b"]));
    expect(f.calls[0].ops).toContainEqual(["eq", ["user_id", "me"]]);
    expect(f.calls[0].ops).toContainEqual(["in", ["post_id", ["a", "b"]]]);
    const none = fake(null, [{ post_id: "x" }]);
    expect((await loadSaved(none.client, "me", [])).size).toBe(0);
    expect(none.calls).toHaveLength(0);
    await expect(loadSaved(fake({ message: "no" }).client, "me", ["a"])).rejects.toThrow();
  });

  it("the card fills at once and puts it back when refused", () => {
    const card = code("apps/mobile/src/feed/FeedCard.tsx");
    // 25 Dec 2026: through feed/marks, driven on the real card in tests/mobile-feed-marks.
    expect(card).toMatch(/useSaveMark\(post\.id, viewerId, savedAtFirst\)/);
    // 14 Dec 2026: saved is the accent, as the web's Bookmark turns
    // text-accent with fill="currentColor" (it was white here).
    expect(readFileSync("src/components/feed/FeedCard.tsx", "utf8")).toMatch(/saved \? "text-accent" : ""/);
    expect(card).toMatch(/color=\{saved \? palette\.accent : palette\.foreground\} fill=\{saved \? palette\.accent : "none"\}/);
    expect(code("apps/mobile/app/(tabs)/home.tsx")).toMatch(/saved=\{saved\.has\(item\.post\.id\)\}/);
  });
});

describe("sharing", () => {
  it("the link is the web's /p/, open past the invite wall", () => {
    expect(postLink("abc")).toBe("https://app.hypefy.chat/p/abc");
    expect(isOpenPath("/p/abc")).toBe(true);
  });

  it("recorded as the web's 'native' destination, never failing the share", async () => {
    const f = fake({ message: "down" });
    noteShare(f.client, "abc");
    expect(f.calls[0]).toMatchObject({ fn: "record_share", args: { p_target_type: "post", p_target_id: "abc", p_destination: "native" } });
    const boom = { rpc: vi.fn(() => Promise.reject(new Error("offline"))) };
    await expect(noteShare(boom as never, "abc")).resolves.toBeUndefined();
  });

  // 15 Dec 2026: Share opens the web's Send to sheet; the system sheet is
  // its "More", where only a completed share is recorded (mobile-share-sheet).
  it("share opens the Send to sheet with every still and the one on screen", () => {
    const card = code("apps/mobile/src/feed/FeedCard.tsx");
    // 29 Dec 2026: from a HoldButton, whose tap opens it.
    expect(card).toMatch(/onOpenSheet: \(\) => setShareOpen\(true\)/);
    expect(card).toMatch(/kind="post"\s*id=\{post\.id\}\s*imageUrls=\{slots\.map\(\(slot\) => stillOf\(slot\) \?\? ""\)\}\s*initialSlide=\{page\}/);
  });
});
