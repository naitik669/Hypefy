/**
 * A voice note and an album in a thread: the web's VoiceMessage and
 * MediaFolder rules, without the drawing (VoiceBubble.tsx, AlbumFolder.tsx),
 * so a Node test can drive them.
 *
 * Before this the phone wrote "Sent a voice — open it on the web" and the
 * same for an album (11 voice notes and 7 albums on live, 21 Dec).
 */

import { barCount, resamplePeaks, STATIC_BARS, voiceWidth } from "@hypefy/core/voice-peaks";
import { readSpeed, writeSpeed, type Speed } from "@hypefy/core/voice-speed";
import { parseAlbum, type Album } from "@hypefy/core/chat-album";
import { DECK } from "@hypefy/core/media-folder";
import type { SharedMedia } from "@hypefy/core/chat-shared";

export type Voice = { url: string; duration?: number; peaks?: number[] };

/**
 * A voice note's body: `{ url, duration, peaks }` as JSON, or (on the oldest
 * notes) the bare URL. The web's inline parse, step for step: the URL falls
 * back to the body, and peaks count only when every one is a number.
 */
export function voiceOf(body: string | null | undefined): Voice | null {
  if (!body) return null;
  let url = body;
  let duration: number | undefined;
  let peaks: number[] | undefined;
  try {
    const p = JSON.parse(body) as { url?: unknown; duration?: unknown; peaks?: unknown };
    url = typeof p.url === "string" ? p.url : body;
    duration = typeof p.duration === "number" ? p.duration : undefined;
    if (Array.isArray(p.peaks) && p.peaks.every((n) => typeof n === "number")) peaks = p.peaks as number[];
  } catch {
    // Not JSON: a bare URL.
  }
  return { url, duration, peaks };
}

/** The bubble's width and bars: as long as the note, its own loudness, else the fallback shape. */
export function voiceShape(duration: number, peaks: number[] | undefined): { width: number; bars: number[] } {
  const width = voiceWidth(duration);
  const count = barCount(width);
  return { width, bars: peaks?.length ? resamplePeaks(peaks, count) : resamplePeaks(STATIC_BARS, count) };
}

/** How many bars are lit for this much played. */
export function litBars(progress: number, bars: number): number {
  return Math.round(progress * bars);
}

/** The time shown: where you are while it plays or is part-played, else its length. */
export function voiceTime(playing: boolean, progress: number, currentTime: number, duration: number): number {
  return playing || progress > 0 ? currentTime : duration;
}

/*
 * The playback speed, shared by every voice note.
 *
 * The web keeps it in localStorage through core's kv. The phone installs no
 * kv store, so readSpeed() answers 1 there and writeSpeed() keeps nothing;
 * this holds the choice for as long as the app is open, so the next note
 * plays at the speed you picked on the last one.
 */
let speed: Speed | null = null;

export function voiceSpeed(): Speed {
  return speed ?? readSpeed();
}

export function setVoiceSpeed(next: Speed): void {
  speed = next;
  writeSpeed(next);
}

/** For tests. */
export function forgetVoiceSpeed(): void {
  speed = null;
}

/** An album's body, or null when it is not one. */
export function albumOf(body: string | null | undefined): Album | null {
  return parseAlbum(body);
}

/**
 * The cards standing out of the folder, back to front, and how many more
 * there are: the web's `items.slice(0, 3).reverse()` with the deck's slots
 * taken from the front, so two photos sit where the web's front two sit.
 */
export function folderDeck(album: Album) {
  const deck = album.items.slice(0, 3).reverse();
  return {
    cards: deck.map((item, i) => ({ item, ...DECK[i + (3 - deck.length)], front: i === deck.length - 1 })),
    hidden: album.items.length - deck.length,
  };
}

/** The album as the viewer pages through it. */
export function albumMedia(messageId: string, senderId: string, at: string, album: Album): SharedMedia[] {
  return album.items.map((item, i) => ({
    id: `${messageId}-${i}`,
    messageId,
    senderId,
    at,
    kind: item.type === "video" ? "video" : "image",
    url: item.url,
  }));
}
