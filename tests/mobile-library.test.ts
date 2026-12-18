import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PAGE, SEARCH_LIMIT, emptyTitle, loadLibrary, nextPage, searchSaved, splitItems, unsaveItems, type LibraryClient } from "../apps/mobile/src/library/load";
import type { SavedItem } from "../packages/core/src/saved";

/**
 * The phone's Library (18 Dec 2026): the web's /library SavedScreen for
 * saved posts and Shots. The loader takes its client, so it is driven here
 * with a recording fake. The row mapping, paging and merge are core's
 * saved module, the web's own, tested with the web.
 */

type Op = [string, ...unknown[]];
type Call = { table: string; ops: Op[] };

function fake(answer: (c: Call) => { data: unknown; error: unknown; count?: number | null }, rpcAnswer: { data: unknown; error: unknown } = { data: [], error: null }) {
  const calls: Call[] = [];
  const rpcs: [string, unknown][] = [];
  const client = {
    from(table: string) {
      const call: Call = { table, ops: [] };
      calls.push(call);
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "lt", "gt", "order", "limit", "delete"]) {
        b[m] = (...args: unknown[]) => {
          call.ops.push([m, ...args]);
          return b;
        };
      }
      b.then = (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => Promise.resolve(answer(call)).then(ok, bad);
      return b;
    },
    rpc(fn: string, args: unknown) {
      rpcs.push([fn, args]);
      return Promise.resolve(rpcAnswer);
    },
  } as unknown as LibraryClient;
  return { client, calls, rpcs };
}
const has = (c: Call, ...op: unknown[]) => c.ops.some((o) => JSON.stringify(o) === JSON.stringify(op));
const isCount = (c: Call) => c.ops.some((o) => o[0] === "select" && JSON.stringify(o[2]) === JSON.stringify({ count: "exact", head: true }));

const POST_ROW = { created_at: "2026-12-10", posts: { id: "p1", image_url: null, image_urls: ["a", "b"], caption: "hi" } };
const GONE_ROW = { created_at: "2026-12-09", posts: null };
const SHOT_ROW = { created_at: "2026-12-11", shots: { id: "s1", media_url: "m.mp4", poster_url: null, caption: null } };

function world(opts: { postRows?: unknown[]; countError?: boolean } = {}) {
  return fake((c) => {
    if (isCount(c)) return opts.countError && c.table === "saved_posts" ? { data: null, error: { message: "no count" }, count: null } : { data: null, error: null, count: c.table === "saved_posts" ? 3 : 2 };
    if (c.table === "saved_posts") return { data: opts.postRows ?? [POST_ROW, GONE_ROW], error: null };
    if (c.table === "saved_shots") return { data: [SHOT_ROW], error: null };
    return { data: null, error: null };
  });
}

describe("loadLibrary", () => {
  it("reads your saved posts and Shots newest first, a page of 60 each, and both counts", async () => {
    const w = world();
    const got = await loadLibrary(w.client, "me");
    const lists = w.calls.filter((c) => !isCount(c));
    for (const c of lists) {
      expect(has(c, "eq", "user_id", "me")).toBe(true);
      expect(has(c, "order", "created_at", { ascending: false })).toBe(true);
      expect(has(c, "limit", PAGE)).toBe(true);
    }
    expect(PAGE).toBe(60);
    expect(lists.map((c) => c.table).sort()).toEqual(["saved_posts", "saved_shots"]);
    expect(got.total).toBe(5);
    expect(got.posts.map((p) => [p.id, p.multi])).toEqual([["p1", true]]);
    expect(got.shots.map((s) => [s.id, s.kind, s.video])).toEqual([["s1", "shot", "m.mp4"]]);
  });

  it("a list is done when its rows came back short, judged on rows, not kept items", async () => {
    const full = Array.from({ length: PAGE }, (_, i) => (i === 0 ? GONE_ROW : { ...POST_ROW, posts: { ...POST_ROW.posts, id: `p${i}` } }));
    const got = await loadLibrary(world({ postRows: full }).client, "me");
    expect(got.posts).toHaveLength(PAGE - 1);
    expect(got.postsDone).toBe(false);
    expect(got.shotsDone).toBe(true);
  });

  it("a refused list fails loudly; a refused count only loses the number", async () => {
    const refused = fake((c) => (c.table === "saved_shots" && !isCount(c) ? { data: null, error: { message: "denied" } } : { data: [], error: null, count: 0 }));
    await expect(loadLibrary(refused.client, "me")).rejects.toThrow(/denied/);
    const refusedPosts = fake((c) => (c.table === "saved_posts" && !isCount(c) ? { data: null, error: { message: "nope" } } : { data: [], error: null, count: 0 }));
    await expect(loadLibrary(refusedPosts.client, "me")).rejects.toThrow(/nope/);
    const noCount = await loadLibrary(world({ countError: true }).client, "me");
    expect(noCount.total).toBeNull();
    expect(noCount.posts).toHaveLength(1);
  });
});

describe("paging, search and unsave", () => {
  it("next page: older than the last when newest first, newer when oldest first; null on a refusal", async () => {
    const w = world();
    await nextPage(w.client, "me", "post", "2026-12-01", "newest");
    expect(has(w.calls[0], "lt", "created_at", "2026-12-01")).toBe(true);
    await nextPage(w.client, "me", "shot", "2026-12-01", "oldest");
    expect(has(w.calls[1], "gt", "created_at", "2026-12-01")).toBe(true);
    expect(has(w.calls[1], "order", "created_at", { ascending: true })).toBe(true);
    const bad = fake(() => ({ data: null, error: { message: "x" } }));
    expect(await nextPage(bad.client, "me", "post", undefined, "newest")).toBeNull();
  });

  it("search goes through search_saved with the web's limit, and a refusal is an error, not 'Nothing matches'", async () => {
    const w = fake(() => ({ data: null, error: null }), { data: [{ kind: "shot", id: "s", thumb: null, video: "v", caption: "c", saved_at: "t" }], error: null });
    const got = await searchSaved(w.client, "cat");
    expect(w.rpcs).toEqual([["search_saved", { p_q: "cat", p_limit: SEARCH_LIMIT }]]);
    expect(SEARCH_LIMIT).toBe(90);
    expect(got[0]).toMatchObject({ id: "s", kind: "shot", savedAt: "t" });
    await expect(searchSaved(fake(() => ({ data: null, error: null }), { data: null, error: { message: "boom" } }).client, "cat")).rejects.toThrow(/boom/);
  });

  const items: SavedItem[] = [
    { id: "p", kind: "post", thumb: null, video: null, caption: null, savedAt: "", multi: false },
    { id: "s", kind: "shot", thumb: null, video: null, caption: null, savedAt: "", multi: false },
  ];

  it("unsave deletes your rows from each table by id, and says when either was refused", async () => {
    const w = fake(() => ({ data: null, error: null }));
    expect(await unsaveItems(w.client, "me", items)).toBe(true);
    const posts = w.calls.find((c) => c.table === "saved_posts")!;
    const shots = w.calls.find((c) => c.table === "saved_shots")!;
    for (const c of [posts, shots]) {
      expect(c.ops[0]).toEqual(["delete"]);
      expect(has(c, "eq", "user_id", "me")).toBe(true);
    }
    expect(has(posts, "in", "post_id", ["p"])).toBe(true);
    expect(has(shots, "in", "shot_id", ["s"])).toBe(true);
    const half = fake((c) => (c.table === "saved_shots" ? { data: null, error: { message: "no" } } : { data: null, error: null }));
    expect(await unsaveItems(half.client, "me", items)).toBe(false);
  });

  it("unsaving only posts never touches saved_shots", async () => {
    const w = fake(() => ({ data: null, error: null }));
    await unsaveItems(w.client, "me", [items[0]]);
    expect(w.calls.map((c) => c.table)).toEqual(["saved_posts"]);
    const shotsOnly = fake(() => ({ data: null, error: null }));
    await unsaveItems(shotsOnly.client, "me", [items[1]]);
    expect(shotsOnly.calls.map((c) => c.table)).toEqual(["saved_shots"]);
    expect(splitItems(items)).toEqual({ posts: ["p"], shots: ["s"] });
  });

  it("the empty tabs say the web's words", () => {
    expect(emptyTitle("shots")).toBe("No Shots in your Library");
    expect(emptyTitle("posts")).toBe("No posts in your Library");
    expect(emptyTitle("all")).toBe("Nothing in your Library yet");
  });
});

function code(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");
}
const read = (f: string) => code(readFileSync(join(__dirname, "../apps/mobile", f), "utf8"));

describe("the screen and the way in (JSX, read as source)", () => {
  it("your profile has a Library button", () => {
    expect(read("app/(tabs)/profile.tsx")).toMatch(/accessibilityLabel="Library"\s+onPress=\{\(\) => router\.push\("\/library"\)\}/);
  });

  it("a failed page never latches done; a tap while selecting chooses instead of opening", () => {
    const src = read("app/library.tsx");
    expect(src).toMatch(/if \(p\) \{\s*setPosts\(\(prev\) => \[\.\.\.prev, \.\.\.p\.items\]\);\s*if \(p\.done\) setPostsDone\(true\);/);
    // The tile moved to src/library/SavedGrid.tsx (shared with playlists).
    const tile = read("src/library/SavedGrid.tsx");
    expect(tile).toMatch(/if \(selecting\) return onToggle\(\);/);
    expect(tile).toMatch(/onLongPress=\{\(\) => \{\s*if \(!selecting\) onToggle\(\);/);
  });

  it("unsave hides at once, can be undone, restores on a refusal, and still runs if you leave", () => {
    const src = read("app/library.tsx");
    expect(src).toMatch(/if \(!\(await unsaveItems\(supabase as never, userId, items\)\)\) \{\s*restore\(\);/);
    expect(src).toMatch(/held\.cancel\(\);[\s\S]{0,80}restore\(\);/);
    expect(src).toMatch(/useEffect\(\(\) => \(\) => pending\.current\?\.flush\(\), \[\]\);/);
  });

  it("All merges posts and Shots only as far as both have loaded (core mergeSaved)", () => {
    expect(read("app/library.tsx")).toMatch(/mergeSaved\(posts, shots, order, \{ posts: postsDone, shots: shotsDone \}\)/);
  });
});
