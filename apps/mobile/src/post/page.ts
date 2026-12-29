import { rows, row } from "@hypefy/core/query";
import { POST_COLUMNS, loadHyped, normalisePost, noteCounts, type FeedPost } from "../feed/load";
import { beginRead, noteRead } from "../feed/marks";
import { loadRehyped, loadSaved } from "../feed/post-view";

/**
 * The single post page: the web's /p/[postId] (src/app/(app)/p/[postId]/page.tsx),
 * read as the signed-in user through RLS.
 *
 * What it reads, in the web's order and with the web's rules:
 *  - the post itself (null when it is gone or hidden from you: the web's notFound);
 *  - whether you may see more of the author: your own post, a public
 *    account, or a private one you follow;
 *  - opened from a profile tile (`from=profile`), the rest of that profile
 *    in order: up to AUTHOR_RUN posts OLDER than this one, so the reading
 *    order agrees with the grid you came from;
 *  - opened any other way, "More from @name" and "More like this" (posts
 *    sharing a hashtag, else the most hyped), THUMBS of each.
 *
 * Which of the cards you hyped, saved and rehyped is read once for all of
 * them, as the web's batched lookup. Rehyped is read here and not on the
 * web's page, because the phone's card takes it from its list instead of
 * asking for itself.
 */

export const AUTHOR_RUN = 10;
export const THUMBS = 12;
export const THUMB_COLUMNS = "id, image_url, image_urls, caption";

export type Thumb = { id: string; image_url: string | null; image_urls: string[] | null; caption: string | null };

/** The web's cover(): the first photo column, else the gallery's first. */
export function thumbCover(p: Thumb): string | null {
  return p.image_url ?? p.image_urls?.[0] ?? null;
}

export type PostPage = {
  post: FeedPost;
  /** The posts below it when opened from a profile (oldest last). */
  authorFeed: FeedPost[];
  moreFrom: Thumb[];
  moreLike: Thumb[];
  hyped: Set<string>;
  saved: Set<string>;
  rehyped: Set<string>;
  /** Whether you follow the author (the card's Follow chip). */
  following: boolean;
};

type Answer = { data: unknown; error: unknown };
type Builder = PromiseLike<Answer> & {
  select(columns: string): Builder;
  eq(column: string, value: unknown): Builder;
  neq(column: string, value: unknown): Builder;
  lte(column: string, value: unknown): Builder;
  in(column: string, values: string[]): Builder;
  overlaps(column: string, values: string[]): Builder;
  order(column: string, options: { ascending: boolean }): Builder;
  limit(count: number): Builder;
  maybeSingle(): PromiseLike<Answer>;
};
export type PostPageClient = {
  from(table: string): Builder;
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<Answer>;
};

export async function loadPostPage(
  db: PostPageClient,
  viewerId: string,
  postId: string,
  fromProfile: boolean,
): Promise<PostPage | null> {
  const read = beginRead(viewerId);
  const raw = row<Record<string, unknown>>(
    await db.from("posts").select(POST_COLUMNS).eq("id", postId).maybeSingle(),
    "posts",
  );
  if (!raw) return null;
  const post = normalisePost(raw);
  const ownerId = post.user_id;
  const isOwn = viewerId === ownerId;

  // Do you follow them: the Follow chip, and the private-account rule below.
  const follows = isOwn
    ? false
    : !!row<{ id: string }>(
        await db.from("follows").select("id").eq("follower_id", viewerId).eq("following_id", ownerId).maybeSingle(),
        "follows",
      );

  let canSeeMore = isOwn;
  if (!canSeeMore) {
    const owner = row<{ is_private: boolean | null }>(
      await db.from("profiles").select("is_private").eq("id", ownerId).maybeSingle(),
      "profiles",
    );
    canSeeMore = !owner?.is_private || follows;
  }

  let authorFeed: FeedPost[] = [];
  let moreFrom: Thumb[] = [];
  let moreLike: Thumb[] = [];
  if (canSeeMore && fromProfile) {
    // lte plus the id filter, as the web: a post sharing the exact timestamp
    // is kept, and the one being read is left out by id rather than by time.
    const older = rows<Record<string, unknown>>(
      await db
        .from("posts")
        .select(POST_COLUMNS)
        .eq("user_id", ownerId)
        .lte("created_at", post.created_at)
        .neq("id", postId)
        .order("created_at", { ascending: false })
        .limit(AUTHOR_RUN),
      "posts (older)",
    );
    authorFeed = older.map(normalisePost);
  } else if (canSeeMore) {
    const tags = post.hashtags ?? [];
    const like = db.from("posts").select(THUMB_COLUMNS);
    const [from, alike] = await Promise.all([
      db
        .from("posts")
        .select(THUMB_COLUMNS)
        .eq("user_id", ownerId)
        .neq("id", postId)
        .order("created_at", { ascending: false })
        .limit(THUMBS),
      (tags.length > 0 ? like.overlaps("hashtags", tags) : like)
        .neq("user_id", ownerId)
        .neq("id", postId)
        .order("hype_count", { ascending: false })
        .limit(THUMBS),
    ]);
    moreFrom = rows<Thumb>(from, "posts (more from)");
    moreLike = rows<Thumb>(alike, "posts (more like)");
  }

  noteCounts(read, [post, ...authorFeed]);
  if (!isOwn) noteRead(read, "author", [[ownerId, { follow: follows ? "following" : "none" }]]);
  const ids = [post.id, ...authorFeed.map((p) => p.id)];
  const [hyped, saved, rehyped] = await Promise.all([
    loadHyped(db as never, viewerId, ids),
    loadSaved(db as never, viewerId, ids),
    loadRehyped(db as never, viewerId, ids),
  ]);
  return { post, authorFeed, moreFrom, moreLike, hyped, saved, rehyped, following: follows };
}

/** The web's view counter (ViewPing): once per open, never awaited by the screen. */
export async function pingView(db: PostPageClient, postId: string): Promise<void> {
  await db.rpc("increment_post_view", { p_post_id: postId });
}
