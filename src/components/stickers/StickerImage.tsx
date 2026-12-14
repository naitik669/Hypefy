"use client";

import { stickerUrl, type Sticker } from "@hypefy/core/stickers";

import { STICKER_BOX, fitInBox } from "@hypefy/core/sticker-box";

export { STICKER_BOX, fitInBox };

/**
 * The outline for a "stroke" sticker: four hard white offsets, no blur.
 *
 * It reads as the edge of a die-cut sticker, not as a shadow — there are
 * no drop shadows on stickers anywhere (Naitik, 27 Nov), and a blurred
 * offset would be one.
 */
export const STROKE_FILTER =
  "drop-shadow(3px 0 0 #fff) drop-shadow(-3px 0 0 #fff) drop-shadow(0 3px 0 #fff) drop-shadow(0 -3px 0 #fff)";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";

/**
 * One sticker, drawn as a picture with no bubble around it.
 *
 * `tilt` is degrees; the thread passes stickerTilt(message id) so a sticker
 * always sits the same way. The drawer passes nothing, so tiles stay level.
 */
export function StickerImage({
  sticker,
  box = STICKER_BOX,
  tilt = 0,
  className = "",
}: {
  sticker: Sticker;
  box?: { width: number; height: number };
  tilt?: number;
  className?: string;
}) {
  const size = fitInBox(sticker, box);
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a public bucket file at its own size; next/image would re-encode it and lose nothing worth the round trip
    <img
      src={stickerUrl(SUPABASE_URL, sticker.path)}
      alt="Sticker"
      width={size.width}
      height={size.height}
      loading="lazy"
      decoding="async"
      draggable={false}
      className={`block select-none object-contain ${className}`}
      style={{
        width: size.width,
        height: size.height,
        transform: tilt ? `rotate(${tilt}deg)` : undefined,
        filter: sticker.edge === "stroke" ? STROKE_FILTER : undefined,
      }}
    />
  );
}
