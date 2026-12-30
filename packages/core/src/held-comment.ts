/**
 * Where a held comment lifts to, and where its options go.
 *
 * Shared by both clients: the comment lifts exactly where it stands (his
 * note 8, 30 Dec 2026), and "exactly where it stands" is arithmetic on the
 * row's rectangle, not a look. No React and no DOM, so the tests drive it.
 */

export type HeldBox = { left: number; top: number; width: number; height: number };

/** How far the lifted card reaches past the comment it is copying. */
export const HELD_INSET = 6;

/**
 * How long the menu ignores presses after it opens, in milliseconds.
 *
 * On a phone browser the press that opened the menu is still down: lifting
 * the finger lands a click wherever the menu has just drawn itself, and the
 * audit found that releasing a held comment could press Delete. Long enough
 * to outlast a release, short enough that a deliberate tap never waits for
 * it. Native has no such problem: a long press there sends no click.
 */
export const HELD_ARM_MS = 260;
/** The gap between the card and its options. */
const GAP = 10;
/** The widest the options column goes. */
const MENU_W = 248;
/** A row of options is this tall, give or take; used to decide which side. */
const ROW_H = 46;
/** Never closer than this to an edge of the screen. */
const EDGE = 10;

/** Where the lifted card and its options go, for a comment at `anchor`. */
export function heldPlacement(
  anchor: HeldBox,
  actions: number,
  viewport: { width: number; height: number },
) {
  const left = Math.min(
    Math.max(EDGE, anchor.left - HELD_INSET),
    Math.max(EDGE, viewport.width - EDGE - (anchor.width + HELD_INSET * 2)),
  );
  const width = anchor.width + HELD_INSET * 2;
  const card = { left, top: anchor.top - HELD_INSET, width, height: anchor.height + HELD_INSET * 2 };
  const menuTall = actions * ROW_H + 24;
  // Below the comment, which is where the thumb already is; above only when
  // there is no room for the column down there.
  const below = card.top + card.height + GAP + menuTall <= viewport.height - EDGE;
  // The card itself is lifted back onto the screen if the options would
  // otherwise hang off it with nowhere to go.
  const lift = below
    ? 0
    : Math.max(0, menuTall + GAP + EDGE - card.top);
  return {
    below,
    card: { ...card, top: card.top + lift },
    menu: {
      left,
      width: Math.min(MENU_W, Math.max(width, 180)),
      /** From the top of the screen, whichever side it is on. */
      top: below ? card.top + lift + card.height + GAP : card.top + lift - GAP - menuTall,
    },
  };
}

