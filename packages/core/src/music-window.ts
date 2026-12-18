import { SONG_SPAN } from "@hypefy/core/show-layers";

/**
 * The song window on a Show's music sticker: the sound graph drawn under it
 * and where the part that plays may start. Moved from the web's
 * MusicEditor so the phone's tuner draws the same bars and keeps the same
 * bounds.
 */

/** A sound graph for a song that has none to read: fixed per song, so it does not shuffle. */
export function soundGraph(seed: string, bars: number): number[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  const out: number[] = [];
  for (let i = 0; i < bars; i++) {
    h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
    const wobble = (h % 1000) / 1000;
    out.push(0.25 + 0.75 * Math.abs(Math.sin(i * 0.45) * Math.cos(i * 0.13)) * (0.55 + 0.45 * wobble));
  }
  return out;
}

/** Where a part of `length` seconds may start, kept inside the song. */
export function clampStart(start: number, length: number): number {
  return Math.min(Math.max(0, Math.round(start * 2) / 2), SONG_SPAN - length);
}
