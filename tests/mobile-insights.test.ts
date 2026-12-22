import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { followerDeltaLine, loadInsights, reachSplit, type CreatorDb } from "../apps/mobile/src/creator/load";

/**
 * Insights on the phone (21 Dec 2026): the web's /profile/insights. The
 * reads are driven; the screen and its two ways in are read.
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
const WEB = readFileSync("src/app/(app)/profile/insights/page.tsx", "utf8");

type Reply = { data: unknown; error: unknown };
function fake(rpc: Record<string, Reply>, daily: Reply) {
  const calls: string[] = [];
  const c = {
    select: (s: string) => (calls.push(`select ${s}`), c),
    eq: (k: string, v: unknown) => (calls.push(`eq ${k}=${v}`), c),
    order: (k: string, o: { ascending: boolean }) => (calls.push(`order ${k} ${o.ascending}`), c),
    limit: (n: number) => (calls.push(`limit ${n}`), c),
    update: () => c,
    then: (ok: (r: Reply) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(daily).then(ok, bad),
  };
  const db = {
    from: (t: string) => (calls.push(`from ${t}`), c),
    rpc: (fn: string, args?: Record<string, unknown>) => (calls.push(`rpc ${fn} ${JSON.stringify(args ?? {})}`), Promise.resolve(rpc[fn] ?? { data: null, error: null })),
  };
  return { db: db as unknown as CreatorDb, calls };
}

describe("loadInsights", () => {
  it("makes the web's five reads with the web's arguments", async () => {
    const f = fake({}, { data: [], error: null });
    await loadInsights(f.db, "me");
    expect(f.calls).toEqual([
      'rpc creator_item_stats {"p_limit":200}',
      "rpc creator_totals {}",
      'rpc get_creator_timeseries {"p_days":30}',
      'rpc profile_view_stats {"p_days":30}',
      "from creator_daily_stats",
      "select day, views, followers",
      "eq user_id=me",
      "order day false",
      "limit 30",
    ]);
    expect(WEB).toContain('supabase.rpc("creator_item_stats", { p_limit: 200 })');
    expect(WEB).toContain('supabase.rpc("get_creator_timeseries", { p_days: 30 })');
    expect(WEB).toContain('supabase.rpc("profile_view_stats", { p_days: 30 })');
  });

  it("maps totals and visits, and the follower change runs oldest to newest", async () => {
    const f = fake(
      {
        creator_totals: { data: { views: 9, reach: 3, reach_following: 2, reach_new: 1, hypes: 4, comments: 5, saves: 6 }, error: null },
        profile_view_stats: { data: { visits: 7, visitors: 2 }, error: null },
        creator_item_stats: { data: [{ id: "p" }], error: null },
        get_creator_timeseries: { data: [{ day: "d" }], error: null },
      },
      // Newest first, as asked for.
      { data: [{ day: "3", followers: 10 }, { day: "2", followers: 8 }, { day: "1", followers: 4 }], error: null },
    );
    const got = await loadInsights(f.db, "me");
    expect(got.totals).toEqual({ views: 9, reach: 3, reachFollowing: 2, reachNew: 1, hypes: 4, comments: 5, saves: 6 });
    expect(got.visits).toEqual({ visits: 7, visitors: 2 });
    expect(got.followerDelta).toBe(6);
    expect(got.items).toEqual([{ id: "p" }]);
    const one = fake({}, { data: [{ day: "1", followers: 4 }], error: null });
    expect((await loadInsights(one.db, "me")).followerDelta).toBeNull();
  });

  it("a refused read says so rather than drawing zeroes", async () => {
    await expect(loadInsights(fake({ creator_totals: { data: null, error: { message: "no" } } }, { data: [], error: null }).db, "me")).rejects.toThrow();
  });

  it("the lines are the web's", () => {
    expect(followerDeltaLine(3)).toBe("+3 followers since tracking began");
    expect(followerDeltaLine(-1)).toBe("-1 follower since tracking began");
    expect(followerDeltaLine(0)).toBe("+0 followers since tracking began");
    expect(reachSplit(0, 0)).toBeNull();
    expect(reachSplit(1, 3)).toEqual({ pct: 75, line: "Most of your reach is people who don't follow you yet." });
    expect(reachSplit(2, 2)).toEqual({ pct: 50, line: "Most of your reach is people who don't follow you yet." });
    expect(reachSplit(3, 1)).toEqual({ pct: 25, line: "Most of your reach is people who already follow you." });
    expect(WEB).toContain("Most of your reach is people who don't follow you yet.");
    expect(WEB).toContain("Most of your reach is people who already follow you.");
    expect(WEB).toContain("since tracking began");
  });
});

describe("the ways in", () => {
  it("the profile tab and Creator tools both open it", () => {
    expect(code("apps/mobile/app/(tabs)/profile.tsx")).toContain('onPress={() => router.push("/insights")}');
    const creator = code("apps/mobile/app/creator.tsx");
    expect(creator).toMatch(/router\.push\("\/insights"\)\} style=\{styles\.fullList\}>\s*<Text style=\{styles\.fullListText\}>Totals and the full list<\/Text>/);
  });

  it("the profile's share button shares the open profile link, only with a username", () => {
    expect(code("apps/mobile/app/(tabs)/profile.tsx")).toMatch(/\{profileShareMessage\(username\) && \(\s*<Pressable[\s\S]*?Share\.share\(\{ message: profileShareMessage\(username\)! \}\)/);
  });
});
