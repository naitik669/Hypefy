// @vitest-environment node
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  FIRST_TAIL,
  REEL_PAGE,
  profileShotHref,
  reelAuthor,
  reelPageAfter,
  reelPageBefore,
  reelTail,
  type ShotsQuery,
  type ShotsSource,
} from "@/lib/shot-queue";

/**
 * A Shot opened from someone's profile plays THAT PERSON'S Shots, in the
 * profile's order, and nobody else's — on the first page and on every page
 * the reel fetches after it (Naitik, 2 Dec 2026). Before, a profile tile
 * opened /shots/<id>, which continued into the global reel.
 */

type Row = { id: string; user_id: string; created_at: string; removed_at: string | null };

/** The table, in memory, answering the same builder steps PostgREST would. */
function fakeDb(rows: Row[]): ShotsSource {
  const build = (keep: Row[]): ShotsQuery => ({
    eq: (c, v) => build(keep.filter((r) => r[c as keyof Row] === v)),
    neq: (c, v) => build(keep.filter((r) => r[c as keyof Row] !== v)),
    lt: (c, v) => build(keep.filter((r) => (r[c as keyof Row] as string) < (v as string))),
    lte: (c, v) => build(keep.filter((r) => (r[c as keyof Row] as string) <= (v as string))),
    gt: (c, v) => build(keep.filter((r) => (r[c as keyof Row] as string) > (v as string))),
    is: (c, v) => build(keep.filter((r) => r[c as keyof Row] === v)),
    order: (c, { ascending }) =>
      build(
        [...keep].sort((a, b) => {
          const x = a[c as keyof Row] as string;
          const y = b[c as keyof Row] as string;
          return ascending ? x.localeCompare(y) : y.localeCompare(x);
        }),
      ),
    limit: (n) => Promise.resolve({ data: keep.slice(0, n), error: null }),
  });
  return { from: () => ({ select: () => build(rows) }) };
}

const A = "author-a";
const B = "author-b";
const at = (day: number) => `2026-11-${String(day).padStart(2, "0")}T12:00:00+00:00`;
// Interleaved, so a global reel and a profile reel disagree at every step.
const ROWS: Row[] = [
  { id: "a1", user_id: A, created_at: at(1), removed_at: null },
  { id: "b2", user_id: B, created_at: at(2), removed_at: null },
  { id: "a3", user_id: A, created_at: at(3), removed_at: null },
  { id: "b4", user_id: B, created_at: at(4), removed_at: null },
  { id: "a5", user_id: A, created_at: at(5), removed_at: null },
  { id: "a6", user_id: A, created_at: at(6), removed_at: at(7) },
  { id: "b7", user_id: B, created_at: at(7), removed_at: null },
  { id: "a8", user_id: A, created_at: at(8), removed_at: null },
];
const ids = (r: { data: unknown[] | null }) => (r.data as Row[]).map((x) => x.id);

describe("whose Shots a reel is", () => {
  it("opened from a profile, the author's; any other way, nobody's in particular", () => {
    expect(reelAuthor("profile", A)).toBe(A);
    expect(reelAuthor(undefined, A)).toBeNull();
    expect(reelAuthor("share", A)).toBeNull();
    expect(reelAuthor(["profile"], A)).toBeNull();
  });

  it("a profile tile's link says where it came from", () => {
    expect(profileShotHref("a5")).toBe("/shots/a5?from=profile");
  });
});

describe("the first page after the opened Shot", () => {
  it("opened from a profile yields only that profile's Shots, older than the tapped one, newest first", async () => {
    const opened = ROWS.find((r) => r.id === "a5")!;
    const got = ids(await reelTail(fakeDb(ROWS), "*", opened, reelAuthor("profile", A)));
    expect(got).toEqual(["a3", "a1"]);
  });

  it("never the removed ones, and never the opened one twice", async () => {
    const opened = ROWS.find((r) => r.id === "a8")!;
    expect(ids(await reelTail(fakeDb(ROWS), "*", opened, A))).toEqual(["a5", "a3", "a1"]);
  });

  it("opened from a link, the global reel as before", async () => {
    const opened = ROWS.find((r) => r.id === "a5")!;
    expect(ids(await reelTail(fakeDb(ROWS), "*", opened, null))).toEqual(["a8", "b7", "b4", "a3", "b2", "a1"]);
  });

  it("is capped at the first page's size", async () => {
    const many: Row[] = Array.from({ length: FIRST_TAIL + 5 }, (_, i) => ({
      id: `m${i}`,
      user_id: A,
      created_at: `2026-10-01T00:00:${String(i).padStart(2, "0")}Z`,
      removed_at: null,
    }));
    const opened = { id: "x", user_id: A, created_at: "2027-01-01T00:00:00Z", removed_at: null };
    expect((await reelTail(fakeDb(many), "*", opened, A)).data).toHaveLength(FIRST_TAIL);
  });
});

describe("every page after that", () => {
  it("older pages from a profile reel stay on that profile", async () => {
    const got = ids(await reelPageBefore(fakeDb(ROWS), "*", at(5), A));
    expect(got).toEqual(["a3", "a1"]);
    expect(got.length).toBeLessThanOrEqual(REEL_PAGE);
  });

  it("older pages never bring a removed Shot", async () => {
    expect(ids(await reelPageBefore(fakeDb(ROWS), "*", at(9), A))).toEqual(["a8", "a5", "a3", "a1"]);
  });

  it("older pages of the global reel are everybody's", async () => {
    expect(ids(await reelPageBefore(fakeDb(ROWS), "*", at(5), null))).toEqual(["b4", "a3", "b2", "a1"]);
  });

  it("the check for new Shots from a profile reel finds only that profile's", async () => {
    expect(ids(await reelPageAfter(fakeDb(ROWS), "*", at(5), A))).toEqual(["a8", "a6"]);
    expect(ids(await reelPageAfter(fakeDb(ROWS), "*", at(5), null))).toEqual(["a8", "b7", "a6"]);
  });
});

/* What cannot be run here: that the page, the grid and the client feed use
 * the functions above and hand them the author. Source-read, comments
 * stripped (JSX and block comments, then line comments). */
const strip = (s: string) =>
  s
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/^\s*\/\*[\s\S]*?\*\//gm, "")
    .replace(/^\s*\/\/.*$/gm, "");
const read = (p: string) => strip(readFileSync(p, "utf8"));

describe("the reel is wired to it", () => {
  it("the Shot page reads ?from and passes the author to the tail and to the feed", () => {
    const src = read("src/app/(app)/shots/[shotId]/page.tsx");
    expect(src).toMatch(/const authorId = reelAuthor\(sp\.from, opened\.user_id\)/);
    expect(src).toMatch(/reelTail\([^)]*, SELECT, opened, authorId\)/);
    expect(src).toMatch(/<ReelsFeed[^>]*authorId=\{authorId\}/);
  });

  it("the client feed's later pages and its new-Shots check both carry the author", () => {
    const src = read("src/components/shots/ReelsFeed.tsx");
    expect(src).toMatch(/nextReelPage<Reel>\([^;]*?MORE_SHOT_COLS,\s*from,\s*authorId,/);
    expect(src).toMatch(/reelPageAfter\([\s\S]*?authorId,\s*\)/);
    // No second, unscoped query for more Shots anywhere in the feed.
    expect(src).not.toMatch(/\.from\("shots"\)\s*\.select\([^)]*\)\s*\.(lt|gt)\("created_at"/);
  });

  it("a profile's Shots tiles link with ?from=profile", () => {
    const src = read("src/components/profile/ProfileGrids.tsx");
    const grid = src.slice(src.indexOf("export function ShotsGrid"), src.indexOf("export function ShotCover"));
    expect(grid).toContain("href={profileShotHref(s.id)}");
    expect(grid).not.toContain("href={`/shots/");
  });
});
