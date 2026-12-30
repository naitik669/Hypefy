/**
 * The wash on the comment you just left (his note 4, 30 Dec 2026).
 *
 * It arrives lime and the colour drains away, so you can see which one is
 * yours without the thread keeping a permanently coloured row in it. Here
 * rather than in each client because the two must drain at the same speed:
 * one of them lingering would read as a comment that had not posted.
 */

/** How long the wash takes to go. */
export const MELT_MS = 3200;
/** What it starts as. It ends fully transparent, never at a flat grey. */
export const MELT_TINT = "rgba(163, 230, 53, 0.17)";
export const MELT_GONE = "rgba(163, 230, 53, 0)";
