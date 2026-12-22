/**
 * The rules of the profile card's turn, from the web's CardFlip, kept free
 * of React Native so the tests can drive them.
 */

/** How long the turn takes, and the lift that runs alongside it. */
export const FLIP_MS = 680;
/** CardFlip's cubic-bezier(0.58, 0.02, 0.22, 1): slow at both ends, quick through the middle. */
export const EASE: [number, number, number, number] = [0.58, 0.02, 0.22, 1];
/** How far across the card a drag has to get before releasing completes the turn. */
export const COMMIT = 0.3;
/** Or how fast it has to be going, in card-widths a second, however short. */
export const FLICK = 0.9;
/** Below this the gesture is a scroll, and the card lets go of it. */
export const AXIS_LOCK_PX = 10;
/** card-lift's middle: the card dips to this scale halfway through a turn. */
export const LIFT_SCALE = 0.93;

/**
 * How far through a turn a finger has taken the card, -1 to 1.
 *
 * Dragging left is positive, as on the web: a turn to the left counts up.
 */
export function dragTurn(dx: number, width: number): number {
  const raw = -dx / Math.max(1, width);
  return Math.max(-1, Math.min(1, raw));
}

/**
 * What letting go does: complete the turn one way or the other, or drop
 * the card back (0). Far enough, or fast enough, completes it.
 */
export function releaseTurn(drag: number, ms: number): -1 | 0 | 1 {
  const travelled = Math.abs(drag);
  if (travelled === 0) return 0;
  const speed = (travelled / Math.max(1, ms)) * 1000;
  if (travelled < COMMIT && speed < FLICK) return 0;
  return drag < 0 ? -1 : 1;
}

/** Which face a count of half-turns leaves showing. Negative counts land on the same parity. */
export function facing(half: number): "front" | "back" {
  return ((half % 2) + 2) % 2 === 1 ? "back" : "front";
}
