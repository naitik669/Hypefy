/**
 * Which Shots a reel is made of, after the one it opened on.
 *
 * Two kinds of reel open on a single Shot. A link (a share, a notification,
 * the search grid) continues into everybody's Shots, newest first. A tile on
 * someone's profile is different: it is a way into THAT PERSON'S Shots at a
 * point, and the question it asks is "what else did they post" — so the reel
 * continues with their Shots and nobody else's, in the order the grid showed
 * them (newest first, so the next one down is the next tile along).
 *
 * Older only, as the post page does for `?from=profile`: everything newer
 * than the tapped tile is what the viewer already scrolled past to reach it.
 *
 * The first page (on the server) and every page after it (in ReelsFeed, as
 * the viewer nears the end) both come through here. The second half is the
 * one that matters: a profile reel whose first page was scoped and whose
 * later pages were not would drift back into the global reel after ten
 * Shots, which is the defect this exists to stop.
 *
 * Privacy is not done here. The shots select policy (0210) decides who may
 * read whose Shots, for this query exactly as for the Shots tab.
 */

/** The query-builder steps these use, so a test can drive them. */
export type ShotsQuery = {
  eq(col: string, v: unknown): ShotsQuery;
  neq(col: string, v: unknown): ShotsQuery;
  lt(col: string, v: unknown): ShotsQuery;
  lte(col: string, v: unknown): ShotsQuery;
  gt(col: string, v: unknown): ShotsQuery;
  is(col: string, v: null): ShotsQuery;
  order(col: string, opts: { ascending: boolean }): ShotsQuery;
  limit(n: number): PromiseLike<{ data: unknown[] | null; error: unknown }>;
};
export type ShotsSource = { from(table: "shots"): { select(cols: string): ShotsQuery } };

/** The query-string value a profile tile adds to the Shot's link. */
export const FROM_PROFILE = "profile";

/** How many Shots follow the opened one on the first page. */
export const FIRST_TAIL = 49;
/** How many each later page brings. */
export const REEL_PAGE = 10;

/**
 * Whose Shots this reel is limited to: the opened Shot's author when it was
 * opened from their profile, otherwise nobody's (the global reel).
 */
export function reelAuthor(from: unknown, shotAuthorId: string): string | null {
  return from === FROM_PROFILE ? shotAuthorId : null;
}

/** A Shot's link from a profile tile. */
export function profileShotHref(shotId: string): string {
  return `/shots/${shotId}?from=${FROM_PROFILE}`;
}

/** Narrow a query to one author, when the reel has one. */
function scoped(q: ShotsQuery, authorId: string | null): ShotsQuery {
  return authorId ? q.eq("user_id", authorId) : q;
}

/** What follows the opened Shot, on the server. */
export function reelTail(
  db: ShotsSource,
  cols: string,
  opened: { id: string; created_at: string },
  authorId: string | null,
) {
  let q = db.from("shots").select(cols).neq("id", opened.id).is("removed_at", null);
  // Only a profile reel starts from the tapped Shot's place; the global
  // reel has always been the newest Shots after the linked one.
  if (authorId) q = scoped(q, authorId).lte("created_at", opened.created_at);
  return q.order("created_at", { ascending: false }).limit(FIRST_TAIL);
}

/** The next page, older than everything the reel holds. */
export function reelPageBefore(db: ShotsSource, cols: string, oldest: string, authorId: string | null) {
  const q = db.from("shots").select(cols).lt("created_at", oldest).is("removed_at", null);
  return scoped(q, authorId).order("created_at", { ascending: false }).limit(REEL_PAGE);
}

/** Anything posted since the newest Shot the reel holds. */
export function reelPageAfter(db: ShotsSource, cols: string, newest: string, authorId: string | null) {
  // No removed_at filter, as before this module: changing what the check
  // finds for everyone is a separate change from scoping it to a profile.
  const q = db.from("shots").select(cols).gt("created_at", newest);
  return scoped(q, authorId).order("created_at", { ascending: false }).limit(REEL_PAGE);
}

/**
 * Where the next page starts: the oldest Shot the reel holds by date.
 *
 * Not simply the oldest it holds. An old Shot can be in the reel for another
 * reason (someone you follow rehyped it, it was Ghost Shared to you, you
 * opened it from a link), and those are marked `_placed`. Started from one of
 * them, the next page skipped every Shot posted between it and the newest
 * eighty, and the reel then said that was all of Hypefy.
 */
export function reelFrom(held: readonly { created_at: string; _placed?: boolean }[], now = new Date()): string | null {
  if (held.length === 0) return null;
  const byDate = held.filter((s) => !s._placed).map((s) => s.created_at);
  // Only placed ones: nothing has been read by date yet, so from the newest.
  if (byDate.length === 0) return now.toISOString();
  return byDate.reduce((min, at) => (at < min ? at : min));
}

/** Pages read in one go while everything on them is left out. */
const MAX_PAGES = 20;

export type ReelPage<T> = {
  rows: T[];
  /** Where the page after this one starts. */
  from: string;
  /** A short page came back: there is nothing older. */
  last: boolean;
  error: unknown;
};

/**
 * The next Shots worth showing, older than `from`.
 *
 * A page whose every Shot is left out is not an answer: the reel would stop
 * on it with more behind. So it reads on until one is kept or none are left.
 * `from` moves by what was read, not by what was kept, or the next call
 * would read the same page again.
 */
export async function nextReelPage<T extends { created_at: string }>(
  db: ShotsSource,
  cols: string,
  from: string,
  authorId: string | null,
  keep: (row: T) => boolean,
): Promise<ReelPage<T>> {
  let at = from;
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data, error } = await reelPageBefore(db, cols, at, authorId);
    if (error) return { rows: [], from: at, last: false, error };
    const read = (data ?? []) as T[];
    const rows = read.filter(keep);
    const last = read.length < REEL_PAGE;
    const next = read.reduce((min, r) => (r.created_at < min ? r.created_at : min), at);
    const moved = next !== at;
    at = next;
    if (rows.length > 0 || last || !moved) return { rows, from: at, last, error: null };
  }
  return { rows: [], from: at, last: false, error: null };
}
