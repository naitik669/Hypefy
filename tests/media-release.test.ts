// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { filesOf, isOwnFile, storedFileOf, type StoredFile } from "@hypefy/core/media-release";
import { REFERENCES, handleMediaRelease, type ReleaseDeps, type Reference } from "@/lib/media-release-route";
import { releaseMedia } from "@/lib/media-release-client";

/**
 * Deleting a post, Shot, Show or comment removes its files, through the
 * server, and only files that are the caller's and nothing else uses.
 *
 * The defect (found 1 Dec 2026): deleting a post or a Show removed the row
 * and never its files; deleting a Shot tried to but has removed nothing
 * since 23 Oct (0151 took away the read rule a browser delete needs). The
 * buckets are public, so content people deleted stayed online at its URL.
 */

const BASE = "https://x.supabase.co/storage/v1/object/public";
const A = "f7de5612-3fd9-41cb-9e0a-089c0a704576";
const B = "cd324d3b-ade5-4849-b052-a3f209682031";
const url = (bucket: string, path: string) => `${BASE}/${bucket}/${path}`;

describe("which files a row leaves behind", () => {
  it("every storage URL in the row, plus a marked photo's grid copy, once each", () => {
    const row = {
      image_url: url("post-images", `${A}/1-0-g.jpg`),
      image_urls: [url("post-images", `${A}/1-0-g.jpg`), url("post-images", `${A}/1-1.webp`)],
      media: [
        { kind: "image", url: url("post-images", `${A}/1-0-g.jpg`), alt: null },
        { kind: "video", url: url("post-videos", `${A}/1-2.mp4`), poster: url("post-videos", `${A}/1-2-poster.jpg`) },
      ],
    };
    expect(filesOf(row)).toEqual([
      { bucket: "post-images", path: `${A}/1-0-g.jpg` },
      { bucket: "post-images", path: `${A}/1-0-g-t.jpg` },
      { bucket: "post-images", path: `${A}/1-1.webp` },
      { bucket: "post-videos", path: `${A}/1-2.mp4` },
      { bucket: "post-videos", path: `${A}/1-2-poster.jpg` },
    ]);
  });

  it("never anything outside the content buckets, or a path that could mean another file", () => {
    for (const u of [
      url("avatars", `${A}/avatar-1.jpg`),
      url("banners", `${A}/banner-1.gif`),
      url("chat-media", `${A}/x.jpg`),
      url("post-images", `${A}/../${B}/x.jpg`),
      url("post-images", `${A}/sub/x.jpg`),
      url("post-images", `x.jpg`),
      "https://example.com/x.jpg",
    ]) {
      expect(storedFileOf(u), u).toBeNull();
    }
  });

  it("a file is the caller's only in their own folder", () => {
    expect(isOwnFile(A, { bucket: "shot-media", path: `${A}/1.mp4` })).toBe(true);
    expect(isOwnFile(A, { bucket: "shot-media", path: `${A.toUpperCase()}/1.mp4` })).toBe(true);
    expect(isOwnFile(A, { bucket: "shot-media", path: `${B}/1.mp4` })).toBe(false);
    expect(isOwnFile(A, { bucket: "avatars", path: `${A}/1.jpg` })).toBe(false);
    expect(isOwnFile(A, { bucket: "shot-media", path: `${A}/../${B}/1.mp4` })).toBe(false);
    expect(isOwnFile(A, { bucket: "shot-media", path: 42 })).toBe(false);
  });
});

/** A database of URL uses and a bucket of files, both in memory. */
function world(opts: { uses?: { ref: Reference; url: string }[]; layers?: unknown[]; failOn?: string; comments?: Record<string, { imageUrl: string | null; deleted: boolean; authorId: string; parentOwnerId: string | null }> } = {}) {
  const files = new Set<string>();
  const deps: ReleaseDeps = {
    async used(ref, u) {
      if (opts.failOn === `${ref.table}.${ref.column}`) throw new Error("refused");
      return (opts.uses ?? []).some((x) => x.ref === ref && x.url === u);
    },
    async layerUrls() {
      return (opts.layers ?? []).map((l) => JSON.stringify(l));
    },
    publicUrl: (f) => url(f.bucket, f.path),
    async remove(bucket, paths) {
      let n = 0;
      for (const p of paths) if (files.delete(`${bucket}/${p}`)) n++;
      return { removed: n, error: null };
    },
    async comment(id) {
      return opts.comments?.[id] ?? null;
    },
  };
  return { files, deps };
}
const put = (w: { files: Set<string> }, ...fs: StoredFile[]) => fs.forEach((f) => w.files.add(`${f.bucket}/${f.path}`));

describe("POST /api/media/release, the rules", () => {
  it("removes the caller's own files that nothing uses", async () => {
    const w = world();
    const mine = [{ bucket: "shot-media", path: `${A}/1.mp4` }, { bucket: "shot-media", path: `${A}/1-poster.jpg` }] as StoredFile[];
    put(w, ...mine);
    const a = await handleMediaRelease({ userId: A, body: { files: mine }, deps: w.deps });
    expect(a).toEqual({ status: 200, body: { removed: 2, kept: 0 } });
    expect(w.files.size).toBe(0);
  });

  it("a request naming one file that is not the caller's touches nothing at all", async () => {
    const w = world();
    const mine = { bucket: "shot-media", path: `${A}/1.mp4` } as StoredFile;
    const theirs = { bucket: "shot-media", path: `${B}/1.mp4` } as StoredFile;
    put(w, mine, theirs);
    for (const files of [[theirs], [mine, theirs], [{ bucket: "avatars", path: `${A}/a.jpg` }], [{ bucket: "shot-media", path: `${A}/../${B}/1.mp4` }]]) {
      const a = await handleMediaRelease({ userId: A, body: { files }, deps: w.deps });
      expect(a, JSON.stringify(files)).toEqual({ status: 403, body: { error: "not_yours" } });
    }
    expect(w.files.size).toBe(2);
  });

  it("signed out, empty, or too many: refused", async () => {
    const w = world();
    expect((await handleMediaRelease({ userId: null, body: { files: [] }, deps: w.deps })).status).toBe(401);
    expect((await handleMediaRelease({ userId: A, body: { files: [] }, deps: w.deps })).status).toBe(400);
    expect((await handleMediaRelease({ userId: A, body: null, deps: w.deps })).status).toBe(400);
    const many = Array.from({ length: 31 }, (_, i) => ({ bucket: "shot-media", path: `${A}/${i}.mp4` }));
    expect((await handleMediaRelease({ userId: A, body: { files: many }, deps: w.deps })).status).toBe(400);
  });

  it("a file something still uses stays: the Show that shows a post's photo", async () => {
    const photo = { bucket: "post-images", path: `${A}/1-1.jpg` } as StoredFile;
    const showsMedia = REFERENCES.find((r) => r.table === "shows" && r.column === "media_url")!;
    const w = world({ uses: [{ ref: showsMedia, url: url(photo.bucket, photo.path) }] });
    put(w, photo);
    const a = await handleMediaRelease({ userId: A, body: { files: [photo] }, deps: w.deps });
    expect(a).toEqual({ status: 200, body: { removed: 0, kept: 1 } });
    expect(w.files.size).toBe(1);
  });

  it("every place a URL can be used keeps the file, each on its own", async () => {
    const f = { bucket: "post-images", path: `${A}/1-1.jpg` } as StoredFile;
    for (const ref of REFERENCES) {
      const w = world({ uses: [{ ref, url: url(f.bucket, f.path) }] });
      put(w, f);
      const a = await handleMediaRelease({ userId: A, body: { files: [f] }, deps: w.deps });
      expect(a.body, `${ref.table}.${ref.column}`).toEqual({ removed: 0, kept: 1 });
    }
    // And the list covers what the schema has, read live on 1 Dec 2026.
    const named = REFERENCES.map((r) => `${r.table}.${r.column}`);
    for (const col of ["posts.image_urls", "posts.media", "shows.media_url", "shows.poster_url", "shots.media_url", "comments.image_url", "scheduled_shots.media_url", "scheduled_posts.media"]) {
      expect(named).toContain(col);
    }
  });

  it("a Show's layers keep a file too", async () => {
    const f = { bucket: "post-images", path: `${A}/1-1.jpg` } as StoredFile;
    const w = world({ layers: [[{ type: "photo", payload: { src: url(f.bucket, f.path) } }]] });
    put(w, f);
    expect((await handleMediaRelease({ userId: A, body: { files: [f] }, deps: w.deps })).body).toEqual({ removed: 0, kept: 1 });
  });

  it("a grid copy stays while its photo is in use, whatever form the photo has", async () => {
    const thumb = { bucket: "post-images", path: `${A}/1-0-g-t.jpg` } as StoredFile;
    const urls = REFERENCES.find((r) => r.column === "image_urls")!;
    const w = world({ uses: [{ ref: urls, url: url("post-images", `${A}/1-0-g.webp`) }] });
    put(w, thumb);
    expect((await handleMediaRelease({ userId: A, body: { files: [thumb] }, deps: w.deps })).body).toEqual({ removed: 0, kept: 1 });
  });

  it("a check that cannot answer keeps the file: never removed on a guess", async () => {
    const f = { bucket: "shot-media", path: `${A}/1.mp4` } as StoredFile;
    const w = world({ failOn: "shots.media_url" });
    put(w, f);
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await handleMediaRelease({ userId: A, body: { files: [f] }, deps: w.deps })).body).toEqual({ removed: 0, kept: 1 });
    // And says so, rather than passing for "in use".
    expect(String(err.mock.calls[0]?.[0])).toContain("media-release check failed");
  });

  describe("a deleted comment's image", () => {
    const img = { bucket: "comment-images", path: `${B}/c1.jpg` } as StoredFile;
    const C = "11111111-2222-3333-4444-555555555555";
    const comment = (over: Partial<{ deleted: boolean; authorId: string; parentOwnerId: string | null; imageUrl: string | null }> = {}) => ({
      [C]: { imageUrl: url(img.bucket, img.path), deleted: true, authorId: B, parentOwnerId: A, ...over },
    });

    it("goes when its author or the owner of the post it sat on asks", async () => {
      for (const asker of [B, A]) {
        const w = world({ comments: comment() });
        put(w, img);
        const a = await handleMediaRelease({ userId: asker, body: { commentId: C }, deps: w.deps });
        expect(a, asker).toEqual({ status: 200, body: { removed: 1, kept: 0 } });
      }
    });

    it("stays when anybody else asks, or the comment is not deleted", async () => {
      const stranger = "99999999-9999-9999-9999-999999999999";
      const cases: [string, Partial<ReturnType<typeof comment>>, number][] = [
        [stranger, comment(), 403],
        [B, comment({ deleted: false }), 409],
        [B, {}, 404],
      ];
      for (const [asker, comments, status] of cases) {
        const w = world({ comments: comments as ReturnType<typeof comment> });
        put(w, img);
        expect((await handleMediaRelease({ userId: asker, body: { commentId: C }, deps: w.deps })).status).toBe(status);
        expect(w.files.size).toBe(1);
      }
    });

    it("an image outside the author's own folder is never touched", async () => {
      const w = world({ comments: comment({ imageUrl: url("comment-images", `${A}/c1.jpg`) }) });
      put(w, { bucket: "comment-images", path: `${A}/c1.jpg` });
      expect((await handleMediaRelease({ userId: B, body: { commentId: C }, deps: w.deps })).body).toEqual({ removed: 0, kept: 0 });
      expect(w.files.size).toBe(1);
    });
  });
});

/**
 * The endpoint itself, called as the browser calls it: a signed-in user
 * naming another user's file gets nothing removed. The admin client and the
 * session are faked; the route and everything behind it are the real ones.
 */
describe("the endpoint, called", () => {
  const stored = new Set<string>();
  let signedIn: string | null = A;

  beforeEach(() => {
    vi.resetModules();
    stored.clear();
    signedIn = A;
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://x.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service";
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: async () => ({ auth: { getUser: async () => ({ data: { user: signedIn ? { id: signedIn } : null } }) } }),
    }));
    vi.doMock("@supabase/supabase-js", () => {
      const query = () => {
        const q: Record<string, unknown> = {};
        for (const m of ["select", "eq", "contains", "is", "not"]) q[m] = () => q;
        q.then = (res: (v: unknown) => void) => res({ count: 0, data: [], error: null });
        return q;
      };
      return {
        createClient: () => ({
          // The phone's token: "good" is A's session, anything else is no one.
          auth: { getUser: async (token: string) => ({ data: { user: token === "good" ? { id: A } : null } }) },
          from: () => query(),
          storage: {
            from: (bucket: string) => ({
              remove: async (paths: string[]) => {
                const gone = paths.filter((p) => stored.delete(`${bucket}/${p}`));
                return { data: gone.map((name) => ({ name })), error: null };
              },
            }),
          },
        }),
      };
    });
  });

  const call = async (body: unknown, headers: Record<string, string> = {}) => {
    const { POST } = await import("@/app/api/media/release/route");
    const res = await POST(new Request("https://app.hypefy.chat/api/media/release", { method: "POST", body: JSON.stringify(body), headers: { "x-forwarded-for": "1.2.3.4", ...headers } }));
    return { status: res.status, body: await res.json() };
  };

  it("removes my own unused file", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    stored.add(`shot-media/${A}/1.mp4`);
    expect(await call({ files: [{ bucket: "shot-media", path: `${A}/1.mp4` }] })).toEqual({ status: 200, body: { removed: 1, kept: 0 } });
    expect(stored.size).toBe(0);
  });

  it("will not remove another user's file, however it is named", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    stored.add(`shot-media/${B}/1.mp4`);
    for (const path of [`${B}/1.mp4`, `${A}/../${B}/1.mp4`, `${A}/%2e%2e/${B}/1.mp4`]) {
      const r = await call({ files: [{ bucket: "shot-media", path }] });
      expect(r.status, path).toBe(403);
    }
    expect(stored.has(`shot-media/${B}/1.mp4`)).toBe(true);
  });

  it("signed out, nothing", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    signedIn = null;
    stored.add(`shot-media/${A}/1.mp4`);
    expect((await call({ files: [{ bucket: "shot-media", path: `${A}/1.mp4` }] })).status).toBe(401);
    expect(stored.size).toBe(1);
  });

  // 18 Dec 2026: the phone deletes Shots, and has no cookie the site can read.
  it("the phone's access token signs in, with no cookie at all", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    signedIn = null;
    stored.add(`shot-media/${A}/1.mp4`);
    expect(await call({ files: [{ bucket: "shot-media", path: `${A}/1.mp4` }] }, { authorization: "Bearer good" })).toEqual({
      status: 200,
      body: { removed: 1, kept: 0 },
    });
    expect(stored.size).toBe(0);
  });

  it("a bad token is a 401, never a fall-through to the cookie riding along", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    signedIn = A;
    stored.add(`shot-media/${A}/1.mp4`);
    expect((await call({ files: [{ bucket: "shot-media", path: `${A}/1.mp4` }] }, { authorization: "Bearer stolen" })).status).toBe(401);
    expect(stored.size).toBe(1);
  });

  it("the token's owner is who the files are checked against", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    signedIn = B;
    stored.add(`shot-media/${B}/1.mp4`);
    // The cookie is B's, the token A's: B's file is not A's to remove.
    expect((await call({ files: [{ bucket: "shot-media", path: `${B}/1.mp4` }] }, { authorization: "Bearer good" })).status).toBe(403);
    expect(stored.size).toBe(1);
  });

  it("is open on the invite wall, which the phone can never pass", async () => {
    const { isOpenPath } = await import("@/lib/invite-gate");
    expect(isOpenPath("/api/media/release")).toBe(true);
    expect(isOpenPath("/api/media/releasex")).toBe(false);
  });
});

describe("the client call", () => {
  it("sends the files a row leaves behind, and nothing for a row with none", async () => {
    const post = vi.fn(async () => new Response("{}", { status: 200 }));
    await releaseMedia({ row: { media_url: url("shot-media", `${A}/1.mp4`), poster_url: null } }, post as never);
    expect(JSON.parse((post.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).toEqual({
      files: [{ bucket: "shot-media", path: `${A}/1.mp4` }],
    });
    post.mockClear();
    await releaseMedia({ row: { media_url: null } }, post as never);
    expect(post).not.toHaveBeenCalled();
  });

  it("never throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(releaseMedia({ commentId: "x" }, (async () => { throw new Error("offline"); }) as never)).resolves.toBe(false);
  });
});

/** Wiring, which needs a browser to run. Comments and imports stripped first. */
const code = (p: string) =>
  readFileSync(p, "utf8")
    .replace(/\r\n/g, "\n")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/^import .*$/gm, "");

describe("every delete releases its files", () => {
  it("a post: the deleted row comes back, and its files are released", () => {
    const src = code("src/components/feed/PostActionsSheet.tsx");
    expect(src).toMatch(/from\("posts"\)\s*\.delete\(\)\s*\.eq\("id", postId\)\s*\.select\("image_url, image_urls, media"\)/);
    expect(src).toContain("void releaseMedia({ row: data[0] });");
  });
  it("a Show", () => {
    const src = code("src/components/shows/ShowViewer.tsx");
    expect(src).toMatch(/from\("shows"\)\s*\.delete\(\)\s*\.eq\("id", show\.id\)\s*\.select\("media_url, poster_url"\)/);
    expect(src).toContain("void releaseMedia({ row: data[0] });");
  });
  it("a Shot", () => {
    const src = code("src/components/shots/ReelsFeed.tsx");
    expect(src).toContain("void releaseMedia({ row: { media_url: reel.media_url, poster_url: reel.poster_url } });");
  });
  it("a comment", () => {
    expect(code("src/components/feed/CommentsSheet.tsx")).toMatch(
      /if \(error \|\| data !== true\) \{[\s\S]*?return;\s*\}\s*void releaseMedia\(\{ commentId: id \}\);/,
    );
  });
  it("a failed upload, a failed Show", () => {
    expect(code("src/components/upload/UploadProvider.tsx")).toMatch(/async function discardUploaded\([\s\S]*?await releaseMedia\(\{ files/);
    expect(code("src/lib/show-publish.ts")).toContain("await release(");
  });
  it("and no browser code removes from a content bucket directly any more", () => {
    for (const f of [
      "src/components/feed/PostActionsSheet.tsx",
      "src/components/shows/ShowViewer.tsx",
      "src/components/shots/ReelsFeed.tsx",
      "src/components/feed/CommentsSheet.tsx",
      "src/components/upload/UploadProvider.tsx",
      "src/lib/show-publish.ts",
    ]) {
      expect(code(f), f).not.toMatch(/storage\s*\.from\([^)]*\)\s*\.remove\(/);
    }
  });
});
