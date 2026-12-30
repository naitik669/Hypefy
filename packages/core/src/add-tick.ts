/**
 * The Add / Added button, as a plus and a tick (his note 12: "the buttons
 * like add and added they should be like icon + and a tick").
 *
 * A word in a pill said the same thing twice — the state was already in the
 * colour — and the pill had to be wide enough for the longer word, so the
 * row jumped when it changed. A square does not.
 *
 * Shared because the phone has no Hype buddies screen yet (it is on the
 * audit's list), and when it gets one these are the numbers it uses.
 */

/** The square, and its corner. */
export const ADD_SIZE = 44;
export const ADD_RADIUS = 14;
/** Waiting to be added: a plain dark tile with a plus. */
export const ADD_FACE = "#262626";
/** Added: a white tile with a black tick, which needs no word beside it. */
export const ADDED_FACE = "#ffffff";
export const ADDED_MARK = "#000000";

/** What a screen reader hears, which is where the words went. */
export function addLabel(name: string, added: boolean): string {
  return added ? `${name} added` : `Add ${name}`;
}
