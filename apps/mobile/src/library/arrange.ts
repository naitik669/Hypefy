/**
 * Arranging the Playlists shelf: the web's FolderShelf gesture, as numbers.
 * Hold a playlist (HOLD_MS, inside SLOP_PX) and the grid is picked up; the
 * tile under your finger follows it, and when the finger is over another
 * playlist's slot the lifted one takes that place and the rest make way.
 * Let go to drop it; Done puts the grid down. The order is saved on drop,
 * and only if it changed.
 *
 * Hit-testing is against layout slots worked out from the grid's measures,
 * not against the moving tiles (the web's reason: a tile mid-slide cannot
 * make the order flicker). Slot 0 is "Everything", which never moves and
 * is never a target.
 *
 * No React Native here, so the tests drive it.
 */

/** The web's HOLD_MS and SLOP_PX. */
export const HOLD_MS = 450;
export const SLOP_PX = 10;
/** The lifted tile's scale: the web's scale(1.07). */
export const LIFT_SCALE = 1.07;
/** The rock while arranging: rotate ±1.2deg over 0.34s (the web's folder-wiggle). */
export const WIGGLE_DEG = 1.2;
export const WIGGLE_MS = 340;

/** Three to a row, gap-x-3 gap-y-4; size is a tile's width, rowH a whole tile's height with its words. */
export type ShelfGrid = { size: number; rowH: number; gapX: number; gapY: number; cols: number };

/** Where slot i sits in the grid (slot 0 is Everything). */
export function slotXY(i: number, g: ShelfGrid): { x: number; y: number } {
  return { x: (i % g.cols) * (g.size + g.gapX), y: Math.floor(i / g.cols) * (g.rowH + g.gapY) };
}

/**
 * Which playlist's slot a point in the grid is over: its index among the
 * playlists (slot - 1), or -1 over Everything, a gap, or nothing.
 */
export function playlistAt(x: number, y: number, g: ShelfGrid, count: number): number {
  for (let j = 0; j < count; j++) {
    const s = slotXY(j + 1, g);
    if (x >= s.x && x <= s.x + g.size && y >= s.y && y <= s.y + g.rowH) return j;
  }
  return -1;
}

/** The order with `id` moved into place `to` (the web's filter-then-splice). */
export function moveTo(order: readonly string[], id: string, to: number): string[] {
  const next = order.filter((x) => x !== id);
  next.splice(to, 0, id);
  return next;
}

/**
 * One finger move while a tile is lifted: the new order (or the same array
 * when nothing changes, so a caller can skip a re-render), and the lifted
 * tile's offset from its slot now, so it stays under the finger wherever
 * its slot has gone. `start` is where the finger went down in grid
 * coordinates, `slot0` the lifted tile's slot index then.
 */
export function dragStep(
  d: { id: string; order: readonly string[]; start: { x: number; y: number }; slot0: number },
  finger: { x: number; y: number },
  g: ShelfGrid,
): { order: readonly string[]; dx: number; dy: number } {
  const over = playlistAt(finger.x, finger.y, g, d.order.length);
  const at = d.order.indexOf(d.id);
  const order = over >= 0 && over !== at ? moveTo(d.order, d.id, over) : d.order;
  const was = slotXY(d.slot0, g);
  const now = slotXY(order.indexOf(d.id) + 1, g);
  return { order, dx: finger.x - d.start.x - (now.x - was.x), dy: finger.y - d.start.y - (now.y - was.y) };
}

/** Whether a dropped order is worth saving. */
export function orderChanged(from: readonly string[], to: readonly string[]): boolean {
  return from.join() !== to.join();
}

/** A finger that moved past the slop before the hold fired was a scroll, not a hold. */
export function brokeHold(down: { x: number; y: number }, now: { x: number; y: number }): boolean {
  return Math.abs(now.x - down.x) > SLOP_PX || Math.abs(now.y - down.y) > SLOP_PX;
}
