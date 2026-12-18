import { findSound, type Sound } from "@hypefy/core/sound-lookup";
import { isSoundSaved } from "@hypefy/core/sound-shelf";
import type { Track } from "@hypefy/core/track";
import { soundToParam } from "../create/handoff";

/**
 * One song's page: the web's /sound/[trackId] (src/app/(app)/sound/[trackId]/page.tsx).
 *
 * What used it comes from core's findSound, the web's own lookup, unchanged:
 * row security decides what the person asking may see, exactly as in a feed,
 * and a song nothing visible uses is "gone" (the web's GoneScreen). Added
 * here, as the web's page adds it: whether the sound is in your Library.
 */

export type SoundView = { sound: Sound; saved: boolean };

type Find = (db: never, raw: string) => Promise<Sound | null>;
type Saved = (db: never, userId: string, trackId: string) => Promise<boolean>;

/** Null when nothing you can see uses it. */
export async function loadSoundPage(
  db: unknown,
  viewerId: string,
  raw: string,
  find: Find = findSound as never,
  saved: Saved = isSoundSaved as never,
): Promise<SoundView | null> {
  const sound = await find(db as never, raw);
  if (!sound) return null;
  return { sound, saved: await saved(db as never, viewerId, sound.track.id) };
}

/**
 * Where "Use this sound" goes: the camera on Shot, with the song chosen.
 *
 * The web's composerHrefFor puts only the id in the link and its server
 * looks the song up again. The phone has no server render, and this page
 * already holds the song, so it travels whole as the same param the camera
 * hands on to the Shot editor (create/handoff.ts).
 */
export function composerRouteFor(track: Track): { pathname: "/create"; params: { mode: "shot"; sound: string } } {
  return { pathname: "/create", params: { mode: "shot", sound: soundToParam(track) } };
}

/** The web's toast words, shown in the phone's notice strip. */
export const SOUND_WORDS = {
  added: "Added to Library. It's in the sound picker when you make a Shot.",
  removed: "Removed from your Library",
  failed: "Couldn't update that. Try again.",
  gone: { title: "Nothing here with this sound", text: "Whatever used it was deleted, or isn't yours to see." },
  locked: "This sound can\u2019t be used for new Shots",
} as const;
