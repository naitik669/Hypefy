import type { SupabaseClient } from "@supabase/supabase-js";
import { COLOR_GROUPS, DIARY_COLORS } from "@hypefy/core/diary-colors";

/**
 * Moved from src/lib/folders.ts, so the phone reads playlists the same way.
 *
 * Saved folders — what the database calls collections.
 *
 * A folder holds posts and Shots, has a colour (a key from the same palette
 * as Spotlight pages) and an emoji, and sits in the order you gave it. Being
 * in a folder means being saved: see migration 0074.
 */

export type FolderCover = { kind: "post" | "shot"; thumb: string | null; video: string | null };

export type Folder = {
  id: string;
  name: string;
  emoji: string | null;
  color: string;
  position: number;
  coverUrl: string | null;
  itemCount: number;
  /** Its newest four, for the mosaic. */
  covers: FolderCover[];
  /** Yours, or one you were invited to and joined. */
  isOwner: boolean;
  /** People who joined it, not counting its owner. */
  memberCount: number;
  /** Whose it is, for a shared one. */
  ownerUsername: string | null;
};

/** The colours a folder can be — the page palette, less Ink. */
export const FOLDER_COLORS = DIARY_COLORS.filter((c) => c.key !== "ink");

/** The same groups as a page's colour line, less Ink, drawn as folder tiles. */
export function folderColorGroups() {
  return COLOR_GROUPS.map((g) => ({
    key: g.key,
    label: g.label,
    colors: g.colors.filter((c) => c.key !== "ink").map((c) => ({ key: c.key, label: c.label, background: folderFill(c.key).background })),
  }));
}

/**
 * The seven a new folder cycles through, one from each family and round the
 * wheel — and the ones a folder with no colour saved is drawn in, picked by
 * its id. The order must not change, or those older folders change colour.
 */
const DEFAULTS = (["plum", "cobalt", "teal", "forest", "moss", "ember", "rose"] as const).map(
  (k) => FOLDER_COLORS.find((c) => c.key === k)!
);

/** A colour for a new folder: the next one round the wheel. */
export function nextFolderColor(count: number): string {
  return DEFAULTS[count % DEFAULTS.length].key;
}

/** A folder's tile colour. Unknown or unset colours pick one from its id, so
 *  older folders are not all the same. */
export function folderFill(color: string | null | undefined, seed = "") {
  const p = folderPaint(color, seed);
  // "Everything": not a folder, so none of the folder colours — the app's
  // own dark with a breath of its lime.
  if (p.key === "all")
    return {
      key: "all",
      background: "radial-gradient(120% 90% at 0% 0%, rgb(163 230 53 / 0.2), transparent 60%), linear-gradient(160deg, #2a2a2a, #151515)",
      ink: "#a3e635",
    };
  const { glow, from, to, ink } = p;
  return {
    key: p.key,
    background: `radial-gradient(120% 90% at 0% 0%, hsl(${glow.h} ${glow.s}% ${glow.l}% / ${glow.a}), transparent 62%), linear-gradient(160deg, hsl(${from.h} ${from.s}% ${from.l}%), hsl(${to.h} ${to.s}% ${to.l}%))`,
    ink: `hsl(${ink.h} ${ink.s}% ${ink.l}%)`,
  };
}

export type Hsl = { h: number; s: number; l: number; a: number };

/**
 * A folder's tile as numbers, for a client that cannot read a CSS gradient
 * (the phone draws it with react-native-svg): a glow from the top-left
 * corner (a radial reaching 120% across and 90% down, fading out at
 * `glowStop`) over a 160-degree linear from `from` to `to`. folderFill
 * writes these same numbers as CSS.
 */
export function folderPaint(
  color: string | null | undefined,
  seed = "",
): { key: string; glow: Hsl; glowStop: number; from: Hsl; to: Hsl; ink: Hsl } {
  if (color === "all")
    return {
      key: "all",
      // rgb(163 230 53) = the lime; #2a2a2a and #151515 = 16.5% and 8.2% grey.
      glow: { h: 83, s: 78, l: 55, a: 0.2 },
      glowStop: 0.6,
      from: { h: 0, s: 0, l: 16.5, a: 1 },
      to: { h: 0, s: 0, l: 8.2, a: 1 },
      ink: { h: 83, s: 78, l: 55, a: 1 },
    };
  const known = FOLDER_COLORS.find((c) => c.key === color);
  const c = known ?? DEFAULTS[[...seed].reduce((n, ch) => n + ch.charCodeAt(0), 0) % DEFAULTS.length];
  const h2 = c.hue2 ?? c.hue;
  const l = c.lum ?? 0;
  return {
    key: c.key,
    glow: { h: c.hue, s: c.sat + 12, l: 60, a: 0.5 },
    glowStop: 0.62,
    from: { h: c.hue, s: c.sat, l: 34 + l, a: 1 },
    to: { h: h2, s: Math.max(0, c.sat - 6), l: (c.hue2 === undefined ? 17 : 22) + l / 2, a: 1 },
    ink: { h: c.hue, s: c.sat < 20 ? c.sat + 40 : 90, l: 80, a: 1 },
  };
}

/** A get_folders row, read defensively. */
export function toFolder(r: {
  id: string;
  name: string;
  emoji: string | null;
  color: string | null;
  position: number;
  cover_url: string | null;
  item_count: number;
  covers: unknown;
  is_owner?: boolean | null;
  member_count?: number | null;
  owner_username?: string | null;
}): Folder {
  const covers = Array.isArray(r.covers) ? (r.covers as Record<string, unknown>[]) : [];
  return {
    id: r.id,
    name: r.name,
    emoji: r.emoji,
    color: folderFill(r.color, r.id).key,
    position: r.position,
    coverUrl: r.cover_url,
    itemCount: Number(r.item_count) || 0,
    // A row read straight from the table (a playlist just made, or opened by
    // its own page) carries none of these: it is the reader's own.
    isOwner: r.is_owner !== false,
    memberCount: Number(r.member_count) || 0,
    ownerUsername: r.owner_username ?? null,
    covers: covers.slice(0, 4).map((c) => ({
      kind: c.kind === "shot" ? "shot" : "post",
      thumb: typeof c.thumb === "string" && c.thumb ? c.thumb : null,
      video: typeof c.video === "string" && c.video ? c.video : null,
    })),
  };
}

/**
 * Moved from FolderArt.tsx (was `cells`). What the mosaic shows: a chosen cover first, then the newest things, four
 * at most.
 */
export function folderCells(folder: Pick<Folder, "coverUrl" | "covers">): FolderCover[] {
  const newest = folder.covers.filter((c) => c.thumb || c.video);
  if (!folder.coverUrl) return newest.slice(0, 4);
  return [{ kind: "post" as const, thumb: folder.coverUrl, video: null }, ...newest.filter((c) => c.thumb !== folder.coverUrl)].slice(0, 4);
}

/** Emoji offered when you make or edit a folder. */
export const FOLDER_EMOJI = ["✨", "🔥", "🎧", "📸", "🍜", "✈️", "👟", "💭", "🎬", "🏠", "💪", "🌙"];

/**
 * Make a folder at the end of yours. Its position is one past the last, so
 * it lands last even after you have arranged them (arranging numbers from 0).
 */
export async function makeFolder(
  supabase: Pick<SupabaseClient, "from">,
  userId: string,
  draft: { name: string; emoji: string | null; color: string },
  after: Pick<Folder, "position">[]
): Promise<Folder | null> {
  const { data, error } = await supabase
    .from("collections")
    .insert({
      user_id: userId,
      name: draft.name,
      emoji: draft.emoji,
      color: draft.color,
      position: after.reduce((m, f) => Math.max(m, f.position), -1) + 1,
    })
    .select("id, name, emoji, color, position, cover_url")
    .single();
  if (error || !data) return null;
  return toFolder({ ...data, item_count: 0, covers: [] });
}

/** The trimmed name, or null if it will not do (1–40 characters). */
export function cleanFolderName(name: string): string | null {
  const n = name.trim().replace(/\s+/g, " ");
  return n.length >= 1 && n.length <= 40 ? n : null;
}
