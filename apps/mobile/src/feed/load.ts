import { getBlockedIds } from "@hypefy/core/blocked";
import { getFeedExclusions, isQuieted } from "@hypefy/core/feed-quiet";
import { rankBatch } from "@hypefy/core/feed-rank";
import { loadSeen } from "@hypefy/core/feed-seen";
import { rows, row, count } from "../query";
import { beginRead, noteRead, noteSet, type Read } from "./marks";

/**
 * The home feed's candidate set, assembled and ranked.
 *
 * The web does this in a server component with about ten parallel queries
 * (src/app/(app)/home/page.tsx). This is the same shape for the core of
 * it, run as the signed-in user through RLS — the native client has no
 * server to do it on, and does not need one, because every one of these
 * reads is one the user is allowed to make.
 *
 * What is SHARED rather than reimplemented is the part that decides what
 * someone sees: `rankBatch` from @hypefy/core/feed-rank, unchanged, plus
 * `getBlockedIds` and `getFeedExclusions`, which are already in core and
 * already take a client. The blueprint's whole claim about a shared core
 * is that a feed on a second client should be a query and a render, not a
 * second ranking. This is the test of that claim.
 *
 * **What the web does and this does not, yet.** Said in full, because a
 * feed that silently ranks differently from the website is the kind of
 * difference nobody can point at:
 *
 *  - **Ads, Ghost Share and the Hypers tab.** Separate surfaces.
 *  - **Shots mixed into the feed** (`placeShots`). Needs the Shots player.
 *  - **Rehypes.** The web pulls recent reposts by people you follow and
 *    resurfaces those posts with `withRehype`. Omitted here, so a rehyped
 *    post ranks by its own age.
 *  - **Affinity and interests.** The web calls `get_affinity` and reads
 *    followed hashtags, then passes both into `feedScore`. `rankBatch`
 *    passes 0 for both — that is rankBatch's own choice, made when it was
 *    written for the web's load-more route, not a shortcut taken here.
 *  - **Seen posts.** `loadSeen` reads the device store, and this app has
 *    not installed one: a synchronous Kv on a phone wants MMKV, a native
 *    module, which would cost a cloud build and stop over-the-air
 *    delivery. So it returns an empty set and the already-seen demotion
 *    does nothing. Deliberately NOT papered over with an in-memory
 *    default — kv.ts's own note explains why that failure mode is worse:
 *    it appears to work for a session and then everything is gone.
 */

/** What the feed needs from a post, and nothing more. */
export const POST_COLUMNS =
  "id, user_id, caption, body, image_url, image_urls, media, aspect_ratio, created_at, hype_count, comment_count, save_count, share_count, repost_count, hashtags, poll, " +
  "profiles!posts_user_id_fkey(id, display_name, username, avatar_hue, avatar_url, is_verified, is_premium, avatar_decoration)";

/** The web's two windows: guaranteed follows, then a wider firehose. */
export const FOLLOWED_LIMIT = 40;
export const GLOBAL_LIMIT = 150;
/** How many follows are spread into an `.in()` filter. See the note below. */
export const FOLLOW_CAP = 2000;
/** A page of Following or Hype buddies, as the web's PAGE_SIZE. */
export const SCOPED_PAGE = 30;

export type FeedProfile = {
  id: string;
  display_name: string | null;
  username: string | null;
  avatar_hue: number | null;
  avatar_url: string | null;
  is_verified: boolean | null;
  /** For the frame over the avatar (cosmetics/AvatarFrame). */
  is_premium: boolean | null;
  avatar_decoration: string | null;
};

export type FeedPost = {
  id: string;
  user_id: string;
  caption: string | null;
  /** The words under the caption, drawn a shade lighter (the web's liveBody). */
  body?: string | null;
  image_url: string | null;
  image_urls: string[] | null;
  /** The post's slots (photos and clips), read through core postSlots. */
  media: unknown;
  /** Width over height, as the composer framed it. */
  aspect_ratio: number | null;
  created_at: string;
  hype_count: number | null;
  comment_count: number | null;
  save_count: number | null;
  share_count: number | null;
  /** How many have rehyped it: the count beside the rehype mark. */
  repost_count?: number | null;
  hashtags: string[] | null;
  /** The poll as stored ({ options }), read through core parsePoll. */
  poll?: unknown;
  profiles: FeedProfile | null;
};

/**
 * Just enough of the client's shape to query with, so this stays testable.
 *
 * Written out rather than typed `any`: the lint ratchet refuses a new
 * `any`, and rightly — the shape below is the whole contract this module
 * needs from supabase-js, so stating it is documentation as much as types.
 * Each builder method returns the builder, and the builder is awaitable,
 * which is exactly how PostgREST's chain behaves.
 */
type Rows = { data: unknown[] | null; error: unknown };

type Builder = PromiseLike<Rows> & {
  select(columns: string): Builder;
  eq(column: string, value: string): Builder;
  in(column: string, values: string[]): Builder;
  order(column: string, options: { ascending: boolean }): Builder;
  limit(count: number): Builder;
  /** Paging a scoped tab: everything older than the last card it holds. */
  lt(column: string, value: string): Builder;
};

type Queryable = {
  from(table: string): Builder;
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<Rows>;
};

/**
 * PostgREST renders `.in()` as a comma-separated value in a GET URL, so a
 * few thousand follows makes a URL long enough for a proxy to refuse and
 * the feed returns 414 — breaking it specifically for the people who use
 * the app most. The web caps it at 2000 for that reason and says so; the
 * cap is the same here because the limit is the transport's, not the
 * platform's.
 */
async function followingOf(
  supabase: Queryable,
  userId: string,
): Promise<Set<string>> {
  const result = await supabase
    .from("follows")
    .select("following_id")
    .eq("follower_id", userId)
    .limit(FOLLOW_CAP);
  return new Set(
    rows<{ following_id: string }>(result, "follows").map((r) => r.following_id),
  );
}

/** Supabase returns an embedded row as an object or a one-element array. */
function oneProfile(raw: unknown): FeedProfile | null {
  if (Array.isArray(raw)) return (raw[0] as FeedProfile) ?? null;
  return (raw as FeedProfile) ?? null;
}

export function normalisePost(raw: Record<string, unknown>): FeedPost {
  return { ...(raw as unknown as FeedPost), profiles: oneProfile(raw.profiles) };
}

/**
 * Posts worth showing, newest-and-best first.
 *
 * Exported separately from the queries so a test can run the filtering and
 * the ranking on fixtures. Everything that decides what a person sees is
 * in here; the function above it only fetches.
 */
export function assemble(
  rows: FeedPost[],
  ctx: {
    currentUserId: string;
    following: Set<string>;
    blocked: Set<string>;
    hiddenPosts: Set<string>;
    seen: Set<string>;
    now?: number;
  },
): FeedPost[] {
  /*
   * Keyed by id, which is what dedupes the two windows: they overlap by
   * design, because a followed author's post is in both, and the same row
   * rendered twice is a duplicate card and a React key warning.
   *
   * There WAS a `if (byId.has(post.id)) continue;` above this loop, put
   * there to make the dedupe explicit. Mutation F6 deleted it and nothing
   * failed — correctly, because the Map already does the job and the guard
   * only chose which of two identical rows won. It was dead weight
   * pretending to be a safeguard, which is the same thing kv.ts records
   * about a `has` check it removed for the same reason. Gone, with the
   * dedupe still asserted.
   */
  const byId = new Map<string, FeedPost>();
  for (const post of rows) {
    /*
     * `isQuieted` does both checks — the author being muted and the post
     * being hidden — so it is called with the sets rather than open-coding
     * either. The blocked set already carries the muted ids, because on
     * this screen a muted person is left out exactly as a blocked one is,
     * which is what the web does and says.
     */
    if (
      isQuieted(post, "post", {
        muted: ctx.blocked,
        posts: ctx.hiddenPosts,
        shots: new Set(),
      })
    )
      continue;
    byId.set(post.id, post);
  }
  return rankBatch([...byId.values()], {
    currentUserId: ctx.currentUserId,
    following: ctx.following,
    seen: ctx.seen,
    now: ctx.now,
  });
}

/**
 * Which of these posts the viewer has already hyped.
 *
 * Asked after ranking rather than before, and only for the posts that
 * survived it: the web asks for its whole candidate window because it
 * then uses the answer as a ranking signal too (an interacted post is
 * demoted). This feed has no interaction signal yet, so the only consumer
 * is the filled-in star — and asking for 190 ids when 40 are shown is a
 * longer URL for nothing.
 *
 * `target_type` is part of the filter because `hypes` is shared with Shots
 * and Shows; without it a hyped Shot with the same id would fill in a
 * post's star.
 */
export async function loadHyped(
  supabase: Queryable,
  userId: string,
  postIds: string[],
): Promise<Set<string>> {
  if (postIds.length === 0) return new Set();
  const read = beginRead(userId);
  const result = await supabase
    .from("hypes")
    .select("target_id")
    .eq("user_id", userId)
    .eq("target_type", "post")
    .in("target_id", postIds);
  const hyped = new Set(rows<{ target_id: string }>(result, "hypes").map((r) => r.target_id));
  noteSet(read, "post", "hyped", postIds, hyped);
  return hyped;
}

/** Tells the cards (feed/marks) the counts these posts were read with. `read` began before they were asked for. */
export function noteCounts(read: Read, posts: readonly FeedPost[]): void {
  noteRead(
    read,
    "post",
    posts.map((p) => [p.id, { hypes: p.hype_count ?? 0, rehypes: p.repost_count ?? 0, comments: p.comment_count ?? 0 }] as const),
  );
}

/**
 * What the feed learned while loading, for the Shots mixed into it
 * (shots-mix.ts): who you follow, who is left out, which Shots you hid.
 * Filled in when passed, so the Shots need no second round of the same reads.
 */
export type FeedContext = { following?: Set<string>; blocked?: Set<string>; hiddenShots?: Set<string> };

export async function loadFeed(
  supabase: Queryable,
  userId: string,
  context?: FeedContext,
): Promise<FeedPost[]> {
  const read = beginRead(userId);
  const following = await followingOf(supabase, userId);
  // The web guarantees followed authors a slot even when the firehose has
  // scrolled past them, so their window is asked for separately.
  const feedUserIds = [...following, userId];

  const [followed, global, blocked, quiet] = await Promise.all([
    supabase
      .from("posts")
      .select(POST_COLUMNS)
      .in("user_id", feedUserIds)
      .order("created_at", { ascending: false })
      .limit(FOLLOWED_LIMIT),
    supabase
      .from("posts")
      .select(POST_COLUMNS)
      .order("created_at", { ascending: false })
      .limit(GLOBAL_LIMIT),
    // A muted person is left out exactly as a blocked one is on this
    // screen, which is what the web does — so they join the same set.
    getBlockedIds(supabase as never),
    getFeedExclusions(supabase as never),
  ]);

  for (const id of quiet.muted) blocked.add(id);
  if (context) {
    context.following = following;
    context.blocked = blocked;
    context.hiddenShots = quiet.shots;
  }

  const candidates = [
    ...rows<Record<string, unknown>>(followed, "followed posts"),
    ...rows<Record<string, unknown>>(global, "global posts"),
  ].map(normalisePost);

  const feed = assemble(candidates, {
    currentUserId: userId,
    following,
    blocked,
    hiddenPosts: quiet.posts,
    seen: loadSeen(),
  });
  noteCounts(read, feed);
  noteRead(read, "author", feed.map((p) => [p.user_id, { follow: following.has(p.user_id) ? "following" : "none" }] as const));
  return feed;
}

/** The three feeds Home can show, as the web's FeedTabDropdown has them. */
export type FeedTab = "foryou" | "following" | "hypers";

/**
 * One page of a scoped feed: Following, or Hype buddies.
 *
 * Newest first and nothing else — no ranking. That is the web's own
 * behaviour on these two tabs (FeedList.loadMoreIdsTab), and it is the
 * point of them: For You decides what matters, these two do not.
 *
 * Scoped strictly to those people, the viewer's own posts left out, because
 * on a tab whose job is "what did THEY post" your own crowd it out.
 */
export async function loadScoped(
  supabase: Queryable,
  userId: string,
  scopeIds: readonly string[],
  before: string | null,
  blocked: ReadonlySet<string>,
  hiddenPosts: ReadonlySet<string>,
): Promise<{ posts: FeedPost[]; done: boolean } | null> {
  const ids = scopeIds.filter((id) => id && id !== userId).slice(0, FOLLOW_CAP);
  if (ids.length === 0) return { posts: [], done: true };
  let q = supabase
    .from("posts")
    .select(POST_COLUMNS)
    .in("user_id", ids)
    .order("created_at", { ascending: false })
    .limit(SCOPED_PAGE);
  if (before) q = q.lt("created_at", before);
  const result = await q;
  let raw: Record<string, unknown>[];
  try {
    raw = rows<Record<string, unknown>>(result, "scoped posts");
  } catch {
    // A failed page is not the end of the feed, and must not latch it: the
    // web learned that the hard way, where "You're all caught up" stood in
    // for "that did not load" until a reload.
    return null;
  }
  const posts = raw
    .map(normalisePost)
    .filter((p) => !isQuieted(p, "post", { muted: blocked as Set<string>, posts: hiddenPosts as Set<string>, shots: new Set() }));
  return { posts, done: raw.length < SCOPED_PAGE };
}

/** Who your Hype buddies are, for that tab's scope. */
export async function hypersOf(supabase: Queryable, userId: string): Promise<string[]> {
  const result = await supabase
    .from("close_friends")
    .select("friend_id")
    .eq("user_id", userId)
    .limit(FOLLOW_CAP);
  try {
    return rows<{ friend_id: string }>(result, "your Hype buddies").map((r) => r.friend_id);
  } catch {
    return [];
  }
}
