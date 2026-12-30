import { getBlockedIds } from "@hypefy/core/blocked";
import { discoverScore, withQuality, type Quality, type QualityRow } from "@hypefy/core/discover-rank";
import { categoryRails } from "@hypefy/core/discover-topics";
import { diversify } from "@hypefy/core/feed-rank";
import { jsonRecord } from "@hypefy/core/supabase/typed";
import { isExcludedPerson, suggestedPeople } from "@hypefy/core/people-excluded";
import { rows, row } from "../query";

/**
 * Discover's pool, ranked the way the website ranks it.
 *
 * `discoverScore` from @hypefy/core/discover-rank is the whole ranking,
 * caps included — and the caps are the point: author affinity stops at 30
 * and tag affinity at 15, so they enrich the order rather than dominate
 * it. A client that forgot a cap would quietly turn Discover into "more of
 * whoever you clicked last", and nobody could point at it.
 *
 * `diversify` is applied for the reason the web states: without it, one
 * person who posted four things yesterday owns the top four slots, which
 * is not discovery.
 *
 * Since 14 Dec 2026 it also has, as the web does: **Shots in the pool**
 * (ranked on the same score, spread by author, mixed through For You with
 * core's mixShots), the **quality signals** from discover_quality, the
 * **category rails** (core discover-topics), and Blowing Up.
 *
 * **What the web's page has and this does not, yet**, listed in full:
 *
 *  - **The endless feed** that reads on past the pool from a cursor. The
 *    phone shows the 150-post pool and stops.
 *  - **Following a tag** from a chip (a write).
 */

/** The web's windows. */
export const POST_LIMIT = 150;
/** How many new accounts the "new this week" row shows. */
export const NEW_PEOPLE = 8;
/** How many trending tags and suggested people the web asks for. */
export const TAG_LIMIT = 16;
export const PEOPLE_LIMIT = 12;

export const DISCOVER_POST_COLUMNS =
  "id, caption, body, image_url, image_urls, aspect_ratio, hashtags, hype_count, comment_count, save_count, " +
  "share_count, created_at, user_id, " +
  "profiles!posts_user_id_fkey(id, display_name, username, avatar_hue, avatar_url, is_verified)";

export type DiscoverProfile = {
  id: string;
  display_name: string | null;
  username: string | null;
  avatar_hue: number | null;
  avatar_url: string | null;
  is_verified: boolean | null;
};

export type DiscoverPost = {
  id: string;
  caption: string | null;
  /** A text post's words, which its pin shows when there is no picture. */
  body: string | null;
  /** The pin's shape (width / height), as the web's PinFeed sizes it. */
  aspect_ratio: number | null;
  image_url: string | null;
  image_urls: string[] | null;
  hashtags: string[] | null;
  hype_count: number | null;
  comment_count: number | null;
  save_count: number | null;
  share_count: number | null;
  created_at: string;
  user_id: string;
  profiles: DiscoverProfile | null;
};

export type TrendingTag = { tag: string; count: number };

/** The web's Shots window for Discover, and its columns verbatim. */
export const DISCOVER_SHOT_LIMIT = 80;
export const DISCOVER_SHOT_COLUMNS =
  "id, media_url, poster_url, caption, hype_count, comment_count, save_count, share_count, hide_hype_count, hide_share_count, allow_rehype, created_at, user_id, " +
  "profiles!shots_user_id_fkey(id, display_name, username, avatar_hue, avatar_url)";

export type DiscoverShot = {
  id: string;
  media_url: string;
  poster_url: string | null;
  caption: string | null;
  hype_count: number | null;
  comment_count: number | null;
  save_count: number | null;
  share_count: number | null;
  created_at: string;
  user_id: string;
  hide_hype_count?: boolean | null;
  profiles: Omit<DiscoverProfile, "is_verified"> | null;
};

/** The web's "Blowing Up": the best twelve of the ranked posts, and of the Shots. */
export const TRENDING = 12;

/** A post as Discover ranks it, carrying the score the topic rails sort by. */
export type RankedPost = DiscoverPost & { _score: number };

export type DiscoverData = {
  posts: RankedPost[];
  /** Blowing Up. */
  trendingPosts: RankedPost[];
  /** Mixed through For You (core discover-mix). */
  feedShots: DiscoverShot[];
  /** The Shots view. */
  trendingShots: DiscoverShot[];
  /** The filter's Topics, each with its posts (core discover-topics). */
  rails: { label: string; posts: RankedPost[] }[];
  tags: TrendingTag[];
  people: DiscoverProfile[];
  newPeople: DiscoverProfile[];
};

type Rows = { data: unknown[] | null; error: unknown };
type Row = { data: unknown; error: unknown };

type Builder = PromiseLike<Rows & Row> & {
  select(columns: string): Builder;
  eq(column: string, value: string | boolean): Builder;
  neq(column: string, value: string): Builder;
  gt(column: string, value: string): Builder;
  is(column: string, value: null): Builder;
  order(column: string, options: { ascending: boolean }): Builder;
  limit(count: number): Builder;
  maybeSingle(): PromiseLike<Row>;
};

type Queryable = {
  from(table: string): Builder;
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<Row>;
};

function one<T>(raw: unknown): T | null {
  if (Array.isArray(raw)) return (raw[0] as T) ?? null;
  return (raw as T) ?? null;
}

export function normaliseDiscoverPost(raw: Record<string, unknown>): DiscoverPost {
  return {
    ...(raw as unknown as DiscoverPost),
    profiles: one<DiscoverProfile>(raw.profiles),
  };
}

/**
 * The reader's own interests, as the score wants them.
 *
 * Interests and profile tags together, lower-cased with the `#` stripped —
 * the same normalisation the web does, and the reason it matters is that
 * hashtags are stored with neither convention guaranteed, so "#Art" and
 * "art" must match.
 */
export function interestsOf(row: unknown): Set<string> {
  const r = (row ?? {}) as { interests?: unknown; profile_tags?: unknown };
  const all = [
    ...((Array.isArray(r.interests) ? r.interests : []) as string[]),
    ...((Array.isArray(r.profile_tags) ? r.profile_tags : []) as string[]),
  ];
  return new Set(all.map((t) => String(t).replace(/^#/, "").toLowerCase()));
}

/** Ranked, then spread by author. Exported so a test can run it. */
export function rankDiscover<P extends DiscoverPost>(
  posts: P[],
  ctx: {
    now: number;
    interests: Set<string>;
    authorAffinity: Record<string, number>;
    tagAffinity: Record<string, number>;
    followedTags: Set<string>;
    blocked: Set<string>;
  },
): (P & { _score: number })[] {
  const scored = posts
    .filter((p) => !ctx.blocked.has(p.user_id) && !isExcludedPerson(p.user_id))
    .map((p) => ({ ...p, _score: discoverScore(p, ctx) }));
  scored.sort((a, b) => b._score - a._score);
  return diversify(scored);
}

/** The web's feedShots: scored like posts, best first, then spread by author. */
export function rankDiscoverShots<S extends DiscoverShot & Quality>(
  shots: S[],
  ctx: Parameters<typeof rankDiscover>[1],
): S[] {
  const scored = shots
    .filter((s) => !ctx.blocked.has(s.user_id) && !isExcludedPerson(s.user_id))
    .map((s) => ({ s, score: discoverScore(s, ctx) }));
  scored.sort((a, b) => b.score - a.score);
  return diversify(scored.map((x) => x.s));
}

export async function loadDiscover(
  supabase: Queryable,
  userId: string,
): Promise<DiscoverData> {
  const now = Date.now();
  const weekAgo = new Date(now - 7 * 24 * 3_600_000).toISOString();

  const [postsRes, shotsRes, meRes, affRes, followedTagRes, trendingRes, peopleRes, newPeopleRes, blocked] =
    await Promise.all([
      supabase
        .from("posts")
        .select(DISCOVER_POST_COLUMNS)
        // Your own posts are not discovery.
        .neq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(POST_LIMIT),
      supabase
        .from("shots")
        .select(DISCOVER_SHOT_COLUMNS)
        .neq("user_id", userId)
        // A Shot a moderator took down is not served, here as on the web.
        .is("removed_at", null)
        .order("created_at", { ascending: false })
        .limit(DISCOVER_SHOT_LIMIT),
      supabase.from("profiles").select("interests, profile_tags").eq("id", userId).maybeSingle(),
      supabase.rpc("get_affinity", { p_lookback_days: 60 }),
      supabase.from("hashtag_follows").select("tag").eq("user_id", userId),
      supabase.rpc("get_trending_tags", { p_limit: TAG_LIMIT }),
      suggestedPeople<DiscoverProfile>(supabase as never, PEOPLE_LIMIT),
      supabase
        .from("profiles")
        .select("id, display_name, username, avatar_hue, avatar_url, is_verified, created_at")
        .eq("profile_completed", true)
        .neq("id", userId)
        .gt("created_at", weekAgo)
        .order("created_at", { ascending: false })
        .limit(NEW_PEOPLE),
      getBlockedIds(supabase as never),
    ]);

  const affinity = (row<{ authors?: unknown; tags?: unknown }>(affRes, "affinity") ??
    {}) as { authors?: unknown; tags?: unknown };
  const rawPosts = rows<Record<string, unknown>>(postsRes, "discover posts").map(
    normaliseDiscoverPost,
  );
  const rawShots = rows<Record<string, unknown>>(shotsRes, "discover shots").map(
    (r) => ({ ...(r as unknown as DiscoverShot), profiles: one<DiscoverShot["profiles"]>(r.profiles) }),
  );

  /*
   * How well each did with the people who saw it (hypes per viewer, how
   * far a Shot is watched), as the web asks. A refusal ranks without it, as
   * on the web, rather than failing Discover.
   */
  const { data: qualityRows, error: qualityError } = await supabase.rpc("discover_quality", {
    p_post_ids: rawPosts.map((p) => p.id),
    p_shot_ids: rawShots.map((s) => s.id),
  });
  if (qualityError) console.warn("discover_quality unavailable:", qualityError);
  const quality = qualityError ? null : ((qualityRows ?? null) as QualityRow[] | null);

  const ctx = {
    now,
    interests: interestsOf(row(meRes, "my interests")),
    authorAffinity: jsonRecord(affinity.authors as never),
    tagAffinity: jsonRecord(affinity.tags as never),
    followedTags: new Set(rows<{ tag: string }>(followedTagRes, "followed tags").map((r) => r.tag)),
    blocked,
  };
  const posts = rankDiscover(withQuality(rawPosts, "post", quality), ctx);
  const feedShots = rankDiscoverShots(withQuality(rawShots, "shot", quality), ctx);

  return {
    posts,
    trendingPosts: posts.slice(0, TRENDING),
    feedShots,
    trendingShots: feedShots.slice(0, TRENDING),
    rails: categoryRails(posts),
    /*
     * `recent` is the velocity the RPC reports — rising, not raw count —
     * which is why a tag with four posts today can outrank one with forty
     * from last month.
     */
    tags: rows<{ tag: string; recent?: number }>(trendingRes, "trending tags").map((t) => ({
      tag: t.tag,
      count: t.recent ?? 0,
    })),
    people: rows<DiscoverProfile>(peopleRes, "suggested people").filter(
      (p) => !blocked.has(p.id),
    ),
    newPeople: rows<DiscoverProfile>(newPeopleRes, "new people").filter(
      (p) => !blocked.has(p.id) && !isExcludedPerson(p.id),
    ),
  };
}
