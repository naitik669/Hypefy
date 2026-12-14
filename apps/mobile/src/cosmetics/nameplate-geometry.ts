/**
 * The numbers behind a nameplate, kept out of the component so a Node test
 * can drive them. Each is the web's (src/components/ui/Nameplate.tsx), and
 * tests/mobile-nameplates.test.ts reads that file to hold them equal.
 *
 * The web says these in CSS gradients and masks sized with calc(); React
 * Native has neither, so here they become SVG gradient stops in the row's
 * own measured pixels. Same stops, worked out by hand instead of by the
 * browser.
 */

/** Pixels of clear space a plate leaves at the right of a list row. */
export const PLATE_FADE_PX = 14;

/** How long the right-hand fade is, in pixels, before that clear space. */
export const RAMP_PX = 215;

/** The fade's shape, as [how far along, how opaque]. */
export const FADE_STOPS: readonly (readonly [number, number])[] = [
  [0, 1], [0.08, 0.95], [0.16, 0.87], [0.24, 0.76], [0.32, 0.64],
  [0.4, 0.52], [0.48, 0.41], [0.56, 0.31], [0.64, 0.22], [0.72, 0.15],
  [0.79, 0.1], [0.86, 0.06], [0.92, 0.03], [0.96, 0.012], [1, 0],
];

/** How much a list of plates is held back from each one's own strength. */
export const DAMP = 0.68;

/** The motif's own falloff across its box, as [offset, opacity]. */
export const MOTIF_STOPS: readonly (readonly [number, number])[] = [
  [0.06, 0], [0.28, 0.6], [0.46, 1], [0.64, 1], [0.84, 0.5], [1, 0],
];

export type Stop = { offset: number; opacity: number };

/** The wash, transparent at the left to its damped strength from 70%. */
export function washStops(strength: number): Stop[] {
  const full = strength * DAMP;
  return [
    { offset: 0, opacity: 0 },
    { offset: 0.45, opacity: full * 0.35 },
    { offset: 0.7, opacity: full },
    { offset: 1, opacity: full },
  ];
}

/**
 * The right-hand taper over a row `width` wide: opaque, then the eased
 * stops ending `fadeRight` px from the edge, then clear.
 */
export function taperStops(width: number, fadeRight: number): Stop[] {
  if (!fadeRight || width <= 0) return [{ offset: 0, opacity: 1 }, { offset: 1, opacity: 1 }];
  const at = (px: number) => Math.min(1, Math.max(0, px / width));
  const stops: Stop[] = [{ offset: 0, opacity: 1 }];
  for (const [along, alpha] of FADE_STOPS) {
    stops.push({ offset: at(width - (fadeRight + RAMP_PX * (1 - along))), opacity: alpha });
  }
  stops.push({ offset: 1, opacity: 0 });
  return stops;
}

/**
 * Where the 200x60 motif sits in a box `width` x `height`: the web's
 * preserveAspectRatio "xMaxYMid meet" — scaled to fit, right-aligned,
 * centred vertically.
 */
export function motifPlacement(width: number, height: number): { scale: number; x: number; y: number } {
  const scale = Math.min(width / 200, height / 60);
  return { scale, x: width - 200 * scale, y: (height - 60 * scale) / 2 };
}
