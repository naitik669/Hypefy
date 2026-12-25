/**
 * The row of faces a hold on Share raises: its sizes, where it stands and
 * how a face swells under the thumb. The web's NavHoldMenu and the phone.
 */

/** Row tiles: the face, the gap between faces, the card's inner padding. */
export const ROW_TILE = 52;
export const ROW_GAP = 4;
export const ROW_PAD = 8;
/** How far past the card's top and bottom edge the thumb still counts as on it. */
export const ROW_SLACK_ABOVE = 20;
export const ROW_SLACK_BELOW = 2;
/** How long a confirmed pick stays on screen with its check. */
export const CONFIRM_MS = 420;
/**
 * How much a row tile swells for a thumb this far from its centre: 1 on top
 * of it, falling to 0 a tile and a half away. Drives the Dock-style lens.
 */
/**
 * How wide a row card is, and where its left edge goes.
 *
 * The card hangs off the trigger: from its left edge running right, or from
 * its right edge running left when the trigger is itself against the right of
 * the screen — the Shots rail, where a row running right would start off the
 * screen. Either way it is kept on screen, which is the one rule that beats
 * the other two. Exported for tests.
 */
export function rowBox(
  trigger: { left: number; right: number },
  count: number,
  viewport: number,
  align: "start" | "end" = "start",
): { left: number; width: number; tile: number } {
  const tile = Math.min(
    ROW_TILE,
    Math.floor((viewport - 16 - ROW_PAD * 2 - (count - 1) * ROW_GAP) / count),
  );
  const width = count * tile + (count - 1) * ROW_GAP + ROW_PAD * 2;
  const from = align === "end" ? trigger.right - width : trigger.left;
  return { left: Math.max(8, Math.min(from, viewport - width - 8)), width, tile };
}

export function rowLens(distance: number): number {
  const reach = ROW_TILE * 1.6;
  return Math.max(0, 1 - Math.abs(distance) / reach);
}
