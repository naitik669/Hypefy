import { UPLOAD_MAX_EDGE, UPLOAD_QUALITY, fitWithin } from "@hypefy/core/upload-size";
import { postPhotoPaths, thumbSize } from "@hypefy/core/post-thumbs";
import { HASH_H, HASH_W, dhash, toGrayscale } from "@hypefy/core/media-hash";
import { MAX_POST_SLOTS } from "@hypefy/core/post-media";
import { decodePng } from "./png";

/**
 * A picked photo made ready to post, the way the web's UploadProvider makes
 * one: fitted inside UPLOAD_MAX_EDGE, a grid thumbnail beside it, and the
 * perceptual hash that is checked against photos already taken down.
 *
 * Without React or native modules, so the tests drive it: the rendering is
 * passed in (expo-image-manipulator in the app).
 *
 * Forced differences, by platform:
 * - The web re-encodes only a photo over the size box or 1.2 MB, and keeps
 *   its type. The phone always writes a JPEG: the library hands over HEIC
 *   from iPhones and some Androids, which browsers cannot show.
 * - The web hashes by drawing into a 9x8 canvas. The phone asks the
 *   manipulator for the same 9x8 picture as a PNG and reads its pixels
 *   (png.ts). Same dhash, same grayscale; the downscale is the platform's,
 *   so the two hashes of one photo may differ by a few bits, inside the
 *   match distance the check uses. Unverified on a device.
 */

export type Render = (
  uri: string,
  size: { width: number; height: number },
  format: "jpeg" | "png",
  quality: number,
) => Promise<ArrayBuffer>;

export type Picked = { uri: string; width: number; height: number };

export type Prepared = {
  full: ArrayBuffer;
  /** The grid copy, or null when the photo is already that small. */
  thumb: ArrayBuffer | null;
  /** The perceptual hash, or null for "we do not know". */
  hash: string | null;
};

/** The thumbnail's JPEG quality, as the web's thumbInCanvas. */
export const THUMB_QUALITY = 0.8;

export async function preparePhoto(photo: Picked, render: Render): Promise<Prepared> {
  const size = fitWithin(photo.width, photo.height, UPLOAD_MAX_EDGE);
  if (!size.width || !size.height) throw new Error("That photo has no size.");
  const full = await render(photo.uri, size, "jpeg", UPLOAD_QUALITY);

  let thumb: ArrayBuffer | null = null;
  const small = thumbSize(size.width, size.height);
  if (small.width && (small.width !== size.width || small.height !== size.height)) {
    try {
      thumb = await render(photo.uri, small, "jpeg", THUMB_QUALITY);
    } catch {
      thumb = null;
    }
  }

  return { full, thumb, hash: await hashOf(photo.uri, render) };
}

/**
 * The web's perceptual hash of a picture, or null for "we do not know".
 * Used for a photo and for a Shot's poster alike, as the web does.
 */
export async function hashOf(uri: string, render: Render): Promise<string | null> {
  try {
    const png = decodePng(new Uint8Array(await render(uri, { width: HASH_W, height: HASH_H }, "png", 1)));
    if (!png || png.width !== HASH_W || png.height !== HASH_H) return null;
    return dhash(toGrayscale(new Uint8ClampedArray(png.rgba.buffer, png.rgba.byteOffset, png.rgba.byteLength)));
  } catch {
    return null;
  }
}

/**
 * A storage bucket, as much of it as an upload needs. The body is bytes,
 * never a file object: supabase-js uploads zero bytes from a React Native
 * file object and reports success, so the post appears with a broken
 * picture and nothing says why.
 */
export type PhotoBucket = {
  upload(
    path: string,
    body: ArrayBuffer,
    options: { contentType: string; upsert: boolean },
  ): PromiseLike<{ error: { message: string } | null }>;
  getPublicUrl(path: string): { data: { publicUrl: string } };
};

/**
 * The web's uploadPostPhoto (src/lib/post-photo-upload.ts) over bytes: the
 * thumbnail first, and the photo under the marked name only if the
 * thumbnail landed, so postThumbUrl never points at a file that is not there.
 */
export async function uploadPreparedPhoto(args: {
  bucket: PhotoBucket;
  userId: string;
  stamp: number;
  index: number;
  photo: Prepared;
}): Promise<{ ok: true; url: string; paths: string[] } | { ok: false; error: string; paths: string[] }> {
  const paths = postPhotoPaths(args.userId, args.stamp, args.index, "jpg");
  const stored: string[] = [];
  const { thumb, full } = args.photo;
  if (thumb && thumb.byteLength > 0 && thumb.byteLength < full.byteLength) {
    const t = await args.bucket.upload(paths.thumb, thumb, { contentType: "image/jpeg", upsert: false });
    if (!t.error) stored.push(paths.thumb);
  }
  const name = stored.length > 0 ? paths.full : paths.plain;
  const f = await args.bucket.upload(name, full, { contentType: "image/jpeg", upsert: false });
  if (f.error) return { ok: false, error: f.error.message, paths: stored };
  stored.push(name);
  return { ok: true, url: args.bucket.getPublicUrl(name).data.publicUrl, paths: stored };
}

/**
 * Photos added to the ones already chosen: in the order picked, a photo
 * picked twice kept once, and never more than a post can hold.
 */
export function mergePicks(current: Picked[], added: Picked[]): Picked[] {
  const seen = new Set(current.map((p) => p.uri));
  const out = [...current];
  for (const p of added) {
    if (seen.has(p.uri)) continue;
    seen.add(p.uri);
    out.push(p);
  }
  return out.slice(0, MAX_POST_SLOTS);
}
