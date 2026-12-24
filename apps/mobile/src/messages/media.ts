import { MEDIA_W, parseChatMediaUrl, readMediaSize, type MediaSize } from "@hypefy/core/chat-media";
import { readGiphySticker, type GiphySticker } from "@hypefy/core/giphy-sticker";
import { readSticker, type Sticker } from "@hypefy/core/stickers";
import { documentOf, type ChatDocument } from "./files";

/**
 * What a chat message draws on the phone besides text, and the signed
 * links its photos need.
 *
 * The web's rules, read from the same core functions: a sticker is the
 * picture alone, tilted; a GIPHY sticker is drawn as a sticker; a GIF or a
 * photo is a rounded box MEDIA_W wide at its own shape. Anything else
 * still says what it is and points to the web (the Bubble's fallback).
 */

export type MessageLike = {
  id: string;
  kind: string | null;
  body: string | null;
  is_unsent: boolean | null;
  metadata?: unknown;
};

export type Drawn =
  | { as: "sticker"; sticker: Sticker }
  | { as: "giphy-sticker"; giphy: GiphySticker }
  | { as: "media"; kind: "gif" | "image"; url: string; size: MediaSize | null }
  | { as: "video"; url: string; size: MediaSize | null }
  | { as: "document"; doc: ChatDocument }
  | null;

/** How a message is drawn, in the web's order: sticker, GIPHY sticker, GIF or photo. */
export function drawnAs(m: MessageLike): Drawn {
  const kind = m.kind ?? "text";
  const unsent = Boolean(m.is_unsent);
  const sticker = readSticker({ kind, is_unsent: unsent, metadata: m.metadata });
  if (sticker) return { as: "sticker", sticker };
  const giphy = readGiphySticker({ kind, body: m.body, is_unsent: unsent, metadata: m.metadata });
  if (giphy) return { as: "giphy-sticker", giphy };
  if ((kind === "gif" || kind === "image") && m.body && !unsent) {
    return {
      as: "media",
      kind,
      url: m.body,
      size: readMediaSize(m.metadata as { w?: unknown; h?: unknown } | null | undefined),
    };
  }
  if (kind === "video" && m.body && !unsent) {
    return { as: "video", url: m.body, size: readMediaSize(m.metadata as { w?: unknown; h?: unknown } | null | undefined) };
  }
  if (kind === "document" && !unsent) {
    const doc = documentOf(m.body);
    if (doc) return { as: "document", doc };
  }
  return null;
}

/**
 * The media box, as numbers: the web's mediaBoxStyle rule.
 *
 * A photo or a video is MEDIA_W wide at its own shape. A GIF is its own width up to
 * MEDIA_W. With no size known yet, the box is MEDIA_W square until the
 * picture says otherwise: React Native cannot size an image from its
 * content the way a browser's <img> does, so the phone measures on load
 * (onLoad) where the web lets the browser do it.
 */
export function mediaBox(kind: "gif" | "image" | "video", size: MediaSize | null): { width: number; height: number } {
  if (!size) return { width: MEDIA_W, height: MEDIA_W };
  const width = kind === "gif" ? Math.min(MEDIA_W, size.w) : MEDIA_W;
  return { width, height: Math.round((width * size.h) / size.w) };
}

/* ── Signed links for chat photos ─────────────────────────────────────── */

/** How long a signed link lives, and how early it is renewed: the web's. */
export const SIGNED_TTL_SECONDS = 60 * 60;
const REFRESH_MARGIN_MS = 5 * 60_000;

export type Signer = {
  storage: {
    from: (bucket: string) => {
      createSignedUrl: (
        path: string,
        expiresIn: number,
      ) => Promise<{ data: { signedUrl: string } | null; error: unknown }>;
    };
  };
};

type Entry = { url: string; expiresAt: number };
const cache = new Map<string, Entry>();

/** For tests. */
export function forgetSignedLinks(): void {
  cache.clear();
}

/**
 * A URL the phone can load for a chat body.
 *
 * Chat photos live in a private bucket (0105): the stored URL opens
 * nothing by itself, so it is exchanged for an hour-long signed link,
 * reused until five minutes before it dies. A GIF's URL is GIPHY's and
 * passes straight through. A refused signing is null: the box stays empty
 * rather than showing a broken picture, and is tried again next time.
 */
export async function chatMediaUrl(client: Signer, url: string, now = Date.now()): Promise<string | null> {
  const parsed = parseChatMediaUrl(url);
  if (!parsed) return url;
  const key = `${parsed.bucket}/${parsed.path}`;
  const hit = cache.get(key);
  if (hit && hit.expiresAt - REFRESH_MARGIN_MS > now) return hit.url;
  const { data, error } = await client.storage.from(parsed.bucket).createSignedUrl(parsed.path, SIGNED_TTL_SECONDS);
  if (error || !data?.signedUrl) {
    console.warn("[chat media] could not sign a link", error);
    return null;
  }
  cache.set(key, { url: data.signedUrl, expiresAt: now + SIGNED_TTL_SECONDS * 1000 });
  return data.signedUrl;
}
