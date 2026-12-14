import { clampRatio, distribute, pinHeight } from "@hypefy/core/masonry";
import { mixShotsSplit, type Mixed } from "@hypefy/core/discover-mix";
import type { PhosphorIconName } from "../phosphor-paths";

/**
 * The web's PinFeed (src/components/discover/PinFeed.tsx) and DiscoverFilter,
 * outside React: which tiles, in which column, and the filter's lists.
 */

/** Three across, on every screen, as the web's COLUMNS. */
export const COLUMNS = 3;
/** Tiles revealed per step as you near the bottom: the web's STEP. */
export const STEP = 24;
/** A Shot tile is 9:16, so its height per unit of width. */
export const SHOT_HEIGHT = 16 / 9;

type PinLike = { id: string; image_urls: string[] | null; image_url: string | null; caption: string | null; body?: string | null; aspect_ratio: number | null };

export const imageOf = (p: PinLike): string | null => p.image_urls?.[0] ?? p.image_url ?? null;
export const textOf = (p: PinLike): string => (p.caption ?? p.body ?? "").trim();

/**
 * The tiles: Shots mixed through the posts as the web mixes them on first
 * load. The Shots the first stretch has no room for wait, on the web, for
 * older pages that the phone does not fetch (no endless feed yet), so they
 * are not drawn here either.
 */
export function pinTiles<P extends PinLike, S extends { id: string }>(posts: readonly P[], shots: readonly S[]): Mixed<P, S>[] {
  return mixShotsSplit(posts, shots).mixed;
}

/** Shortest column first, by each tile's height at unit width. */
export function pinColumns<P extends PinLike, S>(tiles: readonly Mixed<P, S>[]): Mixed<P, S>[][] {
  return distribute(tiles, COLUMNS, (t) =>
    t.kind === "shot" ? SHOT_HEIGHT : pinHeight({ aspect_ratio: t.item.aspect_ratio, hasImage: !!imageOf(t.item) }),
  );
}

/** A picture's width / height inside its tile. */
export const tileRatio = (p: PinLike): number => clampRatio(p.aspect_ratio);

/** The filter's Browse group, in the web's order, with its marks. */
export const BROWSE: { id: string; icon: PhosphorIconName }[] = [
  { id: "For You", icon: "Sparkle" },
  { id: "Blowing Up", icon: "TrendUp" },
  { id: "Shots", icon: "Lightning" },
  { id: "People", icon: "Users" },
  { id: "Tags", icon: "Hash" },
];

/** The Topics group's marks; a topic not named here wears a hash. */
export const TOPIC_ICONS: Record<string, PhosphorIconName> = {
  Technology: "Cpu",
  Gaming: "GameController",
  "Art & Design": "PaintBrush",
  Photography: "Camera",
  Music: "MusicNotes",
  Memes: "Smiley",
};

/** The web's author-colour card behind a text-only pin. */
export function textPinColours(hue: number): [string, string] {
  return [`hsl(${hue}, 55%, 26%)`, `hsl(${hue}, 40%, 12%)`];
}
