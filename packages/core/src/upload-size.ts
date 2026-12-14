/**
 * The size a post photo is uploaded at, shared by the website's canvas
 * shrink (src/lib/post-image.ts) and the Expo app's image-manipulator one,
 * so a photo posted from either is the same size in the bucket.
 */

/** The longest edge we upload. Beyond this a phone screen cannot show the difference. */
export const UPLOAD_MAX_EDGE = 2048;

/** JPEG/WebP quality for the re-encode. Matches capturePoster's 0.82. */
export const UPLOAD_QUALITY = 0.82;

/**
 * The size a `width`x`height` image becomes inside a `maxEdge` box.
 *
 * Pure, so the arithmetic is tested rather than eyeballed through a canvas.
 * Never scales up: an image already inside the box is returned as it is.
 */
export function fitWithin(
  width: number,
  height: number,
  maxEdge: number = UPLOAD_MAX_EDGE,
): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) return { width: 0, height: 0 };
  const longest = Math.max(width, height);
  if (longest <= maxEdge) return { width: Math.round(width), height: Math.round(height) };
  const scale = maxEdge / longest;
  // Floored at 1: a very long, very thin image must not round to zero, which
  // is a canvas of no area and an empty blob.
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}
