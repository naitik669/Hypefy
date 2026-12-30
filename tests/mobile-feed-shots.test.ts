import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { FEED_SHOT_WINDOW, feedShots, mixFeed } from "../apps/mobile/src/feed/shots-mix";
import { SHOT_COLUMNS, loadShot, startAt } from "../apps/mobile/src/shots/load";
import { loadFeed, type FeedContext } from "../apps/mobile/src/feed/load";

/**
 * Shots in the phone's feed, as the web's home page mixes them, and the
 * Shots tab opening at the one tapped.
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

const NOW = Date.parse("2026-12-14T12:00:00Z");
const shot = (id: string, user: string, hoursAgo = 1, hypes = 0) => ({
  id,
  user_id: user,
  media_url: `https://x/${id}.mp4`,
  poster_url: null,
  caption: null,
  created_at: new Date(NOW - hoursAgo * 3600_000).toISOString(),
  hype_count: hypes,
  comment_count: 0,
  save_count: 0,
  duration_secs: 10,
  trim_start: null,
  trim_end: null,
  profiles: [{ id: user, display_name: user, username: user, avatar_hue: 1, avatar_url: null, is_verified: false, is_premium: false, avatar_decoration: null }],
});

function fake(shots: unknown[], views: { shot_id: string }[] = [], refuse?: string) {
  const calls: { table: string; ops: [string, unknown[]][] }[] = [];
  const client = {
    from(table: string) {
      const call = { table, ops: [] as [string, unknown[]][] };
      calls.push(call);
      const b: Record<string, unknown> = {};
      for (const op of ["select", "eq", "in", "order", "limit"]) {
        b[op] = (...a: unknown[]) => {
          call.ops.push([op, a]);
          return b;
        };
      }
      b.then = (ok: (v: unknown) => unknown) =>
        Promise.resolve(
          refuse === table ? { data: null, error: { message: "no" } } : { data: table === "shots" ? shots : views, error: null },
        ).then(ok);
      return b;
    },
  };
  return { client: client as never, calls };
}

describe("which Shots", () => {
  it("the newest thirty, with the trim, so the card plays what the author kept", async () => {
    const f = fake([shot("a", "u1")]);
    await feedShots(f.client, "me", {}, NOW, 1);
    expect(f.calls[0].ops).toEqual([
      ["select", [SHOT_COLUMNS]],
      ["order", ["created_at", { ascending: false }]],
      ["limit", [FEED_SHOT_WINDOW]],
    ]);
    expect(FEED_SHOT_WINDOW).toBe(30);
    expect(SHOT_COLUMNS).toMatch(/trim_start, trim_end/);
    expect(readFileSync("src/app/(app)/home/page.tsx", "utf8")).toMatch(/\.from\("shots"\)[\s\S]{0,400}\.limit\(30\)/);
  });

  it("never from blocked or muted people, nor ones you hid", async () => {
    const f = fake([shot("a", "blocked"), shot("b", "u2"), shot("c", "u3")]);
    const out = await feedShots(f.client, "me", { blocked: new Set(["blocked"]), hiddenShots: new Set(["c"]) }, NOW, 1);
    expect(out.map((s) => s.id)).toEqual(["b"]);
  });

  it("one you have watched scores below one you have not, asked for these only", async () => {
    const f = fake([shot("a", "u1"), shot("b", "u2")], [{ shot_id: "a" }]);
    const out = await feedShots(f.client, "me", {}, NOW, 1);
    expect(out.map((s) => s.id)).toEqual(["b", "a"]);
    expect(f.calls[1].ops).toContainEqual(["eq", ["viewer_id", "me"]]);
    expect(f.calls[1].ops).toContainEqual(["in", ["shot_id", ["a", "b"]]]);
  });

  it("someone you follow scores above a stranger", async () => {
    const f = fake([shot("a", "stranger"), shot("b", "friend")]);
    const out = await feedShots(f.client, "me", { following: new Set(["friend"]) }, NOW, 1);
    expect(out[0].id).toBe("b");
  });

  it("a refused Shots read is no Shots, said in the log, never a failed feed", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await feedShots(fake([], [], "shots").client, "me", {}, NOW, 1)).toEqual([]);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe("what the feed hands the Shots", () => {
  it("who you follow, who is left out (blocked and muted), and the Shots you hid", async () => {
    const answer = (table: string) =>
      table === "follows" ? [{ following_id: "friend" }] : [];
    const client = {
      from(table: string) {
        const b: Record<string, unknown> = {};
        for (const op of ["select", "eq", "in", "is", "order", "limit", "gt", "not"]) b[op] = () => b;
        b.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: answer(table), error: null }).then(ok);
        return b;
      },
      rpc(fn: string) {
        const data =
          fn === "blocked_either_way"
            ? ["enemy"]
            : fn === "feed_exclusions"
              ? { muted: ["loud"], posts: [], shots: ["hidden-shot"] }
              : null;
        return Promise.resolve({ data, error: null });
      },
    };
    const context: FeedContext = {};
    await loadFeed(client as never, "me", context);
    expect([...(context.following ?? [])]).toEqual(["friend"]);
    expect([...(context.blocked ?? [])].sort()).toEqual(["enemy", "loud"]);
    expect([...(context.hiddenShots ?? [])]).toEqual(["hidden-shot"]);
  });
});

describe("where they go", () => {
  const posts = Array.from({ length: 16 }, (_, i) => ({ id: `p${i}`, user_id: `a${i}` }));

  it("core placeShots: not before the fourth slot, six apart, two for sixteen posts", () => {
    const items = mixFeed(posts, [shot("s1", "x"), shot("s2", "y"), shot("s3", "z")] as never);
    const at = items.map((it, i) => (it.kind === "shot" ? i : -1)).filter((i) => i >= 0);
    expect(at).toEqual([3, 10]);
  });

  it("a thin feed has none", () => {
    expect(mixFeed(posts.slice(0, 2), [shot("s1", "x")] as never).every((i) => i.kind === "post")).toBe(true);
  });
});

describe("the reel opens at the Shot tapped", () => {
  const list = [{ id: "a" }, { id: "b" }, { id: "c" }];
  it("that Shot first, the rest in order", () => {
    expect(startAt(list, "c").map((s) => s.id)).toEqual(["c", "a", "b"]);
  });
  it("unknown, absent or already first leaves it as it was", () => {
    expect(startAt(list, "zz")).toBe(list);
    expect(startAt(list, undefined)).toBe(list);
    expect(startAt(list, "a")).toBe(list);
  });
});

/**
 * 24 Dec 2026. The tab stays mounted, so a Shot posted after it loaded was
 * not in its reel, and tapping it in the feed opened somebody else's.
 */
describe("a tapped Shot the reel does not hold", () => {
  const db = (answer: { data: unknown; error: unknown }) => {
    const ops: unknown[][] = [];
    const b: Record<string, unknown> = {};
    for (const op of ["select", "eq", "is"]) b[op] = (...a: unknown[]) => (ops.push([op, ...a]), b);
    b.maybeSingle = async () => answer;
    return { client: { from: (t: string) => (ops.push(["from", t]), b) } as never, ops };
  };

  it("is read by its id, with what the reel draws", async () => {
    const h = db({ data: shot("s9", "ann"), error: null });
    const got = await loadShot(h.client, "s9");
    expect(h.ops).toEqual([["from", "shots"], ["select", SHOT_COLUMNS], ["eq", "id", "s9"], ["is", "removed_at", null]]);
    expect(got?.profiles?.username).toBe("ann");
  });

  it("is null when it is gone", async () => {
    expect(await loadShot(db({ data: null, error: null }).client, "s9")).toBeNull();
  });

  it("is waited for, put in once with what you did to it, and never fetched back", () => {
    const TAB = code("apps/mobile/app/(tabs)/shots.tsx");
    expect(TAB).toMatch(/const missing = !!start && !!shots && !shots\.some\(\(s\) => s\.id === start\) && asked !== start;/);
    expect(TAB).toMatch(/if \(!shots \|\| missing\) \{/);
    expect(TAB).toMatch(/if \(!found \|\| !mine\) \{\s*setAsked\(start\);/);
    expect(TAB).toMatch(/hyped: new Set\(\[\.\.\.v\.hyped, \.\.\.mine\.hyped\]\)/);
    expect(TAB).toMatch(/setAsked\(start\);\s*setShots\(\(s\) => \(s && !s\.some\(\(x\) => x\.id === found\.id\) \? \[found, \.\.\.s\] : s\)\);/);
    expect(TAB).toMatch(/setAsked\(start \?\? null\);\s*setShots\(\(prev\) => prev\?\.filter/);
  });
});

describe("the screens", () => {
  const HOME = code("apps/mobile/app/(tabs)/home.tsx");
  const CARD = code("apps/mobile/src/feed/ShotFeedCard.tsx");
  const TAB = code("apps/mobile/app/(tabs)/shots.tsx");

  it("Home mixes them in and plays only the one most in view, only while in front", () => {
    expect(HOME).toMatch(/const items =[\s\S]{0,200}?mixFeed\(rows, shots, ads\)/);
    expect(HOME).toMatch(/data=\{items\}/);
    expect(HOME).toMatch(/itemVisiblePercentThreshold: 60/);
    expect(HOME).toMatch(/active=\{focused && playingShot === item\.shot\.id\}/);
    expect(HOME).toMatch(/setShots\(\(prev\) => prev\.filter\(\(s\) => s\.user_id !== userId\)\)/);
  });

  it("the card: muted, 4:5, from the trim, hyped as a Shot, tap opens the reel at it", () => {
    expect(CARD).toMatch(/const \[muted, setMuted\] = useState\(true\)/);
    expect(CARD).toMatch(/const TILE_RATIO = 4 \/ 5;/);
    expect(CARD).toMatch(/if \(trim\.start > 0\) p\.currentTime = trim\.start;/);
    expect(CARD).toMatch(/if \(player\.currentTime >= \(trim\.end \?\? Infinity\)\) seek\(player, trim\.start\)/);
    expect(CARD).toMatch(/useHypeMark\("shot", shot\.id, shot\.user_id,/);
    expect(CARD).toMatch(/params: \{ start: shot\.id \}/);
    // 18 Dec 2026: Not interested takes a Shot off the reel (tests/mobile-shot-disc), around the same startAt.
    // 25 Dec 2026: through the reel's slides, which add the two cards (tests/mobile-shot-ends).
    expect(TAB).toMatch(/items: startAt\(shots, start\)/);
    expect(TAB).toMatch(/withoutDismissed\(order\.items, dismissed\)/);
    expect(TAB).toMatch(/reelSlides\(shown, [\s\S]*data=\{slides\}/);
  });
});
