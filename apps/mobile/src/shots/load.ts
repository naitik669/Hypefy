import { getBlockedIds } from "@hypefy/core/blocked";
import { getFeedExclusions, isQuieted } from "@hypefy/core/feed-quiet";
import { diversify } from "@hypefy/core/feed-rank";
import { placeGhost } from "@hypefy/core/ghost-place";
import { REHYPE_BOOST, shotScore } from "@hypefy/core/shot-reel";
import { jsonRecord } from "@hypefy/core/supabase/typed";
import { rows, tolerate } from "../query";

/**
 * The Shots reel, ranked the way the website's /shots page ranks it.
 *
 * Every step is the page's, in its order: the newest eighty, rehypes from
 * people you follow (ranked by when they rehyped it, with REHYPE_BOOST),
 * one Ghost Shared Shot placed by placeGhost, author affinity from
 * get_affinity, and WATCHED_PENALTY for what shot_views says you have
 * already watched. The scoring itself is @hypefy/core/shot-reel, the same
 * function the page calls.
 *
 * **`removed_at is null` is not an optimisation.** The select policy
 * allows `removed_at is null OR user_id = auth.uid() OR is_admin()`,
 * which is right for an author's own archive and wrong for a feed: a Shot
 * taken down by a moderator was still served into its author's reel, and
 * every removed Shot on Hypefy into an admin's. The web's page says so in
 * its own comment, and leaving the filter out here would reintroduce it
 * on the phone only.
 *
 * The reel itself throws (rows); everything else is enrichment and
 * degrades through tolerate, as on the page: a reel ranked a little worse
 * beats no reel.
 *
 * Blocked authors are also left out here, which the page leaves to the
 * reel's own filter; the result is the same set.
 */

/** The web's window. */
export const SHOT_LIMIT = 80;

/**
 * What a reel needs.
 *
 * `duration_secs`, `trim_start` and `trim_end` are asked for because the
 * player needs to know where a Shot begins and ends — a Shot trimmed on
 * the web plays its untrimmed original otherwise, including whatever was
 * cut off the end.
 *
 * The profile join is named, as the web's is. `shots` also reaches `profiles`
 * through the view shot_watch_stats, so an unnamed join is refused with 300.
 */
export const SHOT_COLUMNS =
  "id, user_id, media_url, poster_url, caption, created_at, hype_count, comment_count, " +
  "save_count, repost_count, share_count, duration_secs, trim_start, trim_end, track, layers, clip_volume, " +
  "hide_hype_count, hide_share_count, allow_rehype, " +
  "profiles!shots_user_id_fkey(id, display_name, username, avatar_hue, avatar_url, is_verified, is_premium, avatar_decoration)";

export type ShotProfile = {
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

export type Shot = {
  id: string;
  user_id: string;
  media_url: string;
  poster_url: string | null;
  caption: string | null;
  created_at: string;
  hype_count: number | null;
  comment_count: number | null;
  save_count: number | null;
  /** How many have rehyped it: the count under the rehype mark. */
  repost_count: number | null;
  duration_secs: number | null;
  trim_start: number | null;
  trim_end: number | null;
  /** The song stored beside the clip, as saved (parseTrack reads it). */
  track?: unknown;
  /** Words and emoji over the clip (0228), read through core shotLayers. */
  layers?: unknown;
  /** How loud the clip plays under its song (0228), read through shotSound. */
  clip_volume?: unknown;
  /** More settings (0231), read through core shotShows. */
  hide_hype_count?: boolean | null;
  hide_share_count?: boolean | null;
  share_count?: number | null;
  allow_rehype?: boolean | null;
  /** Your account has watched it (shot_views). */
  _watched?: boolean;
  /** Came with a later page, so it stays at the foot of the reel (reel.ts). */
  _later?: boolean;
  /** In the reel for a reason other than its date, so pages do not start from it (core reelFrom). */
  _placed?: boolean;
  profiles: ShotProfile | null;
  /** Here because someone you follow rehyped it: who, and when. Rehyping passes the id as via. */
  _rehypedById?: string;
  _rehypedAt?: string;
};

type Builder = PromiseLike<{ data: unknown; error: unknown }> & {
  select(columns: string): Builder;
  eq(column: string, value: string): Builder;
  is(column: string, value: null): Builder;
  order(column: string, options: { ascending: boolean }): Builder;
  limit(count: number): Builder;
  in(column: string, values: string[]): Builder;
  maybeSingle(): PromiseLike<{ data: unknown; error: unknown }>;
};

type Queryable = {
  from(table: string): Builder;
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
};

function one<T>(raw: unknown): T | null {
  if (Array.isArray(raw)) return (raw[0] as T) ?? null;
  return (raw as T) ?? null;
}

export function normaliseShot(raw: Record<string, unknown>): Shot {
  return { ...(raw as unknown as Shot), profiles: one<ShotProfile>(raw.profiles) };
}

/**
 * Where a Shot starts and stops, in seconds.
 *
 * A Shot is trimmed by storing two offsets rather than by cutting the
 * file, so a player that ignores them shows footage the author removed —
 * which on a Shot is often the part they did not want seen.
 *
 * Exported separately so a test can run it: a null trim means the whole
 * clip, a zero start is a real value and not an absent one, and an end
 * past the duration is clamped rather than trusted.
 */
export function trimOf(shot: {
  duration_secs: number | null;
  trim_start: number | null;
  trim_end: number | null;
}): { start: number; end: number | null } {
  const duration = shot.duration_secs ?? null;
  // `?? 0` and not `|| 0`: a stored 0 is a real start, and `||` would
  // treat it the same as absent — which happens to give the same answer
  // here and would not if the default ever changed.
  const start = Math.max(0, shot.trim_start ?? 0);
  const rawEnd = shot.trim_end ?? null;
  if (rawEnd === null) return { start, end: duration };
  const end = duration === null ? rawEnd : Math.min(rawEnd, duration);
  // An end at or before the start is not a trim, it is bad data; play the
  // whole thing rather than nothing.
  return end > start ? { start, end } : { start: 0, end: duration };
}

/** Ranked and spread by author, with a Ghost Share placed. Exported so a test can run it. */
export function rankShots(
  shots: Shot[],
  ctx: {
    blocked: Set<string>;
    hidden: Set<string>;
    /** get_affinity's authors: how much you interact with each. */
    authorAff?: Record<string, number>;
    /** What shot_views says you have watched. */
    watched?: Set<string>;
    /** The Ghost Shared Shot, if one was claimed. */
    ghostId?: string | null;
    now?: number;
  },
): Shot[] {
  const now = ctx.now ?? Date.now();
  const authorAff = ctx.authorAff ?? {};
  const watched = ctx.watched ?? new Set<string>();
  const scored = shots
    .filter(
      (s) =>
        !isQuieted(s, "shot", {
          muted: ctx.blocked,
          posts: new Set(),
          shots: ctx.hidden,
        }),
    )
    .map((s) => {
      const seen = watched.has(s.id);
      const own = shotScore(s, now, authorAff, seen);
      const viaRehype = s._rehypedAt
        ? shotScore({ ...s, created_at: s._rehypedAt }, now, authorAff, seen) + REHYPE_BOOST
        : -Infinity;
      return { s, score: Math.max(own, viaRehype) };
    });
  scored.sort(
    (a, b) =>
      b.score - a.score ||
      new Date(b.s.created_at).getTime() - new Date(a.s.created_at).getTime(),
  );
  /*
   * Spread by author, for the same reason the feed and Discover do it:
   * four Shots from one person yesterday would otherwise be the first
   * four a viewer swipes through, which is not a reel.
   */
  const ranked = diversify(scored.map((x) => x.s));
  return placeGhost(ranked, ctx.ghostId ? ranked.find((s) => s.id === ctx.ghostId) : null);
}

type RehypeRow = { rehyped_at: string; rehyper_id: string; shot: Record<string, unknown> | null };

export async function loadShots(supabase: Queryable, userId: string): Promise<Shot[]> {
  const [shotsRes, affRes, rehypesRes, ghostRes, blocked, quiet] = await Promise.all([
    supabase
      .from("shots")
      .select(SHOT_COLUMNS)
      .is("removed_at", null)
      .order("created_at", { ascending: false })
      .limit(SHOT_LIMIT),
    supabase.rpc("get_affinity", { p_lookback_days: 60 }),
    supabase.rpc("followed_shot_rehypes", { p_limit: 20 }),
    // At most one id; who chose it is never told (core ghost-place).
    supabase.rpc("claim_ghost_share", { p_kind: "shot" }),
    getBlockedIds(supabase as never),
    getFeedExclusions(supabase as never),
  ]);

  for (const id of quiet.muted) blocked.add(id);

  // One entry per Shot: a rehyped Shot already in the window keeps its row
  // (with its song and counts, which the rehype rows lack) and gains the label.
  const byId = new Map<string, Shot>();
  for (const s of rows<Record<string, unknown>>(shotsRes, "shots").map(normaliseShot)) {
    byId.set(s.id, s);
  }
  const rehypes = (tolerate(rehypesRes, "rehypes from people you follow") ?? []) as RehypeRow[];
  // The rehype rows lack the song, the words and the author's settings, so
  // those outside the window are read whole; what could not be is kept as it came.
  const outside = rehypes.flatMap((r) => (r.shot && typeof r.shot.id === "string" && !byId.has(r.shot.id) ? [r.shot.id] : []));
  const whole = new Map<string, Shot>();
  if (outside.length > 0) {
    const got = tolerate(
      await supabase.from("shots").select(SHOT_COLUMNS).in("id", outside).is("removed_at", null),
      "the Shots people you follow rehyped",
    );
    for (const s of ((got ?? []) as Record<string, unknown>[]).map(normaliseShot)) whole.set(s.id, s);
  }
  for (const r of rehypes) {
    if (!r.shot || typeof r.shot.id !== "string") continue;
    byId.set(r.shot.id, {
      ...(byId.get(r.shot.id) ?? { ...normaliseShot(r.shot), ...whole.get(r.shot.id), _placed: true }),
      _rehypedById: r.rehyper_id,
      _rehypedAt: r.rehyped_at,
    });
  }

  const ghostId = (tolerate(ghostRes, "a Ghost Share") as string | null) ?? null;
  // Outside the newest eighty: fetched, so it is scored like the rest.
  if (ghostId && !byId.has(ghostId)) {
    const placed = tolerate(
      await supabase.from("shots").select(SHOT_COLUMNS).eq("id", ghostId).is("removed_at", null).maybeSingle(),
      "the Ghost Shared Shot",
    ) as Record<string, unknown> | null;
    if (placed) byId.set(ghostId, { ...normaliseShot(placed), _placed: true });
  }

  const ids = [...byId.keys()];
  const seenRows =
    ids.length > 0
      ? ((tolerate(
          await supabase.from("shot_views").select("shot_id").eq("viewer_id", userId).in("shot_id", ids),
          "which Shots you have already watched",
        ) ?? []) as { shot_id: string }[])
      : [];

  const watched = new Set(seenRows.map((v) => v.shot_id));
  const affinity = tolerate(affRes, "affinity scores") as { authors?: unknown } | null;

  return rankShots([...byId.values()].map((s) => (watched.has(s.id) ? { ...s, _watched: true } : s)), {
    blocked,
    hidden: quiet.shots,
    authorAff: jsonRecord((affinity?.authors ?? null) as never),
    watched,
    ghostId,
  });
}

/**
 * One Shot by id: the one that was tapped, when the reel does not hold it.
 * Null when it is gone or not yours to see (RLS answers with no row).
 */
export async function loadShot(supabase: Pick<Queryable, "from">, id: string): Promise<Shot | null> {
  const row = tolerate(
    await supabase.from("shots").select(SHOT_COLUMNS).eq("id", id).is("removed_at", null).maybeSingle(),
    "the Shot that was opened",
  ) as Record<string, unknown> | null;
  return row ? { ...normaliseShot(row), _placed: true } : null;
}

/**
 * The reel opened at one Shot, as the web's /shots/<id> opens: that Shot
 * first, the rest in their order after it. An id the reel does not hold
 * leaves the reel as it was; the screen asks for that one (loadShot) first.
 */
export function startAt<T extends { id: string }>(shots: T[], id: string | null | undefined): T[] {
  if (!id) return shots;
  const at = shots.findIndex((s) => s.id === id);
  if (at <= 0) return shots;
  return [shots[at], ...shots.slice(0, at), ...shots.slice(at + 1)];
}

/**
 * How far through its own window (the trim) a Shot is, 0 to 1: the
 * progress line's length. Before the start is 0, past the end is 1, and a
 * window with no length yet (duration unknown) is 0.
 */
export function reelProgress(now: number, start: number, end: number): number {
  if (!(end > start)) return 0;
  return Math.min(1, Math.max(0, (now - start) / (end - start)));
}
