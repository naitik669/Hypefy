import type { SupabaseClient } from "@supabase/supabase-js";
import { getBlockedIds } from "./blocked";
import { getFeedExclusions, type FeedExclusions } from "./feed-quiet";

/**
 * Who and what a Shots reel leaves out, for its first page and every page
 * after it.
 *
 * The select policy on shots (0210) knows nothing of blocks or mutes, so a
 * query that does not ask brings them back. Only the first page asked: past
 * the newest eighty Shots, and in any reel opened from a link, somebody you
 * had muted or blocked was on screen again.
 *
 * Someone's own reel, opened from their profile, is the exception for a mute
 * and for Not interested: you went there to watch them. Never for a block.
 */
export function reelExclusions(blocked: ReadonlySet<string>, quiet: FeedExclusions, authorId: string | null): FeedExclusions {
  if (authorId) return { muted: new Set(blocked), posts: new Set(), shots: new Set() };
  return { muted: new Set([...blocked, ...quiet.muted]), posts: quiet.posts, shots: quiet.shots };
}

/** The same, read for whoever is signed in. */
export async function loadReelExclusions(
  supabase: Pick<SupabaseClient, "rpc" | "from">,
  authorId: string | null,
): Promise<FeedExclusions> {
  const [blocked, quiet] = await Promise.all([getBlockedIds(supabase as SupabaseClient), getFeedExclusions(supabase)]);
  return reelExclusions(blocked, quiet, authorId);
}
