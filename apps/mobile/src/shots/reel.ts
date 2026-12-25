import { reelPageAfter, reelPageBefore, REEL_PAGE, type ShotsSource } from "@hypefy/core/shot-queue";
import { orderReel, type ReelOrder, type SeenAtOpen } from "@hypefy/core/shots-seen";
import { rows } from "../query";
import { normaliseShot, SHOT_COLUMNS, type Shot } from "./load";

/**
 * The reel past its first page: the slides it is made of, the Shots older
 * and newer than it holds, and what you have done to each (the web's
 * ReelsFeed). Without React, so the tests drive it.
 */

/** A Shot, or one of the two cards. The cards are slides like any other, so every position counts them. */
export type Slide<T> = { kind: "shot"; shot: T } | { kind: "caught-up" } | { kind: "end" };

export function reelSlides<T extends { id: string }>(
  shown: readonly T[],
  { caughtUpBefore, ends }: { caughtUpBefore: string | null; /** There is nothing more to fetch, and this reel says so. */ ends: boolean },
): Slide<T>[] {
  const out: Slide<T>[] = [];
  for (const shot of shown) {
    if (shot.id === caughtUpBefore) out.push({ kind: "caught-up" });
    out.push({ kind: "shot", shot });
  }
  if (ends && shown.length > 0) out.push({ kind: "end" });
  return out;
}

/**
 * core orderReel, with the pages fetched since kept at the foot, in the
 * order they came. Ranked in with the rest, an older Shot you have not
 * seen would go in above the one on screen and push the list along under
 * your thumb.
 */
export function orderSlides<T extends { id: string; _later?: boolean }>(shots: T[], seen: SeenAtOpen, round: number): ReelOrder<T> {
  if (round > 0) return orderReel(shots, seen, round);
  const first = orderReel(shots.filter((s) => !s._later), seen);
  return { ...first, items: [...first.items, ...shots.filter((s) => s._later)] };
}

export const slideKey = <T extends { id: string }>(s: Slide<T>): string => (s.kind === "shot" ? s.shot.id : s.kind);

/**
 * The page older than everything held. `last` is a short page, which is the
 * only thing that means the table has run out; a refused read throws, and
 * so never ends the reel.
 */
export async function olderShots(db: ShotsSource, held: readonly Shot[]): Promise<{ shots: Shot[]; last: boolean }> {
  const oldest = held.reduce<string | null>((min, s) => (min === null || s.created_at < min ? s.created_at : min), null);
  if (!oldest) return { shots: [], last: true };
  const got = rows<Record<string, unknown>>(await reelPageBefore(db, SHOT_COLUMNS, oldest, null), "older Shots");
  return { shots: notHeld(got, held).map((s) => ({ ...s, _later: true })), last: got.length < REEL_PAGE };
}

/** Anything posted since the newest Shot held. */
export async function newerShots(db: ShotsSource, held: readonly Shot[]): Promise<Shot[]> {
  const newest = held.reduce((max, s) => (s.created_at > max ? s.created_at : max), "");
  const got = rows<Record<string, unknown>>(
    await reelPageAfter(db, SHOT_COLUMNS, newest || new Date(0).toISOString(), null),
    "newer Shots",
  );
  return notHeld(got, held);
}

function notHeld(got: Record<string, unknown>[], held: readonly Shot[]): Shot[] {
  const have = new Set(held.map((s) => s.id));
  return got.map(normaliseShot).filter((s) => !have.has(s.id));
}

/** The same set with `id` in or out: the same object when nothing changed, so React has nothing to redraw. */
export function marked(set: Set<string>, id: string, on: boolean): Set<string> {
  if (set.has(id) === on) return set;
  const next = new Set(set);
  if (on) next.add(id);
  else next.delete(id);
  return next;
}

/** One Shot's counts brought up to date in the list, or the same list. */
export function counted(shots: Shot[], id: string, counts: Partial<Pick<Shot, "hype_count" | "repost_count">>): Shot[] {
  const keys = Object.keys(counts) as (keyof typeof counts)[];
  const at = shots.findIndex((s) => s.id === id);
  if (at < 0 || keys.every((k) => shots[at][k] === counts[k])) return shots;
  return shots.map((s, i) => (i === at ? { ...s, ...counts } : s));
}
