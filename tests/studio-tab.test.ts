import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import type { ItemRow } from "@hypefy/core/creator-content";
import { STUDIO_SORTS, sortStudio, studioFigures, tileCover } from "@hypefy/core/studio";

function row(id: string, over: Partial<ItemRow> = {}): ItemRow {
  return {
    kind: "shot",
    id,
    caption: null,
    cover: null,
    created_at: "2026-12-01T00:00:00Z",
    views: 0,
    reach: 0,
    hypes: 0,
    comments: 0,
    saves: 0,
    avg_completion: null,
    ...over,
  };
}

describe("sortStudio", () => {
  // Reach and hypes run in opposite orders here, so a sort that reads the
  // wrong column produces a visibly different order.
  const a = row("a", { reach: 13, hypes: 1, created_at: "2026-12-01T00:00:00Z" });
  const b = row("b", { reach: 2, hypes: 11, created_at: "2026-12-03T00:00:00Z" });
  const c = row("c", { reach: 8, hypes: 5, created_at: "2026-12-02T00:00:00Z" });

  it("Most people orders by reach", () => {
    expect(sortStudio([a, b, c], "people").map((r) => r.id)).toEqual(["a", "c", "b"]);
  });
  it("Most hyped orders by hypes", () => {
    expect(sortStudio([a, b, c], "hyped").map((r) => r.id)).toEqual(["b", "c", "a"]);
  });
  it("Newest orders by time", () => {
    expect(sortStudio([a, b, c], "recent").map((r) => r.id)).toEqual(["b", "c", "a"]);
  });
  it("breaks ties on recency, newest first", () => {
    const old = row("old", { reach: 5, created_at: "2026-11-01T00:00:00Z" });
    const fresh = row("fresh", { reach: 5, created_at: "2026-12-05T00:00:00Z" });
    expect(sortStudio([old, fresh], "people").map((r) => r.id)).toEqual(["fresh", "old"]);
  });
  it("reads bigint counts that arrive as strings", () => {
    const s = row("s", { reach: "20" });
    expect(sortStudio([a, s], "people")[0].id).toBe("s");
  });
  it("does not reorder the array it was given", () => {
    const input = [a, b, c];
    sortStudio(input, "people");
    expect(input.map((r) => r.id)).toEqual(["a", "b", "c"]);
  });
  it("offers exactly the three orders in the design, Most people first", () => {
    expect(STUDIO_SORTS.map((s) => s.key)).toEqual(["people", "hyped", "recent"]);
  });
});

describe("studioFigures", () => {
  it("maps each total to its own figure", () => {
    // All different, so a figure reading the wrong key cannot pass.
    const f = studioFigures({ views: 50, reach: 9, hypes: 35 }, 2);
    expect(Object.fromEntries(f.map((x) => [x.key, x.value]))).toEqual({
      views: 50,
      people: 9,
      hypes: 35,
      followers: 2,
    });
  });
  it("shows zeros, not blanks, before anything has loaded", () => {
    expect(studioFigures(null, null).map((x) => x.value)).toEqual([0, 0, 0, 0]);
  });
});

describe("tileCover", () => {
  const thumb = (u: string) => `${u}#small`;
  it("never puts a Shot's video file in a tile", () => {
    expect(tileCover({ kind: "shot", cover: "https://x/shot-media/u/1.mp4" }, thumb)).toBeNull();
    expect(tileCover({ kind: "shot", cover: "https://x/a.MOV?v=1" }, thumb)).toBeNull();
  });
  it("uses a Shot's poster as it is", () => {
    expect(tileCover({ kind: "shot", cover: "https://x/1-poster.jpg" }, thumb)).toBe("https://x/1-poster.jpg");
  });
  it("uses a post photo's small copy", () => {
    expect(tileCover({ kind: "post", cover: "https://x/p.jpg" }, thumb)).toBe("https://x/p.jpg#small");
  });
  it("gives a plain tile when there is no cover", () => {
    expect(tileCover({ kind: "post", cover: null }, thumb)).toBeNull();
  });
});

/*
 * What cannot be run here: which tab mounts what. Comments and imports are
 * stripped first so neither can satisfy a check.
 */
const code = (p: string) =>
  readFileSync(p, "utf8")
    .replace(/[/][*][\s\S]*?[*][/]/g, "")
    .replace(/(^|[^:])[/][/].*$/gm, "$1")
    .replace(/^import[\s\S]*?;\s*$/gm, "");

describe("where Studio appears", () => {
  it("your own profile's tabs render StudioTab for the Studio tab", () => {
    const src = code("src/components/profile/ProfileTabs.tsx");
    expect(src).toMatch(/\{\s*key:\s*"Studio"/);
    expect(src).toMatch(/tab\s*===\s*"Studio"\s*&&\s*<StudioTab\s+userId=\{userId\}\s*\/>/);
  });
  it("someone else's profile has no Studio", () => {
    const src = readFileSync("src/components/profile/PublicProfileTabs.tsx", "utf8");
    expect(src).not.toMatch(/StudioTab|"Studio"/);
  });
  it("a tile opens the How it did sheet with that tile's row", () => {
    const src = code("src/components/profile/StudioTab.tsx");
    expect(src).toMatch(/onClick=\{\(\)\s*=>\s*\{[^}]*setOpen\(row\)/);
    expect(src).toMatch(/<ItemDetailSheet\s+item=\{open\}/);
  });
  it("tiles take their picture through tileCover, and sort through sortStudio", () => {
    const src = code("src/components/profile/StudioTab.tsx");
    expect(src).toMatch(/const cover = tileCover\(row, postThumbUrl\)/);
    expect(src).toMatch(/\{cover && <OptimizedImage src=\{cover\}/);
    expect(src).toMatch(/sortStudio\(items, by\)/);
    expect(src).not.toMatch(/src=\{row\.cover\}/);
  });
  it("reads only the functions that filter on the signed-in user", () => {
    const src = code("src/components/profile/StudioTab.tsx");
    const rpcs = [...src.matchAll(/\.rpc\("([a-z_]+)"/g)].map((m) => m[1]).sort();
    expect(rpcs).toEqual(["creator_item_stats", "creator_totals"]);
  });
});
