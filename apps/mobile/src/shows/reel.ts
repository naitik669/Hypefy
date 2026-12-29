import { row, rows } from "@hypefy/core/query";
import { openShowReel } from "@hypefy/core/show-open";
import { readLayers, showSong, type ShowLayer } from "@hypefy/core/show-layers";
import type { Track } from "@hypefy/core/track";
import { isGone } from "../own/held";

/**
 * The Shows that play together when one is opened, as the web's
 * /shows/[showId] page reads them: every live Show of that person, oldest
 * first, or every live Show of that shared Show when it was posted into
 * one (the ring draws a collab as one cover, so opening it on one
 * person's reel would make the cover a lie).
 */

/**
 * The web's columns, profiles named by its foreign key: show_views adds a
 * second path between shows and profiles, and a bare embed is refused
 * (PGRST201). trim_start/trim_end carry which part of a clip plays.
 */
export const REEL_COLUMNS =
  "id, user_id, collab_id, media_url, poster_url, trim_start, trim_end, caption, created_at, hype_count, track, layers, profiles!shows_user_id_fkey(display_name, avatar_hue, avatar_url, username)";

export type ReelShow = {
  id: string;
  user_id: string;
  media_url: string;
  poster_url: string | null;
  trim_start: number | null;
  trim_end: number | null;
  caption: string | null;
  created_at: string;
  /** How many hyped it, as it was read; a board item does not say. */
  hype_count?: number;
  /** What was arranged on the picture, read as the web reads it (readLayers). */
  layers: ShowLayer[];
  /** The song it plays: picked with Add sound, or its first music sticker (core showSong). */
  song: Track | null;
  author: { name: string; username: string | null; hue: number; avatarUrl: string | null };
};

type Builder = PromiseLike<{ data: unknown; error: unknown }> & {
  select(columns: string): Builder;
  eq(column: string, value: unknown): Builder;
  gt(column: string, value: unknown): Builder;
  is(column: string, value: null): Builder;
  order(column: string, options: { ascending: boolean }): Builder;
  maybeSingle(): PromiseLike<{ data: unknown; error: unknown }>;
  upsert(
    row: Record<string, unknown>,
    options: { onConflict: string; ignoreDuplicates: boolean },
  ): PromiseLike<{ data: unknown; error: unknown }>;
};

export type ReelClient = { from(table: string): Builder };

function one<T>(raw: T | T[] | null | undefined): T | null {
  if (Array.isArray(raw)) return raw[0] ?? null;
  return raw ?? null;
}

export function toReelShow(raw: Record<string, unknown>): ReelShow {
  const layers = readLayers(raw.layers);
  const p = one(raw.profiles as Record<string, unknown> | Record<string, unknown>[] | null) ?? {};
  return {
    id: String(raw.id),
    user_id: String(raw.user_id),
    media_url: String(raw.media_url ?? ""),
    poster_url: (raw.poster_url as string | null) ?? null,
    trim_start: typeof raw.trim_start === "number" ? raw.trim_start : null,
    trim_end: typeof raw.trim_end === "number" ? raw.trim_end : null,
    caption: (raw.caption as string | null) ?? null,
    created_at: String(raw.created_at ?? ""),
    hype_count: typeof raw.hype_count === "number" ? raw.hype_count : 0,
    layers,
    song: showSong(raw.track, layers),
    author: {
      name: (p.display_name as string) || (p.username as string) || "User",
      username: (p.username as string) ?? null,
      hue: typeof p.avatar_hue === "number" ? p.avatar_hue : 280,
      avatarUrl: (p.avatar_url as string) ?? null,
    },
  };
}

/**
 * The reel and where in it to start, or null when the Show is gone or
 * has expired (the web's "off air" screen). A refused read throws, so it
 * is said rather than shown as an expired Show.
 */
export async function loadReel(
  supabase: ReelClient,
  showId: string,
  now: Date = new Date(),
): Promise<{ shows: ReelShow[]; start: number } | null> {
  const target = await supabase.from("shows").select("id, user_id, collab_id").eq("id", showId).maybeSingle();
  if (target.error) throw new Error(`the Show: ${String((target.error as { message?: string }).message ?? "read failed")}`);
  const t = target.data as { id: string; user_id: string; collab_id: string | null } | null;
  if (!t) return null;

  const reel = supabase
    .from("shows")
    .select(REEL_COLUMNS)
    .gt("expires_at", now.toISOString())
    .order("created_at", { ascending: true });
  const result = await (t.collab_id ? reel.eq("collab_id", t.collab_id) : reel.eq("user_id", t.user_id).is("collab_id", null));
  const shows = rows<Record<string, unknown>>(result, "the Shows in this reel")
    .map(toReelShow)
    .filter((s) => !isGone("show", s.id));
  // An archived or kept Show is not live, so not in that list: it plays
  // alone (core show-open), as the web's page does.
  return openShowReel(shows, showId, async () => {
    const one = row<Record<string, unknown>>(
      await supabase.from("shows").select(REEL_COLUMNS).eq("id", showId).maybeSingle(),
      "the Show",
    );
    return one ? toReelShow(one) : null;
  });
}

/**
 * A view, as the web records one: viewers only (the author's own views are
 * not counted), once per person per Show.
 */
export async function recordView(
  supabase: ReelClient,
  show: { id: string; user_id: string },
  viewerId: string | null,
): Promise<void> {
  if (!viewerId || viewerId === show.user_id) return;
  await supabase
    .from("show_views")
    .upsert({ show_id: show.id, viewer_id: viewerId }, { onConflict: "show_id,viewer_id", ignoreDuplicates: true });
}
