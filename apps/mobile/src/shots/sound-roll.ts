/** The web's ShotSound timings: when a Shot's sound introduces itself, and for how long. */
export const LEAD_MS = 450;
export const HOLD_MS = 2800;
/** Its transitions: the ground, then the words a beat behind it. */
export const ROLL = { ground: 320, wordsDelay: 70, fade: 160, slide: 300 } as const;

/** Out once, then back. Returns the stop for a Shot swiped away in between. */
export function rollCue(roll: (open: boolean) => void): () => void {
  const out = setTimeout(() => roll(true), LEAD_MS);
  const back = setTimeout(() => roll(false), LEAD_MS + HOLD_MS);
  return () => {
    clearTimeout(out);
    clearTimeout(back);
  };
}
