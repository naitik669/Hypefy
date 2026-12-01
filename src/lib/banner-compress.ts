/**
 * Shrinking an animated GIF banner by re-encoding it as animated WebP.
 *
 * Why. Premium members may set an animated banner up to 8 MB, and on 1 Dec
 * 2026 two of them were 4.7 MB each: 13 MB of Supabase egress in one day from
 * ten profile views, 6% of everything served, on a free tier of 5 GB a month.
 * Naitik chose to keep the 8 MB allowance and compress on upload rather than
 * cut what Premium offers.
 *
 * Why WebP and not a smaller GIF. Measured on a 7.06 MB photographic GIF
 * (900x300, 36 frames): re-encoding as GIF with 128 colours gave 6.35 MB,
 * animated WebP gave 0.92 MB at quality 75 with the same frames and timing,
 * and looked at least as good side by side (WebP has no dither noise). GIF is
 * limited by its format, so no GIF setting closes that gap.
 *
 * Why on the server. No browser can encode animated WebP natively, and
 * Safari cannot even encode a still WebP from a canvas, so this runs in a
 * route with sharp (already used server-side by moderation). The original
 * GIF goes to storage first, as before, because 8 MB is over Vercel's 4.5 MB
 * request body limit; the route reads it back from there.
 *
 * The encoder is an argument, so the ladder and every refusal are tested by
 * calling this. The sharp encoder itself is tested on a real GIF too.
 */

/** What a banner should come in under. 1.5 MB is a third of the 4.7 MB banners measured, with room for big ones. */
export const BANNER_BYTE_BUDGET = 1_500_000;

/** Banners never render wider than this on a 3x phone or a desktop column. */
export const BANNER_MAX_WIDTH = 1200;

/** Tried in order until one fits the budget. 75 looked indistinguishable from the GIF; 45 is the floor before it smears. */
export const BANNER_QUALITY_LADDER = [75, 60, 45] as const;

/**
 * Decoded size, in pixels across every frame, beyond which we do not try.
 * sharp holds every frame of an animation at once: 150M pixels is ~600 MB of
 * RGBA, which a serverless function can still hold. Past it the GIF stays as
 * it was uploaded, which is how every banner worked before this.
 */
export const BANNER_MAX_TOTAL_PIXELS = 150_000_000;

export type GifInfo = { width: number; frameHeight: number; frames: number };

/** Reads the animation's shape. Throws on anything it cannot decode. */
export type ReadInfo = (gif: Uint8Array) => Promise<GifInfo>;

/** Encodes `gif` as animated WebP `width` pixels wide at `quality`. */
export type EncodeWebp = (gif: Uint8Array, width: number, quality: number) => Promise<Uint8Array>;

export type CompressResult =
  | { ok: true; webp: Uint8Array; quality: number; width: number }
  | { ok: false; reason: "unreadable" | "too_large_to_decode" | "no_saving" };

/** The width to encode at: the GIF's own, or the cap if it is wider. Never scales up. */
export function targetWidth(width: number): number {
  return Math.max(1, Math.min(Math.round(width), BANNER_MAX_WIDTH));
}

/**
 * The WebP to store instead of `gif`, or why there is none.
 *
 * Walks the quality ladder and stops at the first result under the budget.
 * If none is under it, the smallest one still wins as long as it is smaller
 * than the GIF: a 2 MB banner is better than an 8 MB one. If even that is
 * not smaller, there is no point and the GIF stays.
 */
export async function compressBanner(
  gif: Uint8Array,
  readInfo: ReadInfo,
  encode: EncodeWebp,
): Promise<CompressResult> {
  let info: GifInfo;
  try {
    info = await readInfo(gif);
  } catch {
    return { ok: false, reason: "unreadable" };
  }
  if (!(info.width > 0) || !(info.frameHeight > 0) || !(info.frames > 0)) {
    return { ok: false, reason: "unreadable" };
  }
  if (info.width * info.frameHeight * info.frames > BANNER_MAX_TOTAL_PIXELS) {
    return { ok: false, reason: "too_large_to_decode" };
  }

  const width = targetWidth(info.width);
  let best: { webp: Uint8Array; quality: number } | null = null;
  for (const quality of BANNER_QUALITY_LADDER) {
    const webp = await encode(gif, width, quality);
    if (!best || webp.byteLength < best.webp.byteLength) best = { webp, quality };
    if (webp.byteLength <= BANNER_BYTE_BUDGET) break;
  }
  if (!best || best.webp.byteLength >= gif.byteLength) return { ok: false, reason: "no_saving" };
  return { ok: true, webp: best.webp, quality: best.quality, width };
}

/** A banner GIF this user may have compressed: their own folder, the name the edit form gives it. */
export function ownBannerGif(userId: string, path: unknown): path is string {
  if (typeof path !== "string") return false;
  const m = /^([0-9a-f-]{36})\/banner-(\d{10,16})\.gif$/i.exec(path);
  return !!m && m[1].toLowerCase() === userId.toLowerCase();
}

/**
 * Where the WebP goes: beside the GIF, same stamp, so it is still new every
 * upload. It keeps ".gif" in its name on purpose: the profile shows an
 * animated banner only while its owner is Premium, and that check
 * (isGifBanner in @hypefy/core/profile) goes by the name. A plain ".webp"
 * would let a lapsed member's animated banner keep playing.
 */
export function webpPathFor(gifPath: string): string {
  return gifPath.replace(/\.gif$/i, ".gif.webp");
}
