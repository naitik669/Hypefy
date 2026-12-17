/**
 * A CSS colour, split the way SVG wants it.
 *
 * CSS puts the colour and its alpha in one function — `rgba(163,230,53,0.40)`
 * — and SVG takes them as two attributes, `stopColor` and `stopOpacity`. An
 * rgba() string handed to a stop renders as nothing at all, silently.
 *
 * In its own module rather than beside the screen that uses it, for the
 * reason that keeps recurring: a file importing react-native cannot be
 * loaded in a Node test, so maths left there could only be checked by
 * reading the source. This can be called.
 */

/**
 * `hsl(200 75% 52%)` (or with commas) to hex: the Hype card's edge is
 * written in hsl on the web, and an SVG stop is safest given hex.
 */
export function hslToHex(css: string): string | null {
  const m = css.match(/^hsla?\(\s*(-?[\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%/);
  if (!m) return null;
  const h = ((Number(m[1]) % 360) + 360) % 360;
  const s = Math.min(100, Number(m[2])) / 100;
  const l = Math.min(100, Number(m[3])) / 100;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255).toString(16).padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

/** `rgba(163,230,53,0.40)` or `hsl(84 81% 55%)` to `#a3e635`. Hex passes through untouched. */
export function toHex(css: string): string {
  const hsl = hslToHex(css);
  if (hsl) return hsl;
  const m = css.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  if (!m) return css;
  const hex = (v: string) => Number(v).toString(16).padStart(2, "0");
  return `#${hex(m[1])}${hex(m[2])}${hex(m[3])}`;
}

/** The alpha of an `rgba()`, or 1 for anything else. */
export function alphaOf(css: string): number {
  const m = css.match(/rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*([\d.]+)\s*\)/);
  return m ? Number(m[1]) : 1;
}
