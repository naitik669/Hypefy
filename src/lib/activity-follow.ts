/**
 * Where you stand with the people on Activity's follow rows.
 *
 * A "started following you" row carries a Follow button, and that button
 * has to say where you stand NOW — not when the notification was written,
 * and not "Follow" because nobody asked. It said "Follow" to people Naitik
 * already followed (2 Dec 2026), which reads as if he had unfollowed them.
 * Two causes, both fixed with this module:
 *
 *  - The answer arrived after the row had drawn, and FollowButton only read
 *    its starting state once, so the late "you follow them" was ignored.
 *  - Rows from older pages and from realtime were never looked up at all.
 *
 * Every lookup here replaces what it covers rather than adding to it, so a
 * refresh after unfollowing somebody elsewhere puts their row back to
 * Follow, and a failed lookup returns null so the caller keeps what it had
 * rather than drawing everyone as unfollowed.
 *
 * Takes its client as an argument so a test can drive it.
 */

import type { FollowState } from "@hypefy/core/follow";

/** The follow-shaped rows: the ones that offer a Follow button. */
export const FOLLOW_ROW_TYPES: ReadonlySet<string> = new Set(["follow", "follow_accepted"]);

export type FollowStates = Readonly<Record<string, FollowState>>;

/** Who to look up for these notifications: each actor of a follow row, once. */
export function followRowActors(list: readonly { type: string; actor_id: string | null }[]): string[] {
  const ids = new Set<string>();
  for (const n of list) {
    if (FOLLOW_ROW_TYPES.has(n.type) && n.actor_id) ids.add(n.actor_id);
  }
  return [...ids];
}

type Result = { data: unknown[] | null; error: unknown };
type Query = {
  select(cols: string): Query;
  eq(col: string, value: string): Query;
  in(col: string, values: string[]): PromiseLike<Result>;
};
export type FollowLookupClient = { from(table: string): unknown };

/**
 * One answer for every id asked about: following, requested, or none.
 * Null when either table could not be read — the caller then keeps what it
 * already knew instead of drawing a guess.
 */
export async function lookupFollowStates(
  client: FollowLookupClient,
  myId: string,
  ids: readonly string[],
): Promise<FollowStates | null> {
  if (ids.length === 0) return {};
  const list = [...ids];
  const from = (t: string) => client.from(t) as Query;
  const [follows, requests] = await Promise.all([
    from("follows").select("following_id").eq("follower_id", myId).in("following_id", list),
    // A private account turns a follow into a request; without this a
    // pending request drew as Follow, and pressing it asked again.
    from("follow_requests").select("target_id").eq("requester_id", myId).in("target_id", list),
  ]);
  if (follows.error || requests.error) return null;

  const out: Record<string, FollowState> = {};
  for (const id of list) out[id] = "none";
  for (const r of (requests.data ?? []) as { target_id: string }[]) {
    if (r.target_id in out) out[r.target_id] = "requested";
  }
  // A follow row outranks a stale request row for the same person.
  for (const f of (follows.data ?? []) as { following_id: string }[]) {
    if (f.following_id in out) out[f.following_id] = "following";
  }
  return out;
}

/** Fold a lookup into what is already known: what it covers is replaced. */
export function mergeFollowStates(prev: FollowStates, next: FollowStates | null): FollowStates {
  if (!next || Object.keys(next).length === 0) return prev;
  return { ...prev, ...next };
}
