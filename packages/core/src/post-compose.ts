/**
 * The small decisions the post composer makes, kept where they can be tested
 * without drawing the composer.
 */

/** What a post may carry, as the post-images bucket allows it. */
export const POST_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

/**
 * One thing picked in the composer, before any of it is uploaded.
 *
 * Carries its kind because a video takes a different path from here on: no
 * cropper, no re-encode, a poster captured from it, and a different bucket.
 * Duration is measured at pick time because that is the only moment the
 * file is in front of a decoder before the upload commits to it.
 */
export type PostPick = {
  file: File;
  kind: "image" | "video";
  /** Seconds, or null when it could not be measured. */
  duration: number | null;
  /** What it shows, for somebody who cannot see it. Null when unwritten. */
  alt: string | null;
};

const BY_EXTENSION: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

/**
 * The image type of a picked file, falling back to its extension.
 *
 * Some Android galleries hand over a File with an empty type. The composer
 * compared that empty string to the allowed list, so a perfectly good JPEG
 * was turned away as "Only JPEG, PNG, and WebP images are allowed."
 */
export function imageTypeOf(file: { type?: string; name?: string }): string {
  const stated = (file.type ?? "").split(";")[0].trim().toLowerCase();
  if (stated) return stated;
  const ext = (file.name ?? "").split(".").pop()?.toLowerCase() ?? "";
  return BY_EXTENSION[ext] ?? "";
}

export function isAllowedPostImage(file: { type?: string; name?: string }): boolean {
  return (POST_IMAGE_TYPES as readonly string[]).includes(imageTypeOf(file));
}

/**
 * How a photo is stored: its extension and the type it is served with.
 *
 * Every photo used to go up as "<n>.jpg" with content-type image/jpeg. That
 * is true of a cropped photo, which is re-encoded as JPEG. It is not true of
 * one posted in Auto, which is sent exactly as it was picked: a PNG or WebP
 * was stored under a JPEG's name and served as one.
 */
export function postImageUpload(file: { type?: string; name?: string }): { ext: string; contentType: string } {
  const type = imageTypeOf(file);
  if (type === "image/png") return { ext: "png", contentType: type };
  if (type === "image/webp") return { ext: "webp", contentType: type };
  return { ext: "jpg", contentType: "image/jpeg" };
}

/**
 * Where a draft is kept, per account.
 *
 * It was one key for the whole device, so on a phone with two accounts the
 * words half-written on one appeared in the other's composer, ready to post.
 */
export const LEGACY_POST_DRAFT_KEY = "hypefy_post_draft";
export function postDraftKey(userId: string): string {
  return `${LEGACY_POST_DRAFT_KEY}:${userId}`;
}

/** A schedule needs this much room, or it is not really "later". */
const SCHEDULE_MARGIN_MS = 30_000;

/**
 * What a chosen time means at the moment Post is pressed.
 *
 *   none    nothing was chosen: post now
 *   ok      still ahead: schedule it
 *   passed  it was chosen and has since gone by
 *
 * "passed" used to be folded into "none": someone who set a time and then
 * took a while over the caption had the post go out immediately, under a
 * chip that still showed the time they had picked.
 */
export function scheduleState(scheduleAt: string | null, now = Date.now()): "none" | "ok" | "passed" {
  if (!scheduleAt) return "none";
  const at = new Date(scheduleAt).getTime();
  if (Number.isNaN(at)) return "passed";
  return at > now + SCHEDULE_MARGIN_MS ? "ok" : "passed";
}

/**
 * The shapes a post's photos can be framed in. value = width / height;
 * null means "whatever shape the photo already is" (Auto).
 *
 * Moved from the web's PostComposer so the phone's composer offers the same
 * five, in the same order, with the same numbers.
 */
export const POST_SHAPES = [
  { label: "Auto", value: null },
  { label: "1:1", value: 1 },
  { label: "3:4", value: 3 / 4 },
  { label: "4:3", value: 4 / 3 },
  { label: "16:9", value: 16 / 9 },
] as const;

/**
 * A rectangle in the option's real proportion, bounded to 24px.
 *
 * The picker used to be five text chips reading "1:1", "3:4", "16:9" — which
 * names a shape rather than showing one, and asks the reader to translate.
 * Drawing the shape means the control can be understood at a glance and
 * without knowing what the notation means.
 */
export function shapeBox(value: number | null): { width: number; height: number } {
  // Auto has no fixed shape; a square stands in and the dashed border says so.
  const r = value ?? 1;
  const max = 24;
  return r >= 1
    ? { width: max, height: Math.max(6, Math.round(max / r)) }
    : { width: Math.max(6, Math.round(max * r)), height: max };
}

/** Matches the CHECK constraint on posts.aspect_ratio (0035). A panorama or
 *  a very tall screenshot would otherwise be rejected by the insert, or
 *  wreck the feed layout if it were not. */
export const MIN_AR = 0.4;
export const MAX_AR = 3.0;
export const clampAR = (n: number) => Math.min(MAX_AR, Math.max(MIN_AR, n));

/** Blank options are dropped; a poll only ships with 2+ real choices. */
export function cleanPoll(pollOptions: readonly string[] | null): { options: string[] } | null {
  const cleanPollOptions = (pollOptions ?? [])
    .map((o) => o.trim())
    .filter(Boolean);
  return cleanPollOptions.length >= 2
    ? { options: cleanPollOptions.slice(0, 4) }
    : null;
}
