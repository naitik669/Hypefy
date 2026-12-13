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

/* ── Kept GIPHY stickers (0238) ─────────────────────────────────────────── */

/** A kept GIPHY sticker's path in public.stickers, as 0238 allows it. */
export const GIPHY_PATH = /^giphy\/([A-Za-z0-9]{1,64})\/([a-z0-9_]{1,32}\.(?:webp|gif))$/;

export function isGiphyPath(path: string): boolean {
  return GIPHY_PATH.test(path);
}

/**
 * Which GIPHY sticker and file a GIPHY media URL is, for keeping it.
 *
 * GIPHY's URLs end /media/<id>/<file>, sometimes with a "v1.…" segment in
 * between and a query after; only the id and the file name are kept.
 */
export function giphyKeyFromUrl(url: string): { id: string; file: string } | null {
  if (!isGiphyMediaUrl(url)) return null;
  const parts = new URL(url).pathname.split("/").filter(Boolean);
  if (parts[0] !== "media" || parts.length < 3) return null;
  const file = parts[parts.length - 1];
  const id = parts[parts.length - 2];
  return GIPHY_PATH.test(`giphy/${id}/${file}`) ? { id, file } : null;
}

/** The file of a kept GIPHY sticker, on GIPHY's CDN, or null if the path isn't one. */
export function giphyPathUrl(path: string): string | null {
  const m = GIPHY_PATH.exec(path);
  return m ? `https://media.giphy.com/media/${m[1]}/${m[2]}` : null;
}
