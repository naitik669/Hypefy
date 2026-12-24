/**
 * How the Shots reel ranks, moved from the web's /shots page so the phone's
 * reel ranks the same way.
 */

/** A Shot as the reel scores it. */
export type ScoredShot = {
  user_id: string;
  created_at: string;
  hype_count?: number | null;
  comment_count?: number | null;
  save_count?: number | null;
};

/**
 * How far a Shot you have already watched drops.
 *
 * Enough to put it behind anything comparable you have not seen, not
 * enough to hide it: with a small catalogue the alternative to a watched
 * Shot is often no Shot, and an empty reel is worse than a repeat.
 */
export const WATCHED_PENALTY = 30;

/** Personalized Shot score: engagement (capped) + tiered recency + author affinity. */
export function shotScore(
  s: ScoredShot,
  now: number,
  authorAff: Record<string, number>,
  watched = false,
) {
  const h = (now - new Date(s.created_at).getTime()) / 3_600_000;
  const recency = h < 2 ? 24 : h < 24 ? 14 : h < 72 ? 6 : 0;
  const engagement = Math.min(
    (s.hype_count ?? 0) * 3 + (s.comment_count ?? 0) * 2 + (s.save_count ?? 0) * 2,
    60,
  );
  const authorBoost = Math.min(Math.max(authorAff[s.user_id] ?? 0, 0) * 1.5, 30);
  // shot_views has recorded what you have watched since 0132 and this feed
  // never read it, so the reel re-served the same Shots indefinitely.
  return recency + engagement + authorBoost - (watched ? WATCHED_PENALTY : 0);
}

/**
 * A rehype from someone you follow is a signal worth a little lift: it is a
 * person you chose telling you this one is good. Ranked by when they rehyped
 * it, not when it was posted, so an older Shot can resurface — that is the
 * point of rehyping it.
 */
export const REHYPE_BOOST = 8;
