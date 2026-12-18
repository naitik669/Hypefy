/**
 * The Shot disc's measures, as the web's SoundBox works them out from its
 * size: the sleeve's corner, how much sleeve shows around the disc, and the
 * clear hub in the middle. Pure, so the test runs it against the web's
 * own formulas.
 */
export function discGeometry(size: number): { radius: number; inset: number; hub: number; disc: number } {
  const radius = Math.round(size * 0.3);
  const inset = Math.max(2, Math.round(size * 0.07));
  const disc = size - inset * 2;
  const hub = Math.round(disc * 0.38);
  return { radius, inset, hub, disc };
}

/** One turn of the disc, the web's animate-[spin_3600ms_linear_infinite]. */
export const SPIN_MS = 3600;

/**
 * The rainbow a disc throws, as wedges: [from, to] in turns from the top,
 * clockwise, and a colour. The web paints a conic-gradient from 20deg with
 * two bands (8-26% and 50-74%); SVG has no conic gradient, so each band is
 * drawn as its two coloured peaks.
 */
export const SHEEN_WEDGES: readonly { from: number; to: number; color: string }[] = [
  { from: 20 / 360 + 0.08, to: 20 / 360 + 0.16, color: "rgba(150,255,230,0.30)" },
  { from: 20 / 360 + 0.16, to: 20 / 360 + 0.26, color: "rgba(255,160,240,0.30)" },
  { from: 20 / 360 + 0.5, to: 20 / 360 + 0.635, color: "rgba(150,210,255,0.27)" },
  { from: 20 / 360 + 0.635, to: 20 / 360 + 0.74, color: "rgba(255,240,160,0.27)" },
];

/** A wedge of a circle centred at (c, c) with radius r, as an SVG path. */
export function wedgePath(c: number, r: number, from: number, to: number): string {
  const at = (t: number) => {
    const a = t * Math.PI * 2;
    return `${+(c + r * Math.sin(a)).toFixed(2)} ${+(c - r * Math.cos(a)).toFixed(2)}`;
  };
  const large = to - from > 0.5 ? 1 : 0;
  return `M${c} ${c} L${at(from)} A${r} ${r} 0 ${large} 1 ${at(to)} Z`;
}
