/**
 * A Spotlight page, as a chat draws the one a DM answers: the snapshot
 * send_page_reply copies into the message, the page's colours, and the
 * size its words are set at. Moved from the web's DiaryPage, PageReplyEmbed
 * and lib/diary so the phone's page-reply card matches.
 */

import { DIARY_COLORS, type DiaryColor } from "./diary-colors";

export const DIARY_HOURS = 24;

/**
 * A page as a line of text, for places that can only show words — the
 * status bubble on a profile, the line under a chat in the inbox. A page can
 * be just a photo, and an empty bubble reads as broken.
 */
export function pageText(text: string | null | undefined): string {
  return text?.trim() ? text : "📷 Photo";
}

/** A colour's key, or "ink" for anything unknown or unset. */
export function colorKey(color: string | null | undefined): DiaryColor {
  return DIARY_COLORS.some((c) => c.key === color) ? (color as DiaryColor) : "ink";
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
 * The page a DM answers, as send_page_reply copied it into the message —
 * so it still shows after the page itself has gone.
 */
export type PageSnapshot = {
  text: string;
  color: string | null;
  hue: number;
  writtenAt: string | null;
  /** The page's photo, when it had one. */
  imageUrl: string | null;
  track: { title: string; artist?: string | null; artwork?: string | null } | null;
};

/** The snapshot from a message's metadata, or null if it has none. */
export function pageSnapshot(metadata: unknown): PageSnapshot | null {
  const page = (metadata as { page?: Record<string, unknown> } | null)?.page;
  if (!page || typeof page.text !== "string") return null;
  const track = page.track as { title?: unknown; artist?: unknown; artwork?: unknown } | null;
  return {
    text: page.text,
    color: typeof page.color === "string" ? page.color : null,
    hue: typeof page.hue === "number" ? page.hue : 280,
    writtenAt: typeof page.written_at === "string" ? page.written_at : null,
    // Only a stored picture: this came out of a message, so it is not trusted to be one.
    imageUrl: typeof page.image_url === "string" && page.image_url.startsWith("https://") ? page.image_url : null,
    track:
      track && typeof track.title === "string"
        ? {
            title: track.title,
            artist: String(track.artist ?? ""),
            artwork: typeof track.artwork === "string" && track.artwork ? track.artwork : null,
          }
        : null,
  };
}

