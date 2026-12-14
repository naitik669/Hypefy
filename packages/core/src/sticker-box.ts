/**
 * How big a sticker is drawn, shared by both clients.
 *
 * Moved from src/components/stickers/StickerImage.tsx so the phone draws
 * a sticker in the same box as the web.
 */

/** The box a sticker is drawn in, in the thread (D2 B). */
export const STICKER_BOX = { width: 132, height: 150 } as const;

/** The size a sticker is drawn at inside a box, keeping its shape. */
export function fitInBox(s: { width: number; height: number }, box: { width: number; height: number }) {
  const k = Math.min(box.width / s.width, box.height / s.height);
  return { width: Math.round(s.width * k), height: Math.round(s.height * k) };
}
