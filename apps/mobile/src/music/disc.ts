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
 * How the turn carries on from where a pause left it (0 to 1 of a turn):
 * finish this turn at the same speed, then whole turns from the top. Looping
 * from the paused place instead would jump back to it on every turn.
 */
export function restOfTurn(from: number): { from: number; ms: number } {
  const at = ((from % 1) + 1) % 1;
  return { from: at, ms: Math.round((1 - at) * SPIN_MS) };
}

export type Slice = { left: number; top: number; width: number; height: number };

/**
 * The parts of a notched disc that show, as plain rectangles: everything
 * above the notch, and the strip of sleeve either side of it (core
 * sound-disc's notchPath: 12 to 32 across, from 34 down, on its 44 square).
 * React Native clips a view to a rectangle but not to a path, and the
 * artwork has to be a view to turn on the native driver.
 */
export function notchSlices(size: number): Slice[] {
  const k = size / 44;
  const top = 34 * k;
  const left = 12 * k;
  const right = 32 * k;
  return [
    { left: 0, top: 0, width: size, height: top },
    { left: 0, top, width: left, height: size - top },
    { left: right, top, width: size - right, height: size - top },
  ];
}
