/**
 * Which item a snapping scroller rests on: the row under a wheel's band,
 * the style under a carousel's box. Pure, so a test can call it.
 */

/** The item at a scroll offset, for items `step` apart, kept inside the list. */
export function snapIndex(offset: number, step: number, count: number): number {
  if (count <= 0) return 0;
  return Math.max(0, Math.min(count - 1, Math.round(offset / step)));
}
