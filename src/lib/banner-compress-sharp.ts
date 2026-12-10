import sharp from "sharp";
import type { EncodeWebp, ReadInfo } from "@/lib/banner-compress";

/**
 * The sharp side of banner compression. Server only: sharp is a native
 * module. See src/lib/banner-compress.ts for why this exists.
 */

/** Frame shape of an animated GIF. `pageHeight` is one frame; `pages` is how many. */
export const readGifInfo: ReadInfo = async (gif) => {
  const meta = await sharp(gif, { animated: true, limitInputPixels: false }).metadata();
  if (meta.format !== "gif") throw new Error(`not a gif: ${meta.format}`);
  return {
    width: meta.width ?? 0,
    frameHeight: meta.pageHeight ?? meta.height ?? 0,
    frames: meta.pages ?? 1,
  };
};

/**
 * Every frame, re-encoded as animated WebP. Frame timing and looping are
 * carried over by sharp. effort 4 is the default: measured ~1.9 s for 36
 * frames at 900x300; 6 was not worth doubling that.
 */
export const encodeWebp: EncodeWebp = async (gif, width, quality) => {
  const out = await sharp(gif, { animated: true, limitInputPixels: false })
    .resize({ width, withoutEnlargement: true })
    .webp({ quality, effort: 4 })
    .toBuffer();
  return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
};
