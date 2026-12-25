import type { DeckPerson } from "./rehype";

/**
 * How the rehype deck's faces sit, lean, gather and leave: the arithmetic
 * behind the web's RehypeDeck, shared with the phone's.
 */

/** Space between faces, as a share of the face size. */
export const GAP = 1 / 3;
/**
 * How far each seat is lifted, as a share of the face size — the wave.
 *
 * Halved. At 0.7 the middle face sat most of its own height above its
 * neighbours, which over a video read as three faces falling down a
 * staircase rather than one loose row.
 */
export const RAISE = [0, 0.5, 0.2];
/** Each seat's tilt, degrees. Eased off with the wave, for the same reason. */
export const TILT = [-5, 4, -2];
/** Drag this far from the seat and the row gathers into a bubble. */
export const GATHER_PX = 64;
/** How far the others lean after a drag before that — just enough to feel tied together. */
const TRAIL = 0.14;
/** Where the gathered faces sit around the one you hold: a shallow fan, up and
 *  to the left, so each stays visible instead of hiding under the one in front
 *  (and clear of the finger, which covers the held face). Degrees. */
const FAN_FROM = 205;
const FAN_STEP = 50;
/** How far out they sit, as a share of the face size. */
export const FAN = 0.62;
/** Movement beyond this makes it a drag rather than a tap. */
export const TAP_PX = 6;
/**
 * How far a face may drift from its seat, in face widths, before it starts
 * to go — and how far before it is gone.
 *
 * Leaving the photograph was the only way to lose one, and on a tall
 * picture that is most of a screen of dragging for something the gesture
 * says you are already done with. Carrying a face well clear of where it
 * sits is the same intention, expressed with less of the arm.
 */
const DRIFT_FADE = 2;
const DRIFT_GONE = 3.6;

export type Vec = { x: number; y: number };
export type Motion = "rise" | "pop" | "idle" | "leave";
export type Face = { person: DeckPerson; seat: number; motion: Motion };

/**
 * The faces to draw for a new seating. Faces already there keep their motion
 * and never replay; new ones rise (the row's first appearance) or pop (joining
 * a row already on show); ones no longer seated stay in their seat to pop out.
 *
 * `force` overrides what a new face does: "pop" for faces coming back after
 * being dropped off the photo, "idle" for reduced motion, which also drops the
 * exits. Exported for tests.
 */
export function reconcileFaces(faces: Face[], seated: DeckPerson[], force?: "idle" | "pop"): Face[] {
  const first = !faces.some((f) => f.motion !== "leave");
  const byId = new Map(faces.map((f) => [f.person.userId, f]));
  const next: Face[] = seated.map((person, seat) => {
    const had = byId.get(person.userId);
    if (had && had.motion !== "leave") return { person, seat, motion: had.motion };
    // New, or coming back while it was still on its way out.
    return { person, seat, motion: force ?? (first ? "rise" : "pop") };
  });
  if (force === "idle") return next;
  const still = new Set(seated.map((p) => p.userId));
  const leaving = faces
    .filter((f) => !still.has(f.person.userId))
    .map((f) => ({ ...f, motion: "leave" as const }));
  return [...next, ...leaving];
}

/**
 * Where each face sits during a drag, as an offset from its own seat.
 *
 * Up to the gather distance the row only leans after your finger. Past it the
 * others leave their seats and bunch around the face you are holding, fanned
 * so they read as a bubble of faces rather than one blurred pile.
 * Exported for tests.
 */
export function dragLayout(
  seats: Vec[],
  dragged: number,
  d: Vec,
  gatherAt = GATHER_PX,
  fan = 22,
): { gathered: boolean; offsets: Vec[] } {
  const gathered = Math.hypot(d.x, d.y) >= gatherAt;
  const hub = { x: seats[dragged].x + d.x, y: seats[dragged].y + d.y };
  let behind = 0;
  const offsets = seats.map((seat, i) => {
    if (i === dragged) return d;
    if (!gathered) return { x: d.x * TRAIL, y: d.y * TRAIL };
    const angle = ((FAN_FROM + behind++ * FAN_STEP) * Math.PI) / 180;
    return { x: hub.x + Math.cos(angle) * fan - seat.x, y: hub.y + Math.sin(angle) * fan - seat.y };
  });
  return { gathered, offsets };
}

/** A rectangle in the deck's own coordinates: the picture the faces live on. */
export type Box = { left: number; top: number; right: number; bottom: number };

/**
 * How visible a face is as it leaves the picture: fully there while it is
 * inside, fading as it crosses the edge, gone by the time half of it is out.
 *
 * A face carried off the photo must not go on floating over the Hype row or
 * the post below — it belongs to the picture, so it leaves with it.
 * Exported for tests.
 */
export function fadeDrift(offset: Vec, size: number): number {
  const away = Math.hypot(offset.x, offset.y) / size;
  if (away <= DRIFT_FADE) return 1;
  return Math.max(0, 1 - (away - DRIFT_FADE) / (DRIFT_GONE - DRIFT_FADE));
}

export function fadeOutside(face: Box, bounds: Box | null, over: number): number {
  if (!bounds) return 1;
  const out = Math.max(
    bounds.left - face.left,
    face.right - bounds.right,
    bounds.top - face.top,
    face.bottom - bounds.bottom,
    0,
  );
  return Math.max(0, 1 - out / over);
}
