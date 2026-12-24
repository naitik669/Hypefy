/**
 * The deck's numbers and poses, from the web's DiaryStack, kept apart from
 * the drawing so the tests can read them.
 */
export const DECK = {
  /** How many cards are drawn: the top one and the two fanned out behind it. */
  visible: 3,
  /** How far a drag has to go to send the card away rather than back. */
  throwPx: 80,
  /** How far a drag goes for the card behind to have fully come forward. */
  fullPx: 170,
  /** How long the thrown card flies before it is tucked in at the back. */
  throwMs: 300,
  /** The margin either side of the deck. */
  inset: 40,
} as const;

export type Pose = { x: number; y: number; scale: number; rot: number };

/**
 * Where a card sits at each depth. The cards behind fan out like a hand of
 * cards, the first leaning left, the second right, each by its own tilt.
 */
export function pose(depth: number, lean: number): Pose {
  if (depth <= 0) return { x: 0, y: 0, scale: 1, rot: lean * 0.3 };
  if (depth === 1) return { x: -6, y: 12, scale: 0.97, rot: -(3 + Math.abs(lean) * 0.5) };
  return { x: 8, y: 22, scale: 0.94, rot: 3 + Math.abs(lean) * 0.5 };
}

/**
 * The card height (the web's --card-h): a tenth taller than the card is
 * wide, never under 260, never more than the room the screen leaves.
 */
export function cardHeight(screenWidth: number, room: number): number {
  return Math.round(Math.max(260, Math.min((screenWidth - 104) * 1.1, room)));
}
