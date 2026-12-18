import { parseTrack, type Track } from "@hypefy/core/track";
import { shotSound } from "@hypefy/core/shot-playback";

/**
 * A Shot's sound on the phone, as the web's reel and feed card play it
 * (ReelsFeed's ReelCard, feed/ShotFeedCard).
 *
 * A Shot's song is stored beside the clip, not mixed into it, so whoever
 * plays the Shot plays the song too: for as long as it is the Shot on
 * screen, playing, and not muted. Underneath it the clip plays at the
 * level its author chose (clip_volume), read through the same shotSound
 * rule the web uses, so a Shot sounds the same on both.
 *
 * No React and no native module here, so the tests drive it. The screens
 * hand `song` to preview.claim and the two clip values to the video player.
 */

export type ShotMix = {
  /** The song to claim now, or null to hold none. */
  song: Track | null;
  clipMuted: boolean;
  clipVolume: number;
};

export function shotMix(
  shot: { track?: unknown; clip_volume?: unknown },
  now: { onScreen: boolean; playing: boolean; muted: boolean },
): ShotMix {
  const track = parseTrack(shot.track);
  const sound = shotSound({ hasSong: !!track, muted: now.muted, clipVolume: shot.clip_volume });
  return {
    song: track && sound.songAudible && now.onScreen && now.playing ? track : null,
    clipMuted: sound.clipMuted,
    clipVolume: sound.clipVolume,
  };
}

/**
 * The editor's Clip sound slider after a drag of `dx` points across a bar
 * `width` wide, from `from`: the web's range input, 0 to 100 in steps of 5,
 * kept as 0 to 1.
 */
export function mixAfterDrag(from: number, dx: number, width: number): number {
  if (!(width > 0)) return from;
  const raw = from + dx / width;
  const stepped = Math.round(Math.min(1, Math.max(0, raw)) * 20) / 20;
  return stepped;
}
