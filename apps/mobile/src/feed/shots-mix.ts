import { placeShots, spliceFeed, type FeedItemOrAd, type PlacedShot } from "@hypefy/core/feed-mix";
import { refreshJitter, shotFeedScore } from "@hypefy/core/feed-rank";
import { SHOT_COLUMNS, normaliseShot, type Shot } from "../shots/load";
import type { FeedContext } from "./load";
import { beginRead, noteRead } from "./marks";

/**
 * Shots mixed into the feed, as the web's home page mixes them
 * (src/app/(app)/home/page.tsx): the newest thirty, minus blocked and muted
 * people and Shots you hid; scored on the post scale with shotFeedScore,
 * a Shot you have already watched (shot_views) scoring lower; a refresh
 * jitter so pulling to refresh re-rolls which; then core placeShots decides
 * how many and where (from the fourth slot, six apart, at most three).
 *
 * One difference, toward correctness: the web's feed select has no trim
 * columns, so its feed card plays a trimmed Shot's untrimmed file. This
 * asks the Shots tab's SHOT_COLUMNS, which carry the trim, so the card
 * plays what the author kept.
 *
 * The web passes author affinity from post interactions; the phone has no
 * interaction signal yet (see load.ts), so it is 0, as for the phone's posts.
 */

/** The web's window: the feed shows at most three, chosen from these. */
export const FEED_SHOT_WINDOW = 30;

type Answer = { data: unknown; error: { message: string } | null };
type Builder = PromiseLike<Answer> & {
  select(columns: string): Builder;
  eq(column: string, value: unknown): Builder;
  in(column: string, values: string[]): Builder;
  order(column: string, options: { ascending: boolean }): Builder;
  limit(n: number): Builder;
};
export type ShotsClient = { from(table: string): Builder };

/**
 * The Shots to place, best first. A refused Shots read gives none, and
 * says so in the log: the posts are the feed, and a feed without Shots is
 * still a feed, which is what the web shows when its window is empty.
 */
export async function feedShots(
  client: ShotsClient,
  userId: string,
  context: FeedContext,
  now: number,
  seed: number,
): Promise<Shot[]> {
  const read = beginRead(userId);
  const res = await client.from("shots").select(SHOT_COLUMNS).order("created_at", { ascending: false }).limit(FEED_SHOT_WINDOW);
  if (res.error) {
    console.warn("[feed] Shots for the feed did not load", res.error.message);
    return [];
  }
  const shots = ((res.data ?? []) as Record<string, unknown>[]).map(normaliseShot);
  const blocked = context.blocked ?? new Set<string>();
  const hidden = context.hiddenShots ?? new Set<string>();
  const kept = shots.filter((s) => !blocked.has(s.user_id) && !hidden.has(s.id));
  if (kept.length === 0) return [];
  noteRead(read, "shot", kept.map((s) => [s.id, { hypes: s.hype_count ?? 0, comments: s.comment_count ?? 0 }] as const));

  const views = await client.from("shot_views").select("shot_id").eq("viewer_id", userId).in("shot_id", kept.map((s) => s.id));
  if (views.error) console.warn("[feed] which Shots you watched did not load", views.error.message);
  const watched = new Set(((views.data ?? []) as { shot_id: string }[]).map((v) => v.shot_id));
  const following = context.following ?? new Set<string>();

  return kept
    .map((s) => ({
      s,
      score:
        shotFeedScore(s, s.user_id === userId, following.has(s.user_id), now, 0, false, watched.has(s.id)) +
        refreshJitter(s.id, seed),
    }))
    .sort((a, b) => b.score - a.score)
    .map((x) => x.s);
}

/** Posts, Shots and ads as one list, the Shots where core placeShots puts them. */
export function mixFeed<P extends { user_id: string }, A extends { slot: number } = never>(
  posts: P[],
  shots: Shot[],
  ads: readonly A[] = [],
): FeedItemOrAd<P, PlacedShot<Shot>, A>[] {
  return spliceFeed(posts, placeShots(posts, shots), ads);
}
