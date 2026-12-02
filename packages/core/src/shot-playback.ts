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
 * Who is audible.
 *
 * With a song, the song plays and the clip is silent; without one, the clip
 * is heard. The mute control silences both. This is the rule the feed's
 * player applies with `muted={muted || !!track}` beside a song it plays only
 * while not muted.
 */
export function shotSound(opts: { hasSong: boolean; muted: boolean }): {
  clipMuted: boolean;
  songAudible: boolean;
} {
  return {
    clipMuted: opts.muted || opts.hasSong,
    songAudible: opts.hasSong && !opts.muted,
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
