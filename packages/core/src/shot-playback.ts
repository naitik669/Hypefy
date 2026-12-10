/**
 * How a Shot plays: which sound you hear, and which part of the clip loops.
 *
 * The Shots feed has always played a Shot one way: only the window its
 * author trimmed to, and, when it has a song, the song with the clip's own
 * sound off. The caption screen before posting did neither. It looped the
 * whole untrimmed file with the clip's own sound and never played the song,
 * so the one screen called a preview was the one place a Shot never sounded
 * like itself. These are the feed's rules written down once, so the preview
 * can follow them instead of a copy of them.
 *
 * Platform-free on purpose: no DOM, no React. The callers own the <video>.
 */

/** The part of the clip that plays: from `start`, to `end` or the file's end. */
export type PlayWindow = { start: number; end: number | null };

/**
 * How loud a Shot's own sound plays under its song, when it is made now.
 *
 * Adding a song used to silence the clip completely, so a Shot of somebody
 * talking or laughing lost all of it the moment music went on. Half is
 * where both are heard without one burying the other; the person posting
 * can move it, and 0 is still there for a Shot that wants only the song.
 */
export const DEFAULT_CLIP_UNDER_SONG = 0.5;

/** A stored or chosen level, kept inside 0 to 1; anything else is "not set". */
export function readClipVolume(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1 ? v : null;
}

/**
 * What a new Shot stores in clip_volume.
 *
 * Only with a song: without one the clip plays at full and there is nothing
 * to mix, so nothing is written and the insert stays what it was. With one,
 * the level chosen on the caption screen, which is the level that screen
 * played; shotSound reads it back the same way for every viewer.
 */
export function clipVolumeToStore(hasSong: boolean, chosen: unknown): number | null {
  if (!hasSong) return null;
  return readClipVolume(chosen) ?? DEFAULT_CLIP_UNDER_SONG;
}

/**
 * Who is audible, and how loud the clip is.
 *
 * Without a song the clip is heard at full. With a song the song plays and
 * the clip plays at its chosen level (clip_volume, 0228) underneath. A Shot
 * with no level stored is one made before the mix existed, and keeps the
 * rule it was made under: song only, clip silent. The mute control
 * silences both. The feed and the caption screen both play through this,
 * so the person posting hears what everyone else will.
 */
export function shotSound(opts: { hasSong: boolean; muted: boolean; clipVolume?: unknown }): {
  clipMuted: boolean;
  songAudible: boolean;
  clipVolume: number;
} {
  const level = opts.hasSong ? (readClipVolume(opts.clipVolume) ?? 0) : 1;
  return {
    clipMuted: opts.muted || level === 0,
    songAudible: opts.hasSong && !opts.muted,
    clipVolume: level,
  };
}

/**
 * Where to move the playhead to keep it inside the window, or null to leave it.
 *
 * Before the start (a seek, or a file that opened at 0 on a trimmed Shot) it
 * goes to the start; at or past the end it goes back to the start, which is
 * the loop. The quarter-second slack before the start is the feed's: a
 * decoder that lands a frame early must not be yanked back every tick.
 */
export function windowSeek(currentTime: number, win: PlayWindow): number | null {
  if (currentTime < win.start - 0.25) return win.start;
  if (win.end !== null && currentTime >= win.end) return win.start;
  return null;
}
