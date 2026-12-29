import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { watchTracker, countAsWatched, WATCH_MS } from "../apps/mobile/src/shots/watch";
import { forgetRecordedWatches } from "../packages/core/src/watched";

/**
 * The phone's reel records views and watch time, as the web's ReelCard
 * does. Before 24 Dec 2026 it recorded neither: a Shot watched on a phone
 * never reached shot_views (the reel's seen penalty, Insights' views) or
 * shot_watch_stats (watch time, completion).
 */

function fakeDb() {
  const inserts: [string, Record<string, unknown>][] = [];
  const rpcs: [string, Record<string, unknown>][] = [];
  return {
    inserts,
    rpcs,
    db: {
      from: (table: string) => ({
        insert: (row: Record<string, unknown>) => {
          inserts.push([table, row]);
          return Promise.resolve({ data: null, error: null });
        },
      }),
      rpc: (fn: string, args: Record<string, unknown>) => {
        rpcs.push([fn, args]);
        return Promise.resolve({ data: null, error: null });
      },
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
  forgetRecordedWatches();
});

describe("watch time", () => {
  it("folds 250ms readings into one record_shot_watch on flush, against the trim", () => {
    const f = fakeDb();
    const t = watchTracker(f.db, "shot-1");
    for (let i = 0; i <= 20; i++) t.advance(i * 0.25, 10); // 0s → 5s of a 10s window
    t.flush();
    expect(f.rpcs).toEqual([
      [
        "record_shot_watch",
        { p_shot_id: "shot-1", p_watched_ms: 5000, p_duration_ms: 10000, p_completion: 50, p_replays: 0 },
      ],
    ]);
  });

  it("the loop back to the start counts as a replay", () => {
    const f = fakeDb();
    const t = watchTracker(f.db, "s");
    for (let i = 0; i <= 8; i++) t.advance(i * 0.25, 2);
    t.advance(0, 2);
    t.advance(0.25, 2);
    t.flush();
    expect(f.rpcs[0][1].p_replays).toBe(1);
    expect(f.rpcs[0][1].p_completion).toBe(100);
  });

  it("a flick past sends nothing, and a flush starts a new session", () => {
    const f = fakeDb();
    const t = watchTracker(f.db, "s");
    t.advance(0, 10);
    t.advance(0.25, 10);
    t.flush();
    expect(f.rpcs).toHaveLength(0);
    for (let i = 0; i <= 8; i++) t.advance(i * 0.25, 10);
    t.flush();
    t.flush();
    expect(f.rpcs).toHaveLength(1);
    expect(f.rpcs[0][1].p_watched_ms).toBe(2000);
  });

  it("a reading without a window (duration unknown yet) is not kept", () => {
    const f = fakeDb();
    const t = watchTracker(f.db, "s");
    for (let i = 0; i <= 20; i++) t.advance(i * 0.25, Number.NaN);
    t.flush();
    expect(f.rpcs).toHaveLength(0);
  });
});

describe("the view", () => {
  it("one shot_views row after WATCH_MS, not before, and once a session", async () => {
    vi.useFakeTimers();
    const f = fakeDb();
    countAsWatched(f.db, "s", "me");
    vi.advanceTimersByTime(WATCH_MS - 1);
    expect(f.inserts).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(f.inserts).toEqual([["shot_views", { shot_id: "s", viewer_id: "me" }]]);
    countAsWatched(f.db, "s", "me");
    vi.advanceTimersByTime(WATCH_MS);
    expect(f.inserts).toHaveLength(1);
  });

  it("swiping on before WATCH_MS cancels it", () => {
    vi.useFakeTimers();
    const f = fakeDb();
    const cancel = countAsWatched(f.db, "s", "me");
    vi.advanceTimersByTime(WATCH_MS / 2);
    cancel();
    vi.advanceTimersByTime(WATCH_MS);
    expect(f.inserts).toHaveLength(0);
  });
});

describe("the reel wires both in", () => {
  const src = readFileSync("apps/mobile/app/(tabs)/shots.tsx", "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");

  it("the progress poll folds the reading before the loop's seek", () => {
    const poll = src.slice(src.indexOf("const timer = setInterval"), src.indexOf("clearInterval(timer)"));
    const advance = poll.indexOf("watch.current?.advance(player.currentTime - trim.start, end - trim.start)");
    const seekAt = poll.indexOf("seek(player, trim.start)");
    expect(advance).toBeGreaterThan(-1);
    expect(seekAt).toBeGreaterThan(advance);
  });

  it("the view counts only while on screen, playing, signed in", () => {
    expect(src).toMatch(
      /const running = active && !paused && !shareOpen && !scrubbing && !pinching;[\s\S]*if \(!running \|\| !viewerId\) return;\s*return countAsWatched\(supabase as never, shot\.id, viewerId\);\s*\}, \[running, viewerId, shot\.id\]\)/,
    );
  });

  it("watch time is flushed when the Shot leaves the screen and when the app leaves the foreground", () => {
    const effect = src.slice(src.indexOf("const tracker = watchTracker("), src.indexOf("}, [active, viewerId, shot.id]);"));
    expect(effect).toMatch(/AppState\.addEventListener\("change", \(state\) => \{\s*if \(state !== "active"\) tracker\.flush\(\);/);
    expect(effect).toMatch(/return \(\) => \{\s*sub\.remove\(\);\s*watch\.current = null;\s*tracker\.flush\(\);/);
  });
});
