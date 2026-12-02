/**
 * The Shot's sound disc is also its options button, and on its own it does
 * not say so: Naitik read it as an album cover, which it is, and nothing
 * about it says "the menu is here". So it turns over.
 *
 * On arrival it is the disc, with the song's name rolling out of it
 * (ShotSound). Once the name has gone back in, the disc flips to its other
 * face, three dots on the black sleeve, holds there, and flips back: a slow
 * alternation, so both meanings are seen on every Shot that is watched for
 * more than a few seconds, and neither face is lost.
 *
 * Reduced motion: it turns over once, to the dots, and stays there. A disc
 * that changes face every few seconds is motion; the dots are the half that
 * says what the button does, and the sound is still named in the menu.
 */

/** The disc and its name, before the first turn. Matches ShotSound's reveal (450 + 2800) plus a beat. */
export const FIRST_FLIP_MS = 3600;
/** How long the dots face stays up. */
export const DOTS_MS = 2600;
/** How long the disc face stays up between turns. */
export const DISC_MS = 5200;

export type DiscFace = "disc" | "dots";

/** Which face is up, `ms` after the Shot became the one being watched. */
export function faceAt(ms: number, reducedMotion = false): DiscFace {
  if (ms < FIRST_FLIP_MS) return "disc";
  if (reducedMotion) return "dots";
  const t = (ms - FIRST_FLIP_MS) % (DOTS_MS + DISC_MS);
  return t < DOTS_MS ? "dots" : "disc";
}

/** How long until the face next changes, or null when it never will. */
export function msUntilTurn(ms: number, reducedMotion = false): number | null {
  if (ms < FIRST_FLIP_MS) return FIRST_FLIP_MS - ms;
  if (reducedMotion) return null;
  const t = (ms - FIRST_FLIP_MS) % (DOTS_MS + DISC_MS);
  return t < DOTS_MS ? DOTS_MS - t : DOTS_MS + DISC_MS - t;
}
