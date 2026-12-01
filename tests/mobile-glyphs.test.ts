import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";

/**
 * Hypefy's own icons are the same shape on the phone as on the site.
 *
 * These three are hand-drawn in `src/components/ui/`, so unlike Lucide and
 * Phosphor there is no package to pin — the geometry is path data, and the
 * native copy is a copy. A copy with nothing checking it goes stale: the
 * star gets a point adjusted on the website, the phone keeps drawing the
 * old one, and nobody notices because nobody has both open at once.
 *
 * So every `d` string committed on the native side is asserted to appear,
 * character for character, in the web component it came from.
 */

const NATIVE = "apps/mobile/src/glyphs.tsx";

/** Which web component each native glyph was taken from. */
const SOURCES: ReadonlyArray<readonly [string, string]> = [
  ["HypeIcon", "src/components/ui/HypeIcon.tsx"],
  ["CommentIcon", "src/components/ui/CommentIcon.tsx"],
  ["ShareIcon", "src/components/ui/ShareIcon.tsx"],
];

function read(path: string): string {
  return readFileSync(path, "utf8");
}

/** Every `d="…"` in a file, in order. */
function paths(src: string): string[] {
  return [...src.matchAll(/\bd="([^"]+)"/g)].map((m) => m[1]);
}

/** The native file, sliced to one exported component. */
function nativeGlyph(name: string): string {
  const src = read(NATIVE);
  const start = src.indexOf(`export function ${name}(`);
  expect(start, `${name} is not exported from ${NATIVE}`).toBeGreaterThan(-1);
  const rest = src.slice(start + 1);
  const end = rest.indexOf("\nexport function ");
  return end === -1 ? rest : rest.slice(0, end);
}

describe("the hand-drawn icons match the website's", () => {
  for (const [name, webFile] of SOURCES) {
    it(`${name}: every committed path appears in ${webFile}`, () => {
      expect(existsSync(webFile), `${webFile} has moved`).toBe(true);
      const web = read(webFile);
      const committed = paths(nativeGlyph(name));

      expect(committed.length, `${name} committed no path data`).toBeGreaterThan(0);
      for (const d of committed) {
        expect(web, `${name}: this path is not in the web component any more:\n  ${d}`).toContain(d);
      }
    });
  }

  it("HypeIcon is the star, and only the star", () => {
    // One path. If the web grows a second element the native copy is
    // incomplete, and "every committed path is in the web" would still
    // pass — this is the assertion that catches a MISSING piece rather
    // than a changed one.
    expect(paths(nativeGlyph("HypeIcon")).length).toBe(1);
    expect(paths(read("src/components/ui/HypeIcon.tsx")).length).toBe(1);
  });

  it("CommentIcon is the bubble, and only the bubble", () => {
    expect(paths(nativeGlyph("CommentIcon")).length).toBe(1);
    expect(paths(read("src/components/ui/CommentIcon.tsx")).length).toBe(1);
  });

  it("ShareIcon takes the two paths of the share glyph, not the other three", () => {
    /*
     * ShareIcon.tsx exports four glyphs through one wrapper — Share, Send,
     * ShareNodes and Flip — so a blunt "same number of paths" check would
     * be wrong here. The share arrow is the first two, and they are named
     * so a reorder in that file is visible rather than silently pulling in
     * somebody else's geometry.
     */
    const committed = paths(nativeGlyph("ShareIcon"));
    expect(committed).toEqual([
      "M13.5 3.5 21 10.5l-7.5 7",
      "M21 10.5H11c-4.5 0-8 3.6-8 8.5",
    ]);
    const web = paths(read("src/components/ui/ShareIcon.tsx"));
    expect(web.slice(0, 2)).toEqual(committed);
  });

  it("all three are drawn on the same 24 grid the web uses", () => {
    const native = read(NATIVE);
    expect(native).toMatch(/const BOX = "0 0 24 24"/);
    for (const [, webFile] of SOURCES) {
      expect(read(webFile), `${webFile} is no longer 24x24`).toContain('viewBox="0 0 24 24"');
    }
  });

  /*
   * The Verified Spark badge (1 Dec 2026, option E). It replaced a squircle
   * with a white star drawn on top, so the three tests that held that shape
   * together (star rebuilt from an array, the rounded rect, the star
   * stroked in its own fill) went with it. The badge is now ONE path drawn
   * even-odd — a flower with a spark-shaped hole — and these hold that.
   */

  /** The single `d` a file draws the badge with, and the fill rule beside it. */
  function badgePath(src: string): string {
    const all = paths(src);
    expect(all.length, "the badge draws more or fewer than one path").toBe(1);
    return all[0];
  }

  /** "M… Z M… Z" → each subpath's on-curve points (arc radii and control points left out). */
  function subpaths(d: string): { points: [number, number][]; arcs: number }[] {
    const out: { points: [number, number][]; arcs: number }[] = [];
    for (const [, cmd, args] of d.matchAll(/([MLCAZ])([^MLCAZ]*)/g)) {
      const n = (args.match(/-?\d*\.?\d+/g) ?? []).map(Number);
      if (cmd === "M") out.push({ points: [], arcs: 0 });
      const cur = out.at(-1);
      if (!cur || cmd === "Z") continue;
      if (cmd === "A") cur.arcs += 1;
      // The end point is always the last pair, whatever the command.
      if (n.length >= 2) cur.points.push([n[n.length - 2], n[n.length - 1]]);
    }
    return out;
  }

  const radius = ([x, y]: [number, number]) => Math.hypot(x - 12, y - 12);

  it("the phone draws the web's badge: the same path, even-odd, in the same light", () => {
    const web = read("src/components/ui/VerifiedStar.tsx");
    const glyph = nativeGlyph("VerifiedStar");
    expect(badgePath(glyph)).toBe(badgePath(web));

    // Without even-odd the spark is filled in and the badge is a blue blob.
    expect(web).toContain('fillRule="evenodd"');
    expect(glyph).toContain('fillRule="evenodd"');

    const stops = [...web.matchAll(/stopColor="(#[0-9A-Fa-f]{6})"/g)].map((m) => m[1]);
    expect(stops).toEqual(["#6AA4FF", "#1B48CC"]);
    expect([...glyph.matchAll(/stopColor="(#[0-9A-Fa-f]{6})"/g)].map((m) => m[1])).toEqual(stops);
    expect(web).toContain('x1="0" y1="0" x2="0" y2="1"');
    expect(glyph).toMatch(/LinearGradient id=\{VERIFIED_LIT\} x1="0" y1="0" x2="0" y2="1"/);
  });

  it("the share card draws the same badge", () => {
    const web = badgePath(read("src/components/ui/VerifiedStar.tsx"));
    const og = read("src/app/(app)/u/[username]/opengraph-image.tsx");
    const seal = og.slice(og.indexOf("function Seal()"));
    expect(seal.indexOf("function Seal()"), "the share card has no Seal").toBe(0);
    expect(paths(seal)[0]).toBe(web);
    expect(seal.slice(0, seal.indexOf("\n}\n"))).toContain('fillRule="evenodd"');
  });

  it("the spark is a hole: it sits wholly inside the flower", () => {
    /*
     * Even-odd only cuts a hole while the inner shape stays inside the
     * outer one. A spark that touched the edge would turn into a notch, and
     * one drawn first would fill instead of cut.
     */
    const [flower, spark, ...rest] = subpaths(badgePath(read("src/components/ui/VerifiedStar.tsx")));
    expect(rest.length, "the badge has more than a flower and a spark").toBe(0);
    const flowerMin = Math.min(...flower.points.map(radius));
    const sparkMax = Math.max(...spark.points.map(radius));
    expect(flowerMin).toBeGreaterThan(9);
    expect(sparkMax).toBeLessThan(flowerMin - 2);
  });

  it("the spark has four rounded tips and the flower ten petals", () => {
    const [flower, spark] = subpaths(badgePath(read("src/components/ui/VerifiedStar.tsx")));
    // One arc rounds each tip.
    expect(spark.arcs).toBe(4);
    // Petals: local maxima of the flower's radius, walking round it.
    const r = flower.points.map(radius);
    const peaks = r.filter((v, i) => v > r[(i + r.length - 1) % r.length] && v >= r[(i + 1) % r.length]);
    expect(peaks.length).toBe(10);
  });

  it("and the stroke joins are round on both sides", () => {
    // A mitre instead of a round join turns the star's points into
    // spikes. Cheap to assert, and invisible until somebody looks.
    const native = read(NATIVE);
    expect(native).toMatch(/strokeLinejoin="round"/);
    expect(native).toMatch(/strokeLinecap="round"/);
  });
});
