import type { Folder } from "./folders";

/** What the fan holds: some folders, More when there are too many, and New. */
export type FanItem = { kind: "folder"; folder: Folder } | { kind: "more" } | { kind: "new" };

/** The fan fits this many folders; with more, it shows one fewer and a More. */
const FAN_FOLDERS = 4;
export const FAN_TILE = 50;
/** Centre to centre up the column: a tile and its name, with room between. */
const SPACING = 74;
/** Never tighter than this, or a name runs into the tile above it. */
const MIN_SPACING = 64;
/** The first tile's centre sits this far above the top of the bookmark, so
 *  its name clears the button the finger is on. */
const FIRST = 48;
/** Kept this far from the screen's edges. */
const EDGE = 36;
/** How close the finger must come to a tile to pick it. */
export const FAN_REACH = 40;

export function fanItems(folders: Folder[]): FanItem[] {
  const many = folders.length > FAN_FOLDERS;
  const shown = folders.slice(0, many ? FAN_FOLDERS - 1 : FAN_FOLDERS);
  return [
    ...shown.map((folder) => ({ kind: "folder" as const, folder })),
    ...(many ? [{ kind: "more" as const }] : []),
    { kind: "new" as const },
  ];
}

/**
 * Where each tile sits, in screen space: one straight column standing on the
 * bookmark, the first tile just above the finger and the rest climbing from
 * it. Sliding the thumb straight up runs through every one of them.
 *
 * It was a quarter circle up and to the left of the bookmark. Naitik asked
 * (1 Dec 2026) for it straight: from the finger to above the Save button.
 *
 * Squeezed (down to MIN_SPACING) to fit the room above the bookmark; if even
 * that does not fit — the bookmark held near the top of the screen — the
 * column hangs below it instead, the same way. Kept clear of the screen's
 * side edges, since the bookmark sits at the right edge of both the feed card
 * and the Shots rail.
 */
export function fanSpots(
  anchor: { left: number; top: number; bottom: number; width: number },
  count: number,
  viewport: { width: number; height: number },
): { x: number; y: number }[] {
  const x = Math.min(Math.max(anchor.left + anchor.width / 2, EDGE), viewport.width - EDGE);
  /** Room for `count` tiles, from the first one's centre to the last one's top. */
  const fits = (room: number) => Math.min(SPACING, (room - FAN_TILE / 2) / Math.max(count - 1, 1));
  const upRoom = anchor.top - FIRST - EDGE;
  const downRoom = viewport.height - anchor.bottom - FIRST - EDGE;
  const up = count <= 1 || fits(upRoom) >= MIN_SPACING || upRoom >= downRoom;
  const step = Math.max(MIN_SPACING, count <= 1 ? SPACING : fits(up ? upRoom : downRoom));
  const first = up ? anchor.top - FIRST : anchor.bottom + FIRST;
  return Array.from({ length: count }, (_, i) => ({ x, y: up ? first - i * step : first + i * step }));
}
