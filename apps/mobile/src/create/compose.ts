import { clampAR, POST_SHAPES } from "@hypefy/core/post-compose";
import type { Picked } from "./photo-prep";

/**
 * The phone composer's own small decisions, kept where a test can drive
 * them without drawing the screen. The ones the web makes too (the shapes,
 * the clamp, the poll, the topics) come from @hypefy/core; these are the
 * ones only a phone needs.
 */

/** The two pages, as the web's STEPS: build it, then say what it is. */
export const STEPS = [{ label: "New Post" }, { label: "Details" }] as const;

/** The web's caption and body limits (PostComposer slices to these). */
export const MAX_CAPTION = 280;
export const MAX_BODY = 1000;
/** A poll option, as the web's input slices it. */
export const MAX_POLL_OPTION = 60;

/**
 * The part of a photo a fixed shape keeps: the largest rectangle of that
 * proportion, centred.
 *
 * The web opens a cropper and lets the author place the frame. The phone
 * centres it, which is what the web's cropper starts at; placing it by hand
 * is not ported yet (said in app/create/post.tsx).
 */
export function centreCrop(
  width: number,
  height: number,
  ratio: number,
): { originX: number; originY: number; width: number; height: number } {
  if (!(width > 0) || !(height > 0) || !(ratio > 0)) return { originX: 0, originY: 0, width: Math.max(0, width), height: Math.max(0, height) };
  if (width / height > ratio) {
    const w = Math.round(height * ratio);
    return { originX: Math.floor((width - w) / 2), originY: 0, width: w, height };
  }
  const h = Math.round(width / ratio);
  return { originX: 0, originY: Math.floor((height - h) / 2), width, height: h };
}

/**
 * The shape the post is framed and stored in.
 *
 * A fixed shape is itself. Auto is the FIRST photo's own shape, clamped to
 * what posts.aspect_ratio allows: every photo in a post shares one frame in
 * the feed, so the first one sets it, as on the web. Square before any
 * photo is chosen.
 */
export function postAspect(shapeIndex: number, first: Picked | undefined): number {
  const fixed = POST_SHAPES[shapeIndex]?.value ?? null;
  if (fixed !== null) return fixed;
  if (!first || !(first.width > 0) || !(first.height > 0)) return 1;
  return clampAR(first.width / first.height);
}

/** Post is pressable with a photo, a caption or a body, as on the web. */
export function canPost(photos: number, caption: string, body: string): boolean {
  return caption.trim().length > 0 || body.trim().length > 0 || photos > 0;
}

/**
 * Whether leaving would lose something: what could be posted, or a poll with
 * words in it, which nothing can post without a caption but took writing.
 */
export function hasWork(photos: number, caption: string, body: string, poll: readonly string[] | null): boolean {
  return canPost(photos, caption, body) || !!poll?.some((option) => option.trim());
}

/** Said when Back is pressed while something is going up: leaving could lose it. */
export const STILL_SHARING = "Still sharing. Stay here until it's done.";

/** What the leave question says for a Shot or a Show. The web offers a draft; the phone keeps none. */
export const CLIP_LEAVE_COPY = "What you made here is not kept.";

/**
 * The frame the pictures are shown in, in points: as wide as the column,
 * but no taller than 56% of the screen, so a tall photo leaves the shape
 * picker and the strip in view — the web's `maxWidth: 56dvh * aspect`.
 */
export function heroSize(columnWidth: number, screenHeight: number, aspect: number): { width: number; height: number } {
  const width = Math.max(0, Math.min(columnWidth, 0.56 * screenHeight * aspect));
  return { width, height: aspect > 0 ? width / aspect : width };
}

/** "Name · now · 3 pictures", the preview card's first line. */
export function previewLine(name: string, pictures: number): string {
  return `${name} · now${pictures > 0 ? ` · ${pictures} ${pictures === 1 ? "picture" : "pictures"}` : ""}`;
}

/**
 * What the leave sheet says. The web's says the words are kept for next
 * time, because it drafts them; the phone keeps no draft, so it says
 * nothing is kept rather than promise what it does not do.
 */
export function leaveCopy(photos: number): string {
  if (photos <= 0) return "What you wrote is not kept.";
  return `What you wrote is not kept, and neither ${photos === 1 ? "is your photo" : `are your ${photos} photos`}.`;
}

/**
 * A picked photo framed for a shape: as picked under Auto (nothing cut, as
 * the web's Auto), else its centred crop. The cutting is passed in
 * (expo-image-manipulator in the app), so a test drives this.
 */
export async function fitPhoto(
  photo: Picked,
  ratio: number | null,
  crop: (photo: Picked, rect: ReturnType<typeof centreCrop>) => Promise<Picked>,
): Promise<Picked> {
  if (ratio === null) return photo;
  return crop(photo, centreCrop(photo.width, photo.height, ratio));
}
