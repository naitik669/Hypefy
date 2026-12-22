/**
 * The chat's album folder, as numbers: moved from the web's MediaFolder so
 * the phone draws the same folder.
 */

/** The folder is drawn at this size; the numbers below are at 1x. */
export const SCALE = 1.3;
export const px = (n: number) => Math.round(n * SCALE * 10) / 10;
export const scalePath = (d: string) => d.replace(/-?\d+(\.\d+)?/g, (n) => String(px(Number(n))));

export const W = px(152);
export const H = px(172);
export const GLASS_H = px(64);
/** Tab and body as one silhouette, so the blur follows the folder. */
export const GLASS_PATH = scalePath(
  "M0 12 Q0 0 12 0 H44 Q50 0 54 5 L58 10 Q60 13 65 13 H138 Q152 13 152 27 V50 Q152 64 138 64 H14 Q0 64 0 50 Z",
);
export const RIM_PATH = scalePath(
  "M0.4 12 Q0.4 0.4 12 0.4 H44 Q49.7 0.4 53.6 5.3 L57.6 10.3 Q59.7 13.4 65 13.4 H138 Q151.6 13.4 151.6 27 V50 Q151.6 63.6 138 63.6 H14 Q0.4 63.6 0.4 50 Z",
);

export const CARD_W = px(82);
export const CARD_H = px(128);
/** Back to front: left offset, top offset, lean. */
export const DECK = [
  { left: px(6), top: px(16), rotate: 2 },
  { left: px(24), top: px(10), rotate: 7 },
  { left: px(42), top: px(4), rotate: 12 },
];
