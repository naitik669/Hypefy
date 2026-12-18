import { DIARY_HOURS } from "@/lib/diary";
import { COLOR_GROUPS, DIARY_COLORS, type DiaryColor } from "@hypefy/core/diary-colors";

/**
 * How a Diary page looks — shared by the cards, the composer, full-screen and
 * the archive, so all four are the same page.
 */

/** Share of the 24 hours remaining, 0..1. */
export function lifeLeft(createdAt: string, now = Date.now()): number {
  const ms = new Date(createdAt).getTime() + DIARY_HOURS * 3_600_000 - now;
  return Math.max(0, Math.min(1, ms / (DIARY_HOURS * 3_600_000)));
}

/**
 * "now", "5m ago", "3h ago" — how long ago a page went up. People read a
 * page by how fresh it is; how long it has left is the burn line's job.
 * A phone whose clock runs behind the server's reads "now", never a time
 * in the future.
 */
export function timeAgo(createdAt: string, now = Date.now()): string {
  const ms = now - new Date(createdAt).getTime();
  if (!(ms >= 60_000)) return "now";
  const m = Math.floor(ms / 60_000);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

/**
 * The note's type size, from its length.
 *
 * A two-word note set at the size of a paragraph looks like a mistake; a
 * paragraph set at the size of two words does not fit. Counted in grapheme-
 * ish units (Array.from) so an emoji counts once, not as two UTF-16 halves.
 */
export function noteSize(text: string): { size: number; clamp: number } {
  const n = Array.from(text.trim()).length;
  if (n <= 6) return { size: 44, clamp: 2 };
  if (n <= 14) return { size: 30, clamp: 3 };
  if (n <= 28) return { size: 22, clamp: 4 };
  if (n <= 44) return { size: 18, clamp: 5 };
  return { size: 15, clamp: 6 };
}

/**
 * The note's size on a card, px: as large as the card can take it, so a
 * page that says "HDB" fills its card instead of leaving it looking empty,
 * and a full sentence still fits in a few lines.
 *
 * Two limits, the smaller wins: one by how much there is to say, and one so
 * the longest word fits across the card on its own (a 6-letter word at 80px
 * would run off the edge). Measured for a card about 250px wide inside; wider
 * cards simply have room to spare.
 */
/**
 * The size for a caption kept to one line, as a photo page's is.
 *
 * Short words stay big; past about twenty characters it settles at 26px and
 * stops shrinking, because a caption small enough to fit sixty characters
 * across a card is too small to read. Anything that still does not fit
 * travels instead (see PageCaption) — so this only has to be close, and the
 * floor matters more than the arithmetic.
 */
export function lineSize(text: string, inside = 250): number {
  const n = Math.max(1, Array.from(text.trim()).length);
  // Bold letters average about 0.55em across a whole line, wider than the
  // 0.68em-per-character estimate fillSize uses on a single long word.
  return Math.max(26, Math.min(44, Math.floor(inside / (0.55 * n))));
}

export function fillSize(text: string, inside = 250): number {
  const t = text.trim();
  const n = Array.from(t).length;
  const byLength = n <= 3 ? 104 : n <= 6 ? 84 : n <= 10 ? 60 : n <= 16 ? 46 : n <= 24 ? 38 : n <= 36 ? 31 : n <= 48 ? 26 : 22;
  // Bold letters run about 0.68em wide; an emoji counts as a letter.
  const longest = Math.max(1, ...t.split(/\s+/).map((w) => Array.from(w).length));
  const byWord = Math.floor(inside / (0.68 * longest));
  return Math.max(18, Math.min(byLength, byWord));
}

/**
 * The page colours for an author's hue.
 *
 * One ink for every page — a deep, nearly neutral charcoal — with the
 * author's hue as a low glow in the top corner rather than the whole page.
 * The first version tinted each page fully in its hue and drew a border in
 * it; side by side, six saturated pages with six coloured outlines read as
 * noise. Here the pages match, and the colour says whose page it is quietly.
 *
 * No border: the edge is a one-pixel highlight along the top and a soft
 * shadow below, the way a sheet sits on a desk.
 */
export function pageTint(hue: number) {
  return {
    background: `radial-gradient(120% 85% at 0% 0%, hsl(${hue} 55% 42% / 0.22), transparent 62%), linear-gradient(172deg, hsl(${hue} 10% 14%), hsl(${hue} 8% 9.5%))`,
    shadow: `inset 0 1px 0 hsl(${hue} 60% 85% / 0.08), 0 20px 40px -28px rgb(0 0 0 / 0.9)`,
    burn: `hsl(${hue} 75% 66%)`,
    /** Full-screen: the same ink, the glow given more room. */
    screen: `radial-gradient(90% 60% at 10% 0%, hsl(${hue} 55% 40% / 0.35), transparent 70%), linear-gradient(180deg, hsl(${hue} 10% 12%), hsl(${hue} 8% 6%))`,
  };
}

// The colour table moved to @hypefy/core/diary-colors, so the phone draws
// playlists in the same colours. Re-exported so importers did not change.
export { COLOR_GROUPS, DIARY_COLORS, type ColorDef, type ColorGroupKey, type DiaryColor } from "@hypefy/core/diary-colors";

/** The groups as the colour picker shows them, Ink drawn in your hue. */
export function pageColorGroups(hue: number) {
  return COLOR_GROUPS.map((g) => ({
    key: g.key,
    label: g.label,
    colors: g.colors.map((c) => ({ key: c.key, label: c.label, background: swatchOf(c.key, hue) })),
  }));
}

/** A colour's key, or "ink" for anything unknown or unset. */
export function colorKey(color: string | null | undefined): DiaryColor {
  return DIARY_COLORS.some((c) => c.key === color) ? (color as DiaryColor) : "ink";
}

/** What a swatch shows for a colour. */
export function swatchOf(color: DiaryColor, hue: number): string {
  const c = DIARY_COLORS.find((d) => d.key === color)!;
  if (c.key === "ink") return `linear-gradient(135deg, hsl(${hue} 40% 34%), hsl(${hue} 8% 12%) 70%)`;
  const h2 = c.hue2 ?? c.hue;
  const l = c.lum ?? 0;
  return `linear-gradient(135deg, hsl(${c.hue} ${c.sat + 10}% ${52 + l * 1.5}%), hsl(${h2} ${c.sat}% ${(c.hue2 === undefined ? 26 : 34) + l}%))`;
}

/**
 * The page for a Diary: its chosen colour, or Ink in the author's hue. Same
 * four surfaces as pageTint, so every place a page is drawn takes either.
 * A Glow colour runs from its first ink at the top to its second at the foot.
 */
export function pageStops(color: string | null | undefined, hue: number): { from: string; to: string; glow: string } {
  const c = DIARY_COLORS.find((d) => d.key === colorKey(color))!;
  if (c.key === "ink") {
    return { from: `hsl(${hue} 10% 14%)`, to: `hsl(${hue} 8% 9.5%)`, glow: `hsl(${hue} 55% 42% / 0.22)` };
  }
  const { hue: h, sat: s } = c;
  const h2 = c.hue2 ?? h;
  const blend = c.hue2 !== undefined;
  const l = c.lum ?? 0;
  const s2 = Math.max(0, s - 6);
  return {
    from: `hsl(${h} ${s}% ${(blend ? 31 : 29) + l}%)`,
    to: `hsl(${h2} ${s2}% ${(blend ? 19 : 15) + l / 2}%)`,
    glow: `hsl(${h} ${s + 10}% 58% / 0.32)`,
  };
}

export function diaryTheme(color: string | null | undefined, hue: number) {
  const c = DIARY_COLORS.find((d) => d.key === colorKey(color))!;
  if (c.key === "ink") return pageTint(hue);
  const { hue: h, sat: s } = c;
  const h2 = c.hue2 ?? h;
  const blend = c.hue2 !== undefined;
  const l = c.lum ?? 0;
  const s2 = Math.max(0, s - 6);
  // A near-grey page gets a near-grey burn line, not a vivid one.
  const bs = s < 20 ? s + 40 : 90;
  const stops = pageStops(color, hue);
  return {
    background: `radial-gradient(120% 90% at 0% 0%, ${stops.glow}, transparent 60%), linear-gradient(165deg, ${stops.from}, ${stops.to})`,
    shadow: `inset 0 1px 0 hsl(${h} 80% 88% / 0.14), 0 22px 44px -26px hsl(${h2} 60% 6% / 0.95)`,
    burn: blend ? `linear-gradient(90deg, hsl(${h} ${bs}% 72%), hsl(${h2} ${bs}% 72%))` : `hsl(${h} ${bs}% 72%)`,
    screen: `radial-gradient(90% 60% at 10% 0%, hsl(${h} ${s + 10}% 55% / 0.45), transparent 70%), linear-gradient(180deg, hsl(${h} ${s}% ${24 + l}%), hsl(${h2} ${s2}% 9%))`,
  };
}
