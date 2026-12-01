import { AVATAR_SMALL_EDGE, avatarPaths } from "@hypefy/core/avatar-variants";

/**
 * Uploading a cropped profile photo as two files: the full crop and a small
 * copy. Why two, and how the names work, is in @hypefy/core/avatar-variants.
 *
 * The storage client and the shrinking step are arguments, so the order of
 * the uploads, what each is called, and what happens when one of them fails
 * are tested by calling this, not by reading it.
 */

/** The part of supabase.storage.from(bucket) this uses. */
export type AvatarBucket = {
  upload(
    path: string,
    body: Blob,
    options: { upsert: boolean; cacheControl: string; contentType: string },
  ): PromiseLike<{ error: { message: string } | null }>;
  getPublicUrl(path: string): { data: { publicUrl: string } };
  remove(paths: string[]): PromiseLike<unknown>;
};

/** Makes a smaller JPEG of `blob` whose longest edge is at most `edge`. May throw. */
export type Shrink = (blob: Blob, edge: number) => Promise<Blob>;

/** The same options both files go up with. */
const OPTIONS = {
  // Not upsert: the path carries a timestamp, so it is new every time and
  // there is nothing to overwrite. Asking for an upsert made storage read
  // the row back, and the avatars bucket has no select policy, so the insert
  // came back as "new row violates row-level security policy".
  upsert: false,
  cacheControl: "3600",
  contentType: "image/jpeg",
} as const;

export type AvatarUploadResult =
  | { ok: true; url: string; paths: string[] }
  | { ok: false; message: string };

/**
 * Upload `blob` (the cropper's square JPEG) and return the URL to save as
 * avatar_url: the small copy's when it made it up, the full crop's when not.
 *
 * The full crop goes first and is the only one that can fail the upload.
 * The small copy is a saving, not a requirement: if it cannot be made or
 * cannot be stored, the avatar still works exactly as it did before this
 * existed, just heavier.
 */
export async function uploadAvatar({
  bucket,
  userId,
  blob,
  shrink,
  now = Date.now,
}: {
  bucket: AvatarBucket;
  userId: string;
  blob: Blob;
  shrink: Shrink;
  now?: () => number;
}): Promise<AvatarUploadResult> {
  const { full, small } = avatarPaths(userId, now());

  const fullUp = await bucket.upload(full, blob, OPTIONS);
  if (fullUp.error) return { ok: false, message: fullUp.error.message };
  const fullUrl = bucket.getPublicUrl(full).data.publicUrl;

  let smallBlob: Blob;
  try {
    smallBlob = await shrink(blob, AVATAR_SMALL_EDGE);
  } catch {
    return { ok: true, url: fullUrl, paths: [full] };
  }
  // A shrink that did not actually shrink is not worth a second file.
  if (!(smallBlob.size > 0) || smallBlob.size >= blob.size) {
    return { ok: true, url: fullUrl, paths: [full] };
  }

  const smallUp = await bucket.upload(small, smallBlob, OPTIONS);
  if (smallUp.error) return { ok: true, url: fullUrl, paths: [full] };

  return { ok: true, url: bucket.getPublicUrl(small).data.publicUrl, paths: [small, full] };
}

/**
 * The browser's shrink: draw the square into a canvas `edge` pixels across.
 *
 * Avatars come out of ImageCropper as squares, so the longest edge is both
 * edges. Quality 0.85: an avatar is a face, small, on a dark background,
 * where JPEG blocking shows sooner than in a busy photo.
 */
export async function shrinkInCanvas(blob: Blob, edge: number): Promise<Blob> {
  const bitmap = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no canvas");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, w, h);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("could not save picture"))), "image/jpeg", 0.85),
    );
  } finally {
    bitmap.close?.();
  }
}
