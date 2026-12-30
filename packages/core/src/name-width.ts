/**
 * How wide a name is drawn in Plus Jakarta Sans ExtraBold, in ems, so a
 * big one can be sized to fit. Counting letters is not enough: "@emmawww" is
 * nearly twice as wide as "@lilijill" and used to run off the arrival screen.
 * The figures are the font file's own (tests/name-width.test.ts checks them).
 */
const WIDTHS: Record<string, number> = {
  a: 0.58, b: 0.67, c: 0.61, d: 0.67, e: 0.61, f: 0.41, g: 0.65, h: 0.6, i: 0.26, j: 0.26, k: 0.59, l: 0.26, m: 0.93,
  n: 0.6, o: 0.65, p: 0.67, q: 0.67, r: 0.39, s: 0.52, t: 0.42, u: 0.6, v: 0.58, w: 0.91, x: 0.58, y: 0.6, z: 0.49,
  "0": 0.7, "1": 0.41, "2": 0.6, "3": 0.61, "4": 0.66, "5": 0.61, "6": 0.6, "7": 0.56, "8": 0.63, "9": 0.6,
  _: 0.68, ".": 0.41, "@": 0.93,
  A: 0.73, B: 0.69, C: 0.77, D: 0.74, E: 0.59, F: 0.59, G: 0.8, H: 0.73, I: 0.29, J: 0.4, K: 0.69, L: 0.55, M: 0.91,
  N: 0.74, O: 0.88, P: 0.65, Q: 0.88, R: 0.67, S: 0.65, T: 0.55, U: 0.72, V: 0.71, W: 1.03, X: 0.68, Y: 0.67, Z: 0.57,
  " ": 0.18, "'": 0.33, "-": 0.63,
};

/** `tracking` is the letter spacing it is drawn with, in ems. */
export function nameWidth(name: string, tracking = -0.04): number {
  let ems = 0;
  for (const letter of name) ems += (WIDTHS[letter] ?? 0.93) + tracking;
  return ems;
}

/** The largest size, up to `max`, at which all of it fits in `room`. */
export function fitName(name: string, room: number, max: number, tracking = -0.04): number {
  return Math.min(max, Math.floor(room / nameWidth(name, tracking)));
}
