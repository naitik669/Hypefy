import type { SupabaseClient } from "@supabase/supabase-js";
import { originalShotId, parseTrack, type Track } from "@hypefy/core/track";

/**
 * Sounds you kept, and sounds being used: what the song picker offers
 * before you have typed anything, and what a sound's Save button writes.
 * See 0127.
 */

type Db = Pick<SupabaseClient, "from" | "rpc">;

export type SoundShelf = { saved: Track[]; trending: Track[] };
export const EMPTY_SHELF: SoundShelf = { saved: [], trending: [] };

/** How many of each the picker lists. */
export const SHELF_SAVED = 30;
export const SHELF_TRENDING = 12;

function tracks(rows: unknown, key: string): Track[] {
  if (!Array.isArray(rows)) return [];
  const seen = new Set<string>();
  return rows.flatMap((r) => {
    const t = parseTrack((r as Record<string, unknown> | null)?.[key]);
    if (!t || seen.has(t.id)) return [];
    seen.add(t.id);
    return [t];
  });
}

/**
 * The picker's shelf. Either half failing leaves that half empty; the picker
 * still searches.
 */
export async function loadSoundShelf(supabase: Db, userId: string | null): Promise<SoundShelf> {
  const [saved, trending] = await Promise.all([
    userId
      ? supabase
          .from("saved_sounds")
          .select("track")
          .eq("user_id", userId)
          .order("created_at", { ascending: false })
          .limit(SHELF_SAVED)
      : Promise.resolve({ data: [] }),
    supabase.rpc("trending_sounds", { p_limit: SHELF_TRENDING }),
  ]);
  const mine = tracks(saved.data, "track");
  const kept = new Set(mine.map((t) => t.id));
  return {
    saved: mine,
    // Something already on your shelf is not news.
    trending: tracks(trending.data, "track").filter((t) => !kept.has(t.id)),
  };
}

export async function isSoundSaved(supabase: Db, userId: string, trackId: string): Promise<boolean> {
  const { data } = await supabase
    .from("saved_sounds")
    .select("track_id")
    .eq("user_id", userId)
    .eq("track_id", trackId)
    .maybeSingle();
  return !!data;
}

/** Keep a sound. The snippet start is left out: it was one Shot's choice. */
export async function saveSound(supabase: Db, userId: string, track: Track): Promise<boolean> {
  const { start: _start, ...kept } = track;
  void _start;
  const { error } = await supabase
    .from("saved_sounds")
    .upsert({ user_id: userId, track_id: track.id, track: kept }, { onConflict: "user_id,track_id" });
  return !error;
}

export async function unsaveSound(supabase: Db, userId: string, trackId: string): Promise<boolean> {
  const { error } = await supabase.from("saved_sounds").delete().eq("user_id", userId).eq("track_id", trackId);
  return !error;
}

/**
 * What a sound's bookmark should show, from somewhere that is not the
 * sound's own page: true or false when it may be kept, and undefined when
 * it may not, so the bookmark is not drawn at all.
 *
 * The sound page decides the same thing with `canUse` (see sound-lookup): a
 * song may always be kept; original audio only while its Shot is still there
 * and its author's account is public. A reel cannot know that from the row
 * it already has, so this asks — and only for original audio, which is the
 * only kind that can be refused.
 */
export async function soundSaveState(supabase: Db, userId: string, track: Track): Promise<boolean | undefined> {
  const source = originalShotId(track.id);
  if (source) {
    const { data, error } = await supabase
      .from("shots")
      .select("profiles!shots_user_id_fkey(is_private)")
      .eq("id", source)
      .is("removed_at", null)
      .maybeSingle();
    if (error || !data) return undefined;
    const p = (data as { profiles: { is_private?: boolean | null } | { is_private?: boolean | null }[] | null }).profiles;
    const owner = Array.isArray(p) ? p[0] : p;
    if (!owner || owner.is_private) return undefined;
  }
  // Not isSoundSaved: that reads a failed request as "not saved", and a
  // bookmark drawn empty over a sound you did keep invites a second save.
  // A failure here draws no bookmark instead.
  const { data, error } = await supabase
    .from("saved_sounds")
    .select("track_id")
    .eq("user_id", userId)
    .eq("track_id", track.id)
    .maybeSingle();
  if (error) return undefined;
  return !!data;
}
