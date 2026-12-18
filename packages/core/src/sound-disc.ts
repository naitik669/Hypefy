/**
 * The Shot disc's notched sleeve, as numbers: moved from the web's SoundBox
 * (18 Dec 2026) so the phone draws the same outline.
 */

/**
 * The Shot disc's sleeve, with a notch bitten out of its bottom edge: the
 * folder-tab look that says this disc is also the Shot's options button.
 * Naitik's pick of the designs (H5, 2 Dec 2026): a black squircle sleeve,
 * the disc at full size inside it, and the notch cutting into the disc's
 * foot, with three dots sitting in it. It replaced a tab hung under the
 * sleeve (D2), which he judged "looks so bad".
 *
 * Drawn on a 44-unit square and scaled, so `size` still means what it says.
 * `edge` pulls the outline in by half a unit, for the stroke drawn over it.
 */
export function notchPath(size: number, edge = 0): string {
  const k = size / 44;
  const e = edge;
  const n = (v: number) => +(v * k).toFixed(2);
  return [
    `M${n(11)} ${n(e)} H${n(33)} Q${n(44 - e)} ${n(e)} ${n(44 - e)} ${n(11)}`,
    `V${n(33)} Q${n(44 - e)} ${n(44 - e)} ${n(33)} ${n(44 - e)}`,
    `Q${n(32 + e)} ${n(44 - e)} ${n(32 + e)} ${n(43)} V${n(38)} Q${n(32 + e)} ${n(34 - e)} ${n(28)} ${n(34 - e)}`,
    `H${n(16)} Q${n(12 - e)} ${n(34 - e)} ${n(12 - e)} ${n(38)} V${n(43)} Q${n(12 - e)} ${n(44 - e)} ${n(11)} ${n(44 - e)}`,
    `Q${n(e)} ${n(44 - e)} ${n(e)} ${n(33)} V${n(11)} Q${n(e)} ${n(e)} ${n(11)} ${n(e)} Z`,
  ].join(" ");
}

/** Where the three dots sit in the notch, on the 44-unit square. */
export const NOTCH_DOTS = [17.5, 22, 26.5] as const;
