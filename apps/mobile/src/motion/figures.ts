/**
 * The web's movements, as numbers. Each is a keyframe or a class in
 * src/app/globals.css, or a constant in the component named beside it, and
 * tests/mobile-motion.test.ts reads both sides so they cannot drift.
 *
 * Without React or React Native, so the tests drive it.
 */

export type Curve = readonly [number, number, number, number];

/** The web's settling curve, on nearly everything that arrives. */
export const OUT: Curve = [0.16, 1, 0.3, 1];
/** CSS's own ease-out and ease-in. */
export const EASE_OUT: Curve = [0, 0, 0.58, 1];
export const EASE_IN: Curve = [0.42, 0, 1, 1];

export type Entrance = { from: { x?: number; y?: number; scale?: number }; ms: number; curve: Curve };

/** What each thing arrives from; all of them also come up from clear. */
export const ENTRANCES = {
  /** .animate-msg-in: a chat bubble. */
  message: { from: { y: 7, scale: 0.96 }, ms: 280, curve: OUT },
  /** .animate-menu-pop: a menu opening from its button. */
  menu: { from: { y: -4, scale: 0.94 }, ms: 180, curve: OUT },
  /** .animate-held-lift: the held comment, swelling where it stands. */
  held: { from: { scale: 0.97 }, ms: 200, curve: [0.2, 0.9, 0.3, 1] },
  /** .animate-held-tile: the actions just behind it. */
  tile: { from: { y: 8 }, ms: 180, curve: EASE_OUT },
  /** .animate-receipt-in: "Sent" becoming "Seen". */
  receipt: { from: { y: -4, scale: 0.9 }, ms: 220, curve: OUT },
  /** .animate-toast-drop, from below: the phone's notices sit at the foot (settings/controls NoticeStrip). */
  notice: { from: { y: 16, scale: 0.97 }, ms: 320, curve: OUT },
  /** .animate-page-enter: a page after a tab change (app/(app)/template.tsx). */
  page: { from: { y: 8 }, ms: 340, curve: OUT },
  /** switch-rise: a hold menu's stack (NavHoldMenu). */
  rise: { from: { y: 14, scale: 0.7 }, ms: 260, curve: OUT },
  /** arc-fan: Create's options, from the button itself (where that is comes from the caller). */
  fan: { from: { scale: 0.4 }, ms: 340, curve: [0.2, 1.12, 0.4, 1] },
  /** .animate-switch-veil: the dimmed page behind a hold menu. */
  veil: { from: {}, ms: 180, curve: EASE_OUT },
  /** rehype-count-up and rehype-count-down. */
  countUp: { from: { y: 7 }, ms: 350, curve: [0.4, 0, 0.2, 1] },
  countDown: { from: { y: -7 }, ms: 350, curve: [0.4, 0, 0.2, 1] },
} as const satisfies Record<string, Entrance>;

/** .animate-react-pop: a reaction landing. Each step is [time 0-1, scale]. */
export const REACT_POP = { ms: 380, curve: [0.34, 1.56, 0.64, 1] as Curve, steps: [[0, 0.4], [0.55, 1.2], [0.75, 0.9], [1, 1]] as const };
/** .animate-notif-bulge: the star in the top bar when something new comes in. */
export const BULGE = { ms: 700, curve: [0.34, 1.56, 0.64, 1] as Curve, steps: [[0, 1], [0.28, 1.32], [0.52, 0.94], [0.76, 1.14], [1, 1]] as const };
/** .animate-hype-burst: the bookmark as it fills. */
export const BURST = { ms: 350, curve: EASE_OUT, steps: [[0, 1], [0.4, 1.35], [1, 1]] as const };

/** A post's poll (components/feed/PollBlock): each bar growing a beat after the last, its number counting, and .poll-tag. */
export const POLL = {
  growMs: 900,
  lagMs: 70,
  curve: [0.22, 1, 0.36, 1] as Curve,
  countMs: 650,
  tag: { from: 0.7, ms: 350, lagMs: 750, curve: [0.3, 1.6, 0.5, 1] as Curve },
} as const;

/** .rehype-on and .rehype-off: the two arrows swapping places, and a short turn back. */
export const REHYPE = {
  on: { ms: 650, lagMs: 40, curve: [0.34, 1.28, 0.5, 1] as Curve, turn: 180, swell: 1.08, swellCurve: [0.4, 0, 0.2, 1] as Curve },
  off: { ms: 450, curve: [0.45, 0, 0.25, 1] as Curve, turn: -28, shrink: 0.93, dim: 0.65 },
  /** Where in the movement the swell and the turn back are furthest. */
  peak: 0.45,
} as const;

/** The bottom bar's lift and pill (BottomNav: duration-300), and a switch's knob (transition-all). */
export const NAV_MS = 300;
export const SWITCH_MS = 150;
/** Tailwind's own transition curve. */
export const TAILWIND: Curve = [0.4, 0, 0.2, 1];

/** The hold menus' stagger, tile to tile (NavHoldMenu). */
const FAN_LAG_MS = 40;
export const RISE_LAG_MS = 38;

/** How long tile `i` of `count` waits: the middle goes first, as on the web. */
export function fanDelay(i: number, count: number): number {
  return Math.abs(i - (count - 1) / 2) * FAN_LAG_MS;
}

/* --- Sheets (src/components/ui/BottomSheet.tsx) ----------------------------- */

export const SHEET = { settleMs: 260, leaveMs: 200 } as const;
/** A throw beats the distance: px per ms, and the least it must cover. */
const FLING = 0.55;
const FLING_PX = 40;

/** How far down a sheet is taken before letting go closes it (web dismissAt). */
export function dismissAt(sheetHeight: number, screen: number): number {
  return Math.min(Math.max(sheetHeight * 0.5, 72), screen * 0.25);
}

/**
 * Where a drag has the sheet. Never above its place: the web's sheet can be
 * pulled taller, these cannot, and raising one would open a gap under it.
 */
export function dragTo(dy: number): number {
  return Math.max(0, dy);
}

/** Whether letting go here closes it. `ms` is how long the finger was down. */
export function closes(dy: number, ms: number, sheetHeight: number, screen: number): boolean {
  const flung = dy / Math.max(1, ms) > FLING && dy > FLING_PX;
  return flung || dy > dismissAt(sheetHeight, screen);
}
