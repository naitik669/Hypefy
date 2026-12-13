/**
 * A GIPHY sticker in a conversation (13 Dec 2026).
 *
 * It travels as a "gif" message — the body is GIPHY's file URL, as a GIF's
 * is — with `giphy_sticker: true` in its metadata, so it needs no new
 * message kind and no migration, and an older client still shows it (as a
 * GIF). A thread draws it like a sticker: no bubble, no GIF badge, tilted.
 *
 * Only a URL on GIPHY's own media hosts is drawn that way. The flag is
 * written by the sender's client, so anything else that claims it is drawn
 * as the plain GIF bubble it would have been.
 */

export type GiphySticker = { url: string; w: number | null; h: number | null };

/** GIPHY's media hosts: media.giphy.com and media0-4.giphy.com. */
export function isGiphyMediaUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && /^media\d?\.giphy\.com$/.test(u.hostname);
  } catch {
    return false;
  }
}

const size = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 1 ? Math.round(v) : null);

export function readGiphySticker(m: {
  kind: string;
  body?: string | null;
  is_unsent?: boolean;
  metadata?: unknown;
}): GiphySticker | null {
  if (m.kind !== "gif" || m.is_unsent || !m.body) return null;
  const meta = m.metadata as Record<string, unknown> | null | undefined;
  if (!meta || meta.giphy_sticker !== true) return null;
  if (!isGiphyMediaUrl(m.body)) return null;
  return { url: m.body, w: size(meta.w), h: size(meta.h) };
}

/** The metadata a GIPHY sticker is sent with, beside its size. */
export const GIPHY_STICKER_META = { giphy_sticker: true } as const;
