import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  ENGAGEMENT_CAP,
  QUALITY_WEIGHT,
  ageDecay,
  baseScore,
  discoverScore,
  qualityOf,
  withQuality,
  type QualityRow,
} from "@hypefy/core/discover-rank";

/*
 * Discover ranks on hypes-per-person and watch-to-the-end at full weight
 * (Naitik's decision, 8 Dec 2026). These tests drive the arithmetic and the
 * merge; the page wiring is checked as text, comments stripped.
 */

const NOW = Date.parse("2026-12-08T12:00:00Z");
const hoursAgo = (h: number) => new Date(NOW - h * 3_600_000).toISOString();

describe("qualityOf", () => {
  it("is zero with no signals", () => {
    expect(qualityOf({})).toBe(0);
    expect(qualityOf({ hype_rate: null, completion: null })).toBe(0);
  });
  it("weights each ratio by QUALITY_WEIGHT", () => {
    // Different values for each, so a swapped or dropped term changes the sum.
    expect(qualityOf({ hype_rate: 0.5, completion: 0 })).toBe(15);
    expect(qualityOf({ hype_rate: 0, completion: 0.2 })).toBeCloseTo(6);
    expect(qualityOf({ hype_rate: 0.5, completion: 0.2 })).toBeCloseTo(21);
  });
  it("reaches the engagement cap at most: full weight, no more", () => {
    expect(qualityOf({ hype_rate: 1, completion: 1 })).toBe(ENGAGEMENT_CAP);
    expect(qualityOf({ hype_rate: 7, completion: 3 })).toBe(ENGAGEMENT_CAP);
    expect(QUALITY_WEIGHT * 2).toBe(60);
  });
  it("never goes negative", () => {
    expect(qualityOf({ hype_rate: -1, completion: -0.5 })).toBe(0);
  });
});

describe("baseScore counts quality, decayed like engagement", () => {
  const plain = { created_at: hoursAgo(30), hype_count: 2 };
  it("adds qualityOf times the age decay", () => {
    const withQ = { ...plain, hype_rate: 1, completion: 0.4 };
    const diff = baseScore(withQ, NOW) - baseScore(plain, NOW);
    expect(diff).toBeCloseTo(42 * ageDecay(30));
    expect(ageDecay(30)).toBe(0.6);
  });
  it("is unchanged when there are no signals", () => {
    expect(baseScore({ ...plain, hype_rate: null }, NOW)).toBe(baseScore(plain, NOW));
  });
  it("lets a well-watched Shot pass a busier one that people skipped", () => {
    const busy = { created_at: hoursAgo(10), hype_count: 6, hype_rate: 0.2, completion: 0.1 };
    const loved = { created_at: hoursAgo(10), hype_count: 3, hype_rate: 1, completion: 0.9 };
    expect(baseScore(loved, NOW)).toBeGreaterThan(baseScore(busy, NOW));
  });
});

describe("discoverScore passes quality through", () => {
  it("scores the same item higher by exactly the decayed quality", () => {
    const ctx = {
      now: NOW,
      interests: new Set<string>(),
      authorAffinity: {},
      tagAffinity: {},
      followedTags: new Set<string>(),
    };
    const x = { created_at: hoursAgo(5), user_id: "u", hype_count: 1 };
    const d = discoverScore({ ...x, hype_rate: 0.5 }, ctx) - discoverScore(x, ctx);
    expect(d).toBeCloseTo(15 * ageDecay(5));
  });
});

describe("withQuality", () => {
  const rows: QualityRow[] = [
    { kind: "shot", id: "a", hype_rate: "0.8", completion: "0.5" },
    { kind: "post", id: "a", hype_rate: 0.1, completion: null },
    { kind: "shot", id: "b", hype_rate: null, completion: 0.3 },
  ];
  it("matches on kind as well as id", () => {
    const [a] = withQuality([{ id: "a" }], "post", rows);
    expect(a).toEqual({ id: "a", hype_rate: 0.1, completion: null });
  });
  it("reads numerics that arrive as strings", () => {
    const [a] = withQuality([{ id: "a" }], "shot", rows);
    expect(a).toEqual({ id: "a", hype_rate: 0.8, completion: 0.5 });
  });
  it("leaves items with no row exactly as they were", () => {
    const out = withQuality([{ id: "z", hype_count: 4 }], "shot", rows);
    expect(out).toEqual([{ id: "z", hype_count: 4 }]);
  });
  it("leaves the whole pool as it was when the function is missing or failed", () => {
    const pool = [{ id: "a" }, { id: "b" }];
    expect(withQuality(pool, "shot", null)).toEqual(pool);
    expect(withQuality(pool, "shot", undefined)).toEqual(pool);
  });
  it("keeps order and length", () => {
    const pool = [{ id: "b" }, { id: "z" }, { id: "a" }];
    expect(withQuality(pool, "shot", rows).map((x) => x.id)).toEqual(["b", "z", "a"]);
  });
});

const code = (p: string) =>
  readFileSync(p, "utf8")
    .replace(/[/][*][\s\S]*?[*][/]/g, "")
    .replace(/(^|[^:])[/][/].*$/gm, "$1")
    .replace(/^import[\s\S]*?;\s*$/gm, "");

describe("the Discover page uses it", () => {
  const src = code("src/app/(app)/discover/page.tsx");
  it("asks discover_quality for the ids of the pool it fetched", () => {
    expect(src).toMatch(/rpc\("discover_quality"[^)]*,\s*\{\s*p_post_ids:\s*\(postsRes\.data \?\? \[\]\)\.map\(\(p\)\s*=>\s*p\.id\),\s*p_shot_ids:\s*\(shotsRes\.data \?\? \[\]\)\.map\(\(s\)\s*=>\s*s\.id\)/);
  });
  it("never mistakes a refused call for real signals", () => {
    expect(src).toMatch(/const quality = qualityError \? null : /);
  });
  it("attaches it to posts as posts and to Shots as Shots, before scoring", () => {
    expect(src).toMatch(/const posts = withQuality\(\(postsRes\.data \?\? \[\]\)\.map\(one\), "post", quality\)/);
    expect(src).toMatch(/const shots = withQuality\(\(shotsRes\.data \?\? \[\]\)\.map\(one\), "shot", quality\)/);
  });
});
