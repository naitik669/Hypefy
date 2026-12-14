/**
 * Chat photos, videos and GIFs: the arithmetic both clients share.
 *
 * Moved from src/lib/chat-media-size.ts and src/lib/chat-media-url.ts so
 * the phone draws a chat's media by the same rules as the web. No DOM, no
 * fetching: the web keeps measuring files and signing links in its own
 * files, and the phone signs in apps/mobile/src/messages/media-url.ts.
 */

/** Width of a photo or video in the thread. */
export const MEDIA_W = 280;

export type MediaSize = { w: number; h: number };

/** The bounds send_message clamps to; anything outside is not a size. */
const MAX_SIDE = 10000;

function side(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) && v >= 1 && v <= MAX_SIDE ? Math.floor(v) : null;
}

/** The size a message carries, or null when it carries none that is usable. */
export function readMediaSize(meta: { w?: unknown; h?: unknown } | null | undefined): MediaSize | null {
  const w = side(meta?.w);
  const h = side(meta?.h);
  return w && h ? { w, h } : null;
}

/** What send_message is given: the size when there is one, else nothing. */
export function sizeMeta(size: MediaSize | null | undefined): { w: number; h: number } | Record<string, never> {
  const s = readMediaSize(size);
  return s ? { w: s.w, h: s.h } : {};
}

export type ChatMediaBucket = "chat-media" | "voice-notes";

const PUBLIC_URL = /\/storage\/v1\/object\/public\/(chat-media|voice-notes)\/([^?#]+)/;

/** Where in storage a chat-media URL points, or null for anything else. */
export function parseChatMediaUrl(url: string): { bucket: ChatMediaBucket; path: string } | null {
  const m = PUBLIC_URL.exec(url);
  if (!m) return null;
  try {
    return { bucket: m[1] as ChatMediaBucket, path: decodeURIComponent(m[2]) };
  } catch {
    return null;
  }
}

/** Is this a URL that needs signing before it can be shown? */
export function needsSigning(url: string | null | undefined): boolean {
  return !!url && parseChatMediaUrl(url) !== null;
}
