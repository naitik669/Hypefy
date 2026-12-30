/**
 * Their card landing on the arrival ("soft rings", picked 30 Dec 2026): three
 * rings spread from behind it, then hype stars fly out and fade. The phone
 * reads these numbers; the website's arrival.css says the same (tests/arrival.test.ts).
 */

type Stops = readonly (readonly [at: number, value: number])[];
type Curve = readonly [number, number, number, number];

/** When the card touches the wall: 80% of the way through its 850ms turn, which starts at 2640. */
export const LAND_AT = 3320;

/** The rings start as the card's own shape, unseen, and are soft by the time they are clear of it. */
export const RING = {
  count: 3,
  lagMs: 160,
  ms: 950,
  curve: [0.15, 0.6, 0.4, 1] as Curve,
  opacity: [[0, 0], [0.18, 0.36], [1, 0]] as Stops,
  scale: [[0, 1], [1, 3]] as Stops,
};

/** Each star flies to its place, then sinks a little as it goes. */
export const STAR = {
  waitMs: 220,
  ms: 1350,
  curve: [0.16, 0.8, 0.3, 1] as Curve,
  opacity: [[0, 0], [0.14, 1], [0.55, 1], [1, 0]] as Stops,
  scale: [[0, 0.2], [0.55, 1], [1, 0.7]] as Stops,
  sink: 26,
};

/** Where each star ends up from the middle of the card, how big it is, how far it turns and how late it leaves. */
export const STARS: readonly { x: number; y: number; size: number; turn: number; lagMs: number }[] = [
  { x: -128, y: -120, size: 38, turn: -24, lagMs: 0 },
  { x: -58, y: -172, size: 28, turn: 14, lagMs: 50 },
  { x: 20, y: -186, size: 42, turn: -10, lagMs: 20 },
  { x: 96, y: -158, size: 25, turn: 26, lagMs: 80 },
  { x: 140, y: -92, size: 38, turn: 18, lagMs: 30 },
  { x: 156, y: -10, size: 22, turn: -20, lagMs: 100 },
  { x: 134, y: 74, size: 32, turn: 22, lagMs: 60 },
  { x: -148, y: -34, size: 25, turn: -18, lagMs: 90 },
  { x: -140, y: 56, size: 35, turn: -28, lagMs: 40 },
  { x: -92, y: 140, size: 22, turn: 16, lagMs: 120 },
  { x: 84, y: 142, size: 25, turn: -14, lagMs: 110 },
];
