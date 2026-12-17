/**
 * The web's pull-to-refresh, as numbers (src/components/ui/PullToRefresh.tsx),
 * so the phone's pull feels the same: how far a finger must pull, how the
 * pull resists past a point, and where the mark rests while it works.
 *
 * Without React, so the tests drive it.
 */

/** Pulled this far (after resistance), letting go refreshes. */
export const THRESHOLD = 70;
/** The furthest the page comes down, however far the finger goes. */
export const MAX_PULL = 110;
/** Where the mark rests while the refresh runs. */
export const REST = 48;
/** The web's rubber band: every pixel of finger moves the page this much. */
export const RESIST = 0.55;
/** How long the mark stays after the refresh finishes (web: 250ms). */
export const SETTLE_MS = 250;
/** How long the page takes to spring back (web: the 200ms height transition). */
export const SPRING_MS = 200;
/** One turn of the mark (web: animate-spin-slow, 8s linear). */
export const TURN_MS = 8000;
/** The page counts as at the top within this many pixels (web: scrollY > 2). */
export const TOP_SLOP = 2;

/** How far the page comes down for a finger this far down. */
export function pullFor(dy: number): number {
  if (dy <= 0) return 0;
  return Math.min(dy * RESIST, MAX_PULL);
}

/** Whether letting go here refreshes. */
export function armed(pull: number): boolean {
  return pull >= THRESHOLD;
}

/**
 * Whether a move should become a pull: the list is at its top, and the
 * finger is going clearly down rather than sideways (the web's lockAxis
 * keeps a sideways swipe between tabs from ever pulling).
 */
export function startsPull(scrollY: number, dx: number, dy: number): boolean {
  return scrollY <= TOP_SLOP && dy > 4 && Math.abs(dy) > Math.abs(dx);
}
