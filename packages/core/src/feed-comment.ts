/**
 * The one comment shown under a post in the feed (his note 7).
 *
 * "a friend or someone you follow commented or highest engaged comment
 * should show beneath the post." So: someone you follow first, and the most
 * hyped of them; failing that, the most hyped comment on the post at all.
 *
 * Your own comment is never the one shown. You wrote it, so it tells you
 * nothing about whether the post is worth opening, which is the whole job of
 * this line.
 */

export type FeedCommentRow = {
  id: string;
  postId: string;
  userId: string;
  body: string;
  hypeCount: number;
  /** Oldest-first ordering falls back on this when hypes tie. */
  createdAt: string;
  name: string;
  username: string | null;
  avatarHue: number | null;
  avatarSrc: string | null;
  verified: boolean;
};

/** The chosen comment, and whether it was chosen for who wrote it. */
export type FeedComment = FeedCommentRow & { followed: boolean };

/**
 * Pick one comment per post.
 *
 * Takes rows for any number of posts at once, because the feed asks for
 * every visible card in one query rather than one query a card.
 */
export function pickFeedComments(
  rows: readonly FeedCommentRow[],
  following: ReadonlySet<string>,
  viewerId: string | null,
): Map<string, FeedComment> {
  const best = new Map<string, FeedComment>();
  for (const row of rows) {
    if (!row.body?.trim()) continue;
    if (viewerId && row.userId === viewerId) continue;
    const here: FeedComment = { ...row, followed: following.has(row.userId) };
    const sitting = best.get(row.postId);
    if (!sitting || better(here, sitting)) best.set(row.postId, here);
  }
  return best;
}

/** Someone you follow wins outright; after that the hypes, then the newer one. */
function better(a: FeedComment, b: FeedComment): boolean {
  if (a.followed !== b.followed) return a.followed;
  if (a.hypeCount !== b.hypeCount) return a.hypeCount > b.hypeCount;
  return a.createdAt > b.createdAt;
}

/** How many comments to read for each card to choose from. */
export const FEED_COMMENT_SPREAD = 6;

/**
 * The slice of the Supabase client this needs, kept loose so a test can
 * stand one up and drive the whole read rather than read it back as source.
 */
type Query = {
  in: (col: string, values: readonly string[]) => Query;
  is: (col: string, value: null) => Query;
  order: (col: string, opts: { ascending: boolean }) => Query;
  limit: (n: number) => PromiseLike<{ data: unknown; error: unknown }>;
};
export type FeedCommentDb = { from: (table: string) => { select: (cols: string) => Query } };

const COLUMNS =
  "id, post_id, user_id, body, hype_count, created_at, profiles(display_name, username, avatar_hue, avatar_url, is_verified)";

/**
 * The comment under each card, for a whole page of cards at once.
 *
 * Two queries for the page, never two a card: a feed of ten cards would
 * otherwise be twenty round trips, and another twenty every time it grows.
 * One asks for comments by people you follow on these posts, the other for
 * the most hyped comments on them at all, and pickFeedComments chooses.
 *
 * Known limit, stated because it is visible: the second query reads a fixed
 * number of rows for the whole page, so a post with a great many hyped
 * comments can use that up and leave a quieter post on the same page with no
 * line. The line is a garnish — a card without one draws as it did before —
 * and the alternatives are a query a card or a new database function, which
 * is a migration.
 */
export async function fetchFeedComments(
  db: FeedCommentDb,
  postIds: readonly string[],
  followingIds: readonly string[],
  viewerId: string | null,
): Promise<Map<string, FeedComment>> {
  const ids = [...new Set(postIds.filter(Boolean))];
  if (ids.length === 0) return new Map();
  const follows = [...new Set(followingIds.filter(Boolean))];
  const take = ids.length * FEED_COMMENT_SPREAD;
  const base = () =>
    db
      .from("comments")
      .select(COLUMNS)
      .in("post_id", ids)
      .is("deleted_at", null)
      // A reply answers another comment rather than the post, so on its own
      // under a card it reads as a non sequitur.
      .is("parent_id", null);

  // Nothing here is worth a rejection: a card without a line draws as it did
  // before, and a client whose builder is not what this expects used to throw
  // while the chain was being built, which escaped the hook on both clients.
  try {
    const [mine, hyped] = await Promise.all([
      follows.length > 0
        ? base().in("user_id", follows).order("created_at", { ascending: false }).limit(take)
        : Promise.resolve({ data: [], error: null }),
      base().order("hype_count", { ascending: false }).limit(take),
    ]);

    return pickFeedComments([...read(mine.data), ...read(hyped.data)], new Set(follows), viewerId);
  } catch {
    return new Map();
  }
}

type Raw = {
  id: string;
  post_id: string;
  user_id: string;
  body: string | null;
  hype_count: number | null;
  created_at: string;
  profiles?: {
    display_name?: string | null;
    username?: string | null;
    avatar_hue?: number | null;
    avatar_url?: string | null;
    is_verified?: boolean | null;
  } | null;
};

/** A failed query is no line, never a broken card. */
function read(data: unknown): FeedCommentRow[] {
  if (!Array.isArray(data)) return [];
  return (data as Raw[]).map((row) => ({
    id: row.id,
    postId: row.post_id,
    userId: row.user_id,
    body: row.body ?? "",
    hypeCount: row.hype_count ?? 0,
    createdAt: row.created_at,
    name: row.profiles?.display_name || row.profiles?.username || "Someone",
    username: row.profiles?.username ?? null,
    avatarHue: row.profiles?.avatar_hue ?? null,
    avatarSrc: row.profiles?.avatar_url ?? null,
    verified: !!row.profiles?.is_verified,
  }));
}
