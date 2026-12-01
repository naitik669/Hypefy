import { postPhotoPaths, thumbSize } from "@hypefy/core/post-thumbs";

/**
 * Uploading one post photo, with a small tile copy beside it when one can be
 * made. Why, and what the names mean, is in @hypefy/core/post-thumbs.
 *
 * The bucket and the thumbnail maker are arguments, so what is uploaded,
 * under which name, and what happens when a step fails are tested by
 * calling this rather than by reading it.
 */

export type PhotoBucket = {
  upload(
    path: string,
    body: Blob,
    options: { contentType: string; upsert: boolean },
  ): PromiseLike<{ error: { message: string } | null }>;
  getPublicUrl(path: string): { data: { publicUrl: string } };
};

/** A JPEG tile copy of `file`, or null when there should not be one. May throw. */
export type MakeThumb = (file: Blob) => Promise<Blob | null>;

export type PhotoUploadResult =
  | { ok: true; url: string; paths: string[] }
  | { ok: false; error: { message: string }; paths: string[] };

/**
 * Upload `body` as photo `index` of a post and return the URL to store.
 *
 * The tile copy goes first. Only if it is safely stored does the photo take
 * the marked name that tells readers a copy exists; otherwise the photo goes
 * up under the name photos always had. So a reader can never be sent to a
 * tile copy that is not there. `paths` lists everything stored, including
 * on failure, so the caller can take a half-finished post back out.
 */
export async function uploadPostPhoto({
  bucket,
  userId,
  stamp,
  index,
  body,
  ext,
  contentType,
  makeThumb,
}: {
  bucket: PhotoBucket;
  userId: string;
  stamp: number;
  index: number;
  body: Blob;
  ext: string;
  contentType: string;
  makeThumb: MakeThumb;
}): Promise<PhotoUploadResult> {
  const paths = postPhotoPaths(userId, stamp, index, ext);
  const stored: string[] = [];

  let thumb: Blob | null = null;
  try {
    thumb = await makeThumb(body);
  } catch {
    thumb = null;
  }
  // A copy no smaller than the photo saves nothing and costs a file.
  if (thumb && thumb.size > 0 && thumb.size < body.size) {
    const t = await bucket.upload(paths.thumb, thumb, { contentType: "image/jpeg", upsert: false });
    if (!t.error) stored.push(paths.thumb);
  }

  const name = stored.length > 0 ? paths.full : paths.plain;
  const f = await bucket.upload(name, body, { contentType, upsert: false });
  if (f.error) return { ok: false, error: f.error, paths: stored };
  stored.push(name);
  return { ok: true, url: bucket.getPublicUrl(name).data.publicUrl, paths: stored };
}

/** Canvas can only be trusted to write these back out as a JPEG without losing anything that matters. */
const THUMBABLE = ["image/jpeg", "image/webp"];

/**
 * The browser's tile copy: short edge down to 480px, JPEG at 0.8.
 *
 * Null for a PNG (a transparent one would come out on black) and for a photo
 * already small enough that a copy is pointless.
 */
export async function thumbInCanvas(file: Blob): Promise<Blob | null> {
  if (!THUMBABLE.includes(file.type)) return null;
  if (typeof document === "undefined" || typeof createImageBitmap !== "function") return null;
  const bitmap = await createImageBitmap(file);
  try {
    const { width, height } = thumbSize(bitmap.width, bitmap.height);
    if (width === 0 || height === 0) return null;
    if (width === bitmap.width && height === bitmap.height) return null;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, width, height);
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8));
  } finally {
    bitmap.close?.();
  }
}
