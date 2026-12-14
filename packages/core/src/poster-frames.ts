/**
 * Shot and Show media limits, and how a poster frame is chosen: the parts of
 * src/lib/video-poster.ts that need no browser, so the phone uses the same.
 */

/**
 * Matches the shot-media bucket ceiling exactly.
 *
 * This used to be 60 while the bucket allowed 50, so a 55 MB clip passed
 * client validation and then failed at upload with a raw Supabase error.
 */
export const MAX_SHOT_MB = 50;

/**
 * The show-media bucket is half the size of shot-media, and this file is used
 * by both paths.
 *
 * ShotPreview applied MAX_SHOT_MB to Shows as well, so a 40 MB Show passed
 * client validation and was then rejected by a 25 MB bucket — the same drift
 * the comment above describes, repeated one level down.
 */
export const MAX_SHOW_MB = 25;


export const POSTER_WIDTH = 720;

/**
 * Is this frame simply black?
 *
 * The first frames of a phone recording usually are, and a seek that lands
 * before the decoder has caught up gives one too — which is how a Shot ends
 * up with a poster that looks like no poster at all. Sampled on a grid rather
 * than every pixel: a hundred points say as much as a hundred thousand, and
 * cost nothing. Exported for tests.
 */
export function isBlankFrame(
  data: { data: Uint8ClampedArray | number[]; width: number; height: number },
  threshold = 10,
): boolean {
  const { width, height } = data;
  if (!width || !height) return true;
  const stepX = Math.max(1, Math.floor(width / 10));
  const stepY = Math.max(1, Math.floor(height / 10));
  for (let y = 0; y < height; y += stepY) {
    for (let x = 0; x < width; x += stepX) {
      const i = (y * width + x) * 4;
      // Any pixel with some light in it means the frame is a picture.
      if (data.data[i] > threshold || data.data[i + 1] > threshold || data.data[i + 2] > threshold) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Where to look for a frame worth keeping, in order.
 *
 * A chosen cover time is tried first and is the answer when it has anything
 * in it. Past that the opening second of a recording is often black — a lens
 * waking up, a fade in — so the fallbacks walk further in rather than giving
 * up on the first dark frame. Exported for tests.
 */
export function posterTimes(duration: number, at?: number | null): number[] {
  const usable = Number.isFinite(duration) && duration > 0;
  // Clamped to the end only when there is an end to clamp to: a clip whose
  // duration is unknown — what a MediaRecorder webm reports until it is
  // remuxed — would otherwise turn every time into NaN, and seeking to NaN
  // is how a recorded Shot ended up with no poster at all.
  const safe = (t: number) =>
    usable ? Math.min(Math.max(t, 0), duration - 0.05) : Math.max(t, 0);
  const chosen = at != null && Number.isFinite(at) ? [safe(at)] : [];
  if (!usable) return chosen.length ? chosen : [0.5];
  const spread = [0.5, duration * 0.25, duration * 0.5, duration * 0.75].map(safe);
  // The chosen frame first, then the spread, each time only once.
  return [...new Set([...chosen, ...spread])];
}
