/*
 * The web's ChatAmbient positions (share of width and height, and size),
 * without React Native so a test can compare them with the web's.
 */
/** The web's star field and rain columns, as share-of-width/height positions. */
export const STARS = [
  [8, 12, 2], [22, 38, 1.5], [37, 8, 2], [51, 27, 1.5], [66, 15, 2.5], [79, 44, 1.5], [91, 9, 2],
  [14, 62, 1.5], [30, 80, 2], [47, 55, 1.5], [60, 72, 2], [74, 88, 1.5], [88, 66, 2], [5, 90, 1.5],
] as const;
export const DROPS = [6, 17, 29, 41, 52, 63, 75, 86, 95] as const;
