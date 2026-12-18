import { clampStart } from "@hypefy/core/music-window";
import { SONG_SPAN, type MusicPayload } from "@hypefy/core/show-layers";
import { parseTrack, type Track } from "@hypefy/core/track";

/**
 * The finger on a Show song's sound graph: the web MusicEditor's
 * onStripDown, as arithmetic on positions along the strip, so the phone's
 * PanResponder only has to feed it numbers.
 */

/**
 * Where in the window the finger holds it. A press inside the window keeps
 * it where it was grabbed; a press outside centres the window there.
 */
export function grabOffset(x: number, start: number, length: number, width: number): number {
  const perSecond = width / SONG_SPAN;
  const grabbed = x - start * perSecond;
  return grabbed >= 0 && grabbed <= length * perSecond ? grabbed : (length * perSecond) / 2;
}

/** The part's start with the finger at x, kept inside the song. */
export function startAt(x: number, offset: number, length: number, width: number): number {
  return clampStart((x - offset) / (width / SONG_SPAN), length);
}

/** A sticker's song as the player takes it: the part that plays, from where (web MusicEditor `track`). */
export function tunedTrack(music: MusicPayload): Track | null {
  const length = music.length ?? 15;
  return parseTrack({ ...music, artwork: music.artwork ?? "", preview: music.preview ?? "", start: clampStart(music.start ?? 0, length), length });
}

/** What a picked song puts on the sticker (web ShowEditor's TrackPicker onSelect). */
export function songPayload(track: Track): MusicPayload {
  return {
    id: track.id,
    title: track.title,
    artist: track.artist,
    artwork: track.artwork || null,
    preview: track.preview || null,
    ...(track.uri ? { uri: track.uri } : {}),
    ...(track.start ? { start: track.start } : {}),
    length: 15,
  };
}
