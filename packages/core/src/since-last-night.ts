/**
 * "Since last night": the Shows at the top of Home, and what they do as you
 * read past them (his note 6).
 *
 * "Opening 2 is great but as soon as we scroll up it get collapsed and
 * scroll down then it emrges again and expand again with some animations
 * and interactive feel but it shouldnt be there all the time."
 *
 * So the row is not a thing you scroll past once and lose, and it is also
 * not a thing that sits there forever. Four states:
 *
 *   open    at the top of the feed: the Shows as they have always been.
 *   folded  a slim line with a few small covers, a count, See and a close.
 *   away    reading on down, it leaves the screen entirely.
 *   gone    nothing new, or you closed it: it does not come back.
 *
 * The maths lives here, with no scroll listener and no React, because this
 * is the part that has to behave the same on a phone and in a browser and
 * the part that is worth driving from a test.
 */

export type NightPhase = "open" | "folded" | "away" | "gone";

/** Past this many pixels the row folds into the line. */
export const NIGHT_FOLD = 24;
/** Reading this far down puts the line away; coming back up returns it. */
export const NIGHT_HIDE = 160;
/** The folded line's height, which is also how far the feed has to move. */
export const NIGHT_LINE = 60;
/** The small covers on the folded line. */
export const NIGHT_COVER = { width: 34, height: 44 };
/** How many of them the line shows, however many are new. */
export const NIGHT_COVERS = 3;

/** What the scroller knows: where it is, and which way it last went. */
export type NightScroll = { y: number; down: boolean };

/**
 * Where the row stands now.
 *
 * `closed` and `newCount` come from outside: closing it is a decision that
 * outlives any scrolling, and a row with nothing new in it was never going
 * to be worth the space.
 */
export function nightPhase(scroll: NightScroll, { closed, newCount }: { closed: boolean; newCount: number }): NightPhase {
  if (closed || newCount <= 0) return "gone";
  if (scroll.y <= NIGHT_FOLD) return "open";
  // Reading on down takes it away; the first scroll back up brings the line
  // back, which is the half of his note that a plain "hide on scroll" misses.
  if (scroll.y > NIGHT_HIDE && scroll.down) return "away";
  return "folded";
}

/** What the folded line says. */
export function nightLabel(newCount: number): string {
  return `${newCount} new since last night`;
}

/**
 * How far to move the feed so that it keeps still.
 *
 * Taking the line out from above what you are reading would otherwise pull
 * the whole feed up under your eyes by the line's height, and putting it
 * back would shove it down again. Positive means scroll down by that much.
 * The web also sets overflow-anchor: none, because the browser's own
 * anchoring fights this.
 *
 * Only the folded line is measured here. Going from open to folded happens
 * at the very top of the feed, where there is nothing above to keep still.
 */
export function nightScrollFix(from: NightPhase, to: NightPhase): number {
  if (from === "folded" && (to === "away" || to === "gone")) return -NIGHT_LINE;
  if ((from === "away" || from === "gone") && to === "folded") return NIGHT_LINE;
  return 0;
}
