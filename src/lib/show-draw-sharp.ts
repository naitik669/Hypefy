import sharp from "sharp";
import { drawingSvg, type Drawing } from "@hypefy/core/draw-svg";

/**
 * A Show's drawing painted into its photo, on the server: the web's
 * flattenDrawing (src/lib/draw.ts) for a client with no canvas. The
 * drawing comes as SVG (core draw-svg) laid over the photo at the photo's
 * own size, and the result is a JPEG at the web's quality. Server only:
 * sharp is a native module.
 */

/** The web's canvas.toBlob(…, "image/jpeg", 0.92). */
export const DRAWN_QUALITY = 92;
/** Larger than any photo the phone sends (it fits them to UPLOAD_MAX_EDGE first). */
export const DRAW_MAX_EDGE = 4096;

export async function paintDrawing(photo: Uint8Array, drawing: Drawing): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  // Turned upright first, so the frame the strokes were drawn on and the
  // pixels they land on are the same way up — the phone showed it upright.
  const upright = await sharp(photo).rotate().toBuffer({ resolveWithObject: true });
  const { width, height } = upright.info;
  if (width > DRAW_MAX_EDGE || height > DRAW_MAX_EDGE) throw new Error("photo too large");
  const svg = Buffer.from(drawingSvg(drawing, { width, height }));
  const out = await sharp(upright.data)
    .composite([{ input: svg, top: 0, left: 0 }])
    .jpeg({ quality: DRAWN_QUALITY })
    .toBuffer();
  return { bytes: new Uint8Array(out.buffer, out.byteOffset, out.byteLength), width, height };
}
