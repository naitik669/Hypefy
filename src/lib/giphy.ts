/**
 * Asking GIPHY and shaping its answer, for /api/gifs. Kept apart from the
 * route so the rules can be run without a key or the network.
 *
 * Two kinds: GIFs (the GIFs tab) and stickers — GIPHY's cut-out, animated,
 * transparent stickers, which the sticker drawer's GIPHY shelf searches
 * (13 Dec 2026: the "existing app stickers" Naitik asked for, as in his
 * screenshot). Same key, same terms, same "Powered by GIPHY" credit; only
 * the endpoint and the renditions differ. Nothing is copied into our
 * storage: the files stay on GIPHY's CDN, so they cost us no egress.
 */

export type GiphyKind = "gifs" | "stickers";

export const GIPHY_LIMIT = 24;
export const GIPHY_RATING = "pg-13";

/** Anything but "stickers" is a GIF search, so an odd value can't widen it. */
export function readGiphyKind(v: string | null): GiphyKind {
  return v === "stickers" ? "stickers" : "gifs";
}

export function giphyEndpoint(kind: GiphyKind, query: string, key: string): string {
  const q = query.trim();
  const base = `https://api.giphy.com/v1/${kind}`;
  const common = `api_key=${encodeURIComponent(key)}&limit=${GIPHY_LIMIT}&rating=${GIPHY_RATING}`;
  return q
    ? `${base}/search?${common}&q=${encodeURIComponent(q)}&lang=en`
    : `${base}/trending?${common}`;
}

type GiphyImage = { url?: string; webp?: string; width?: string; height?: string };

export type GiphyResult = {
  id: string;
  /** What is sent as the message body. */
  gifUrl: string;
  /** The grid's thumbnail. */
  previewUrl: string;
  width: number;
  height: number;
  /** The size of gifUrl, sent with the message (chat-media-size). */
  sentWidth: number;
  sentHeight: number;
  title: string;
};

const num = (v: unknown) => Number(v) || 0;

/**
 * GIPHY's answer as the pickers need it.
 *
 * A GIF sends downsized_medium, as it always has. A sticker sends the
 * 200px-wide WebP (fixed_width): a sticker is drawn small in a thread, it
 * keeps its transparency in WebP (an animated GIF's edge is a hard
 * one-bit mask), and downsized_medium would be several times the bytes for
 * nothing. Thumbnails are the small WebP for both (fixed-width for a
 * sticker, as the drawer's sticker grid is even columns).
 */
export function shapeGiphy(json: unknown, kind: GiphyKind): GiphyResult[] {
  const data = (json as { data?: unknown } | null)?.data;
  if (!Array.isArray(data)) return [];
  const out: GiphyResult[] = [];
  for (const r of data as Record<string, unknown>[]) {
    const imgs = (r?.images ?? {}) as Record<string, GiphyImage | undefined>;
    const preview =
      kind === "stickers"
        ? imgs.fixed_width_small ?? imgs.fixed_height_small
        : imgs.fixed_height_small ?? imgs.preview_gif ?? imgs.downsized_medium;
    const sent =
      kind === "stickers"
        ? imgs.fixed_width?.webp ? { src: imgs.fixed_width.webp, img: imgs.fixed_width } : { src: imgs.fixed_width?.url ?? imgs.original?.url ?? "", img: imgs.fixed_width?.url ? imgs.fixed_width : imgs.original }
        : { src: imgs.downsized_medium?.url ?? imgs.original?.url ?? "", img: imgs.downsized_medium?.url ? imgs.downsized_medium : imgs.original };
    const previewUrl = preview?.webp ?? preview?.url ?? "";
    if (!sent.src || !previewUrl) continue;
    out.push({
      id: String(r.id ?? ""),
      gifUrl: sent.src,
      previewUrl,
      width: num(preview?.width),
      height: num(preview?.height),
      sentWidth: num(sent.img?.width),
      sentHeight: num(sent.img?.height),
      title: String(r.title ?? ""),
    });
  }
  return out;
}
