/** Smallest and largest a pinched reel may get. */
export const PINCH_MIN = 1;
export const PINCH_MAX = 4;

/**
 * Where a pinch has got to, from the gap between the fingers.
 *
 * Floored at 1 rather than allowed below it: shrinking a reel past its
 * resting size pulls it away from the edges of the screen, which reads as
 * something broken rather than as zooming out. (A clip that is not 9:16
 * has bands at rest now that the player contains rather than crops it —
 * those are the clip's own shape, and pinching below 1 would add to them.)
 */
export function clampPinch(
  startScale: number,
  startDist: number,
  dist: number
): number {
  const ratio = dist / Math.max(1, startDist);
  return Math.max(PINCH_MIN, Math.min(PINCH_MAX, startScale * ratio));
}
