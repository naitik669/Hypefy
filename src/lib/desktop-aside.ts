/**
 * Which pages get the right-hand column's CONTENT on a wide desktop.
 *
 * Reading pages — feeds, profiles, posts, browsing — where the space beside
 * the column would otherwise be empty. Not the full-bleed or tool pages: Shots
 * is a stage, Messages needs the width for itself, the composer and Settings
 * are tasks, and the admin desk already takes the whole window.
 *
 * Whole segments, the same rule as destinationFor: /profile matches
 * /profile/edit but /shop does not match /shots.
 */
const ASIDE_ROUTES = [
  "/home",
  // Not /discover: from 15 Dec (his pick DX3) desktop Discover runs its
  // topics and four-column grid across the width, with nothing beside it.
  "/explore",
  "/search",
  // Not /profile or /u: from 16 Dec (his pick PF1) a profile runs across
  // the width with its banner, and nothing sits beside it.
  "/p",
  "/tag",
  // Not /library: from 16 Dec (his pick LB3) its playlists panel takes the
  // right-hand side.
  "/saved",
  "/collections",
  "/favourites",
  // Not /marketplace: from 15 Dec (his pick MZ2) its front is a shop window
  // across the width; its kinds' pages have nothing to put beside them.
  "/shop",
  "/activity",
  // Not /notifications: from 15 Dec (his pick AY2) desktop Activity is two
  // panes of its own, list left and the picked notification right
  // (ActivityDetailPane), which cover the whole window beside the rail.
  "/people",
  "/hypers",
] as const;

/**
 * Whether the right-hand column's SPACE is kept, empty or not.
 *
 * Everywhere but the admin desk (which takes the whole window). Keeping the
 * space on pages with nothing to put in it — Shots, Messages, the composer —
 * is what holds the column, the rail and every fixed surface in the same
 * place from page to page; dropping it re-centred the column, so going to
 * Shots made the app jump ("why is the size changing on different pages",
 * 3 Dec).
 */
export function asideSpaceKeptOn(pathname: string): boolean {
  return !(pathname === "/admin" || pathname.startsWith("/admin/"));
}

export function asideShownOn(pathname: string): boolean {
  return ASIDE_ROUTES.some((r) => pathname === r || pathname.startsWith(`${r}/`));
}

/**
 * The search box in the aside is a link to /search, so it is left out on
 * /search itself, where it would be a second box for the same thing.
 */
export function asideShowsSearch(pathname: string): boolean {
  return !(pathname === "/search" || pathname.startsWith("/search/"));
}

/**
 * The tags most used on recent posts, for the Trending card's quiet days.
 *
 * get_trending_tags only counts the last 24 hours, so on a day nobody tagged
 * anything the card had nothing to draw and the column stood empty ("make sure
 * they show smth instead of being blank", 3 Dec). This counts the tags on the
 * posts it is given — the newest few hundred — case-folded like the RPC, most
 * used first, ties to the one seen most recently (rows arrive newest first).
 */
export function popularTags(
  rows: readonly { hashtags: readonly string[] | null }[],
  limit: number,
): { tag: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    // A post that repeats a tag counts once, as one post.
    for (const tag of new Set((row.hashtags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean))) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  // Map keeps first-seen order and sort is stable, so equal counts stay newest first.
  return [...counts]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([tag, count]) => ({ tag, count }));
}

/**
 * People for the aside when the suggestion RPC has nobody.
 *
 * get_suggested_people only offers friends of friends, followers and
 * shared-interest matches, so someone who already follows most of a small
 * network gets nothing back. This falls back to the newest profiles the
 * viewer does not follow yet — never the viewer, never someone they follow,
 * never anyone on the excluded list (isExcluded).
 */
export function peopleNotFollowed<T extends { id: string }>(
  profiles: readonly T[],
  followingIds: readonly string[],
  viewerId: string,
  isExcluded: (id: string) => boolean,
  limit: number,
): T[] {
  const skip = new Set([viewerId, ...followingIds]);
  return profiles.filter((p) => !skip.has(p.id) && !isExcluded(p.id)).slice(0, limit);
}
