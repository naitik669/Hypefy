import { sizeMeta } from "@hypefy/core/chat-media";
import { gifsQueryPath } from "@hypefy/core/gif-search";
import { distribute } from "@hypefy/core/masonry";
import type { Result, StickerClient } from "./store";

/**
 * The GIFs tab on the phone: asking the site's /api/gifs, and sending one.
 *
 * The phone asks the same route the web's GifPicker does, so GIPHY's key
 * stays on the server. It has no cookie the site can read, so it proves who
 * it is with its access token, as it does for account deletion; the route
 * (guardApi) takes `Authorization: Bearer` and the invite gate lists it as
 * open (tests/gifs-from-phone.test.ts).
 *
 * The transport is passed in, so a test drives the whole request.
 */

/** One result, as /api/gifs shapes it (src/lib/giphy.ts shapeGiphy). */
export type PhoneGif = {
  id: string;
  /** What is sent as the message body. */
  gifUrl: string;
  /** The grid's thumbnail. */
  previewUrl: string;
  width: number;
  height: number;
  /** The size of gifUrl, sent with the message so its bubble holds its space. */
  sentWidth: number;
  sentHeight: number;
  title: string;
};

/** The web picker's three outcomes, which it words differently. */
export type GifPage = { gifs: PhoneGif[]; keyMissing: boolean; failed: boolean };

export type GifFetch = (
  url: string,
  init: { headers: Record<string, string> },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

const FAILED: GifPage = { gifs: [], keyMissing: false, failed: true };

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
const https = (v: unknown): v is string => typeof v === "string" && v.startsWith("https://");

/** Only well-formed results: a body we would send must be an https URL. */
export function readGifs(json: unknown): PhoneGif[] {
  const list = (json as { gifs?: unknown } | null)?.gifs;
  if (!Array.isArray(list)) return [];
  const out: PhoneGif[] = [];
  for (const g of list as Record<string, unknown>[]) {
    if (!g || typeof g.id !== "string" || !https(g.gifUrl) || !https(g.previewUrl)) continue;
    out.push({
      id: g.id,
      gifUrl: g.gifUrl,
      previewUrl: g.previewUrl,
      width: num(g.width),
      height: num(g.height),
      sentWidth: num(g.sentWidth),
      sentHeight: num(g.sentHeight),
      title: typeof g.title === "string" ? g.title : "",
    });
  }
  return out;
}

/**
 * Trending when the query is blank, else a search. Without a session there
 * is nothing to prove, so it fails without asking; the route would 401.
 */
export async function searchGifs(args: {
  fetch: GifFetch;
  origin: string;
  token: string | null;
  query: string;
}): Promise<GifPage> {
  if (!args.token) return FAILED;
  try {
    const res = await args.fetch(`${args.origin}${gifsQueryPath(args.query)}`, {
      headers: { authorization: `Bearer ${args.token}` },
    });
    // 503 is the one actionable case: the key is not configured.
    if (res.status === 503) return { gifs: [], keyMissing: true, failed: false };
    // Anything else (GIPHY down, rate limited, session expired) is "not
    // loading", never an empty search, as on the web.
    if (!res.ok) return FAILED;
    return { gifs: readGifs(await res.json()), keyMissing: false, failed: false };
  } catch {
    return FAILED;
  }
}

/** Sent as the web's sendGif sends it: kind "gif", its URL, and its size. */
export async function sendGifTo(client: StickerClient, conversationId: string, gif: PhoneGif): Promise<Result<null>> {
  const { data, error } = await client.rpc("send_message", {
    p_conversation_id: conversationId,
    p_body: gif.gifUrl,
    p_kind: "gif",
    p_metadata: sizeMeta(gif.sentWidth && gif.sentHeight ? { w: gif.sentWidth, h: gif.sentHeight } : null),
  });
  if (error || !data) return { ok: false, error: "Couldn't send GIF." };
  return { ok: true, value: null };
}

/**
 * The web's grid is three CSS columns. React Native has no CSS columns, so
 * the phone places each GIF in the shortest column (core masonry), by its
 * known shape so nothing moves as pictures arrive. Platform-forced: the
 * columns hold the same pictures at the same widths; only which column a
 * given GIF lands in can differ.
 */
export const GIF_COLUMNS = 3;
export function gifColumns(gifs: PhoneGif[]): PhoneGif[][] {
  return distribute(gifs, GIF_COLUMNS, (g) => (g.width && g.height ? g.height / g.width : 1));
}
