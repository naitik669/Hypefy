import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AUTHOR_RUN, THUMBS, THUMB_COLUMNS, loadPostPage, pingView, thumbCover, type PostPageClient } from "../apps/mobile/src/post/page";

/**
 * The phone's single post page (18 Dec 2026): the web's /p/[postId].
 * The loader takes its client as an argument, so it is driven here with a
 * fake that records every query and answers from fixtures.
 */

type Op = [string, ...unknown[]];
type Call = { table: string; ops: Op[]; single: boolean };

function fake(answer: (c: Call) => { data: unknown; error: unknown }) {
  const calls: Call[] = [];
  const rpcs: [string, unknown][] = [];
  const client = {
    from(table: string) {
      const call: Call = { table, ops: [], single: false };
      calls.push(call);
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "neq", "lte", "in", "overlaps", "order", "limit"]) {
        b[m] = (...args: unknown[]) => {
          call.ops.push([m, ...args]);
          return b;
        };
      }
      b.maybeSingle = () => {
        call.single = true;
        return Promise.resolve(answer(call));
      };
      b.then = (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => Promise.resolve(answer(call)).then(ok, bad);
      return b;
    },
    rpc(fn: string, args?: Record<string, unknown>) {
      rpcs.push([fn, args]);
      return Promise.resolve({ data: null, error: null });
    },
  } as unknown as PostPageClient;
  return { client, calls, rpcs };
}

const has = (c: Call, ...op: unknown[]) => c.ops.some((o) => JSON.stringify(o) === JSON.stringify(op));

const POST = { id: "p1", user_id: "owner", caption: "hi", created_at: "2026-12-01T00:00:00+00:00", hashtags: ["cats"], profiles: [{ id: "owner", username: "ana" }] };

function world(opts: { privateOwner?: boolean; follows?: boolean; post?: unknown; tags?: string[] } = {}) {
  const post = opts.post === undefined ? { ...POST, hashtags: opts.tags ?? POST.hashtags } : opts.post;
  return fake((c) => {
    if (c.table === "posts" && c.single) return { data: post, error: null };
    if (c.table === "follows") return { data: opts.follows ? { id: "f" } : null, error: null };
    if (c.table === "profiles") return { data: { is_private: !!opts.privateOwner }, error: null };
    if (c.table === "posts" && has(c, "lte", "created_at", POST.created_at)) {
      return { data: [{ id: "p0", user_id: "owner", created_at: "2026-11-30", profiles: { id: "owner" } }], error: null };
    }
    if (c.table === "posts") return { data: [{ id: has(c, "eq", "user_id", "owner") ? "from1" : "like1", image_url: null, image_urls: ["u"], caption: null }], error: null };
    if (c.table === "hypes") return { data: [{ target_id: "p0" }], error: null };
    if (c.table === "saved_posts") return { data: [{ post_id: "p1" }], error: null };
    if (c.table === "reposts") return { data: [], error: null };
    return { data: null, error: null };
  });
}

describe("loadPostPage", () => {
  it("is null when the post is gone (the web's notFound)", async () => {
    const w = world({ post: null });
    expect(await loadPostPage(w.client, "me", "p1", false)).toBeNull();
  });

  it("opened from a profile: the author's OLDER posts, by lte + the id, newest first, capped", async () => {
    const w = world();
    const page = await loadPostPage(w.client, "me", "p1", true);
    expect(page!.authorFeed.map((p) => p.id)).toEqual(["p0"]);
    // The embedded profile is flattened, as the feed's normalisePost does.
    expect(page!.post.profiles).toEqual({ id: "owner", username: "ana" });
    const run = w.calls.find((c) => c.table === "posts" && has(c, "lte", "created_at", POST.created_at))!;
    expect(has(run, "eq", "user_id", "owner")).toBe(true);
    expect(has(run, "neq", "id", "p1")).toBe(true);
    expect(has(run, "order", "created_at", { ascending: false })).toBe(true);
    expect(has(run, "limit", AUTHOR_RUN)).toBe(true);
    expect(AUTHOR_RUN).toBe(10);
    // No thumbnail shelves on this way in.
    expect(page!.moreFrom).toEqual([]);
    expect(page!.moreLike).toEqual([]);
  });

  it("opened any other way: More from (author, newest) and More like this (shared tag, most hyped)", async () => {
    const w = world();
    const page = await loadPostPage(w.client, "me", "p1", false);
    expect(page!.authorFeed).toEqual([]);
    expect(page!.moreFrom.map((t) => t.id)).toEqual(["from1"]);
    expect(page!.moreLike.map((t) => t.id)).toEqual(["like1"]);
    const shelves = w.calls.filter((c) => c.table === "posts" && has(c, "select", THUMB_COLUMNS));
    const from = shelves.find((c) => has(c, "eq", "user_id", "owner"))!;
    const like = shelves.find((c) => has(c, "neq", "user_id", "owner"))!;
    expect(has(from, "order", "created_at", { ascending: false })).toBe(true);
    expect(has(from, "limit", THUMBS)).toBe(true);
    expect(has(like, "overlaps", "hashtags", ["cats"])).toBe(true);
    expect(has(like, "neq", "id", "p1")).toBe(true);
    expect(has(like, "order", "hype_count", { ascending: false })).toBe(true);
    expect(has(like, "limit", THUMBS)).toBe(true);
    expect(THUMBS).toBe(12);
  });

  it("a post with no tags: More like this is the most hyped overall, with no overlaps filter", async () => {
    const w = world({ tags: [] });
    await loadPostPage(w.client, "me", "p1", false);
    const like = w.calls.find((c) => c.table === "posts" && has(c, "neq", "user_id", "owner"))!;
    expect(like.ops.some((o) => o[0] === "overlaps")).toBe(false);
    expect(has(like, "order", "hype_count", { ascending: false })).toBe(true);
  });

  it("a private author you don't follow: only the post, nothing more", async () => {
    const w = world({ privateOwner: true });
    const page = await loadPostPage(w.client, "me", "p1", true);
    expect(page!.authorFeed).toEqual([]);
    const other = await loadPostPage(world({ privateOwner: true }).client, "me", "p1", false);
    expect(other!.moreFrom).toEqual([]);
    expect(other!.moreLike).toEqual([]);
  });

  it("a private author you follow: the rest is shown, and the Follow chip knows", async () => {
    const page = await loadPostPage(world({ privateOwner: true, follows: true }).client, "me", "p1", true);
    expect(page!.authorFeed.map((p) => p.id)).toEqual(["p0"]);
    expect(page!.following).toBe(true);
  });

  it("your own private post: the rest is shown without asking who follows", async () => {
    const w = world({ privateOwner: true });
    const page = await loadPostPage(w.client, "owner", "p1", true);
    expect(page!.authorFeed.map((p) => p.id)).toEqual(["p0"]);
    expect(w.calls.some((c) => c.table === "follows")).toBe(false);
  });

  it("reads hyped/saved/rehyped once for every card on the page", async () => {
    const w = world();
    const page = await loadPostPage(w.client, "me", "p1", true);
    expect([...page!.hyped]).toEqual(["p0"]);
    expect([...page!.saved]).toEqual(["p1"]);
    const hypes = w.calls.filter((c) => c.table === "hypes");
    expect(hypes).toHaveLength(1);
    expect(has(hypes[0], "in", "target_id", ["p1", "p0"])).toBe(true);
    expect(has(hypes[0], "eq", "target_type", "post")).toBe(true);
  });

  it("a refused read fails the page with Postgres's words, not an empty page", async () => {
    const w = fake((c) => (c.table === "posts" ? { data: null, error: { message: "permission denied" } } : { data: null, error: null }));
    await expect(loadPostPage(w.client, "me", "p1", false)).rejects.toThrow(/permission denied/);
  });
});

describe("thumbCover and the view ping", () => {
  it("cover is the photo column, else the gallery's first (the web's cover)", () => {
    expect(thumbCover({ id: "a", image_url: "x", image_urls: ["y"], caption: null })).toBe("x");
    expect(thumbCover({ id: "a", image_url: null, image_urls: ["y"], caption: null })).toBe("y");
    expect(thumbCover({ id: "a", image_url: null, image_urls: null, caption: null })).toBeNull();
  });

  it("counts a view through increment_post_view, as the web's ViewPing", async () => {
    const w = world();
    await pingView(w.client, "p1");
    expect(w.rpcs).toEqual([["increment_post_view", { p_post_id: "p1" }]]);
  });
});

/** Strips comments so an assertion can't be satisfied by one. */
function code(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");
}
const ROOT = join(__dirname, "../apps/mobile");
const read = (f: string) => code(readFileSync(join(ROOT, f), "utf8"));

describe("where the page opens from (JSX, read as source)", () => {
  it("a Posts tile on a profile opens it with from=profile", () => {
    const src = read("app/u/[username].tsx");
    expect(src).toMatch(/pathname: "\/post\/\[id\]", params: \{ id: tile\.post\.id, from: "profile" \}/);
  });

  it("a rehyped post opens it plainly, as the web's RehypesGrid", () => {
    const src = read("app/u/[username].tsx");
    expect(src).toMatch(/it\.kind === "post" \? \(\) => router\.push\(\{ pathname: "\/post\/\[id\]", params: \{ id: it\.id \} \}\)/);
  });

  it("a Discover pin opens the post page, not its comments", () => {
    const src = read("app/(tabs)/discover.tsx");
    expect(src).toMatch(/const open = \(\) => router\.push\(\{ pathname: "\/post\/\[id\]", params: \{ id: pin\.id \} \}\)/);
    expect(src).not.toMatch(/\/post\/\[id\]\/comments/);
  });

  it("the screen: Post header, See all only on a full run from a profile, both shelves titled as the web", () => {
    const src = read("app/post/[id]/index.tsx");
    expect(src).toMatch(/<SettingsHeader title="Post" \/>/);
    expect(src).toMatch(/fromProfile && page\.authorFeed\.length === AUTHOR_RUN && username &&/);
    expect(src).toMatch(/See all of @\{username\}&apos;s posts/);
    expect(src).toMatch(/username \? `More from @\$\{username\}` : "More from this person"/);
    expect(src).toMatch(/<ThumbSection title="More like this" items=\{page\.moreLike\} \/>/);
    expect(src).toMatch(/pingView\(supabase as never, id\)/);
  });
});
