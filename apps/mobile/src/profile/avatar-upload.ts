import { AVATAR_SMALL_EDGE, avatarPaths } from "@hypefy/core/avatar-variants";

/**
 * A new profile photo from the phone: the web's uploadAvatar
 * (src/lib/avatar-upload.ts) with the platform's pieces swapped in.
 *
 * Same two files at the same paths (@hypefy/core/avatar-variants): the full
 * crop and a small copy every screen draws, avatar_url pointing at the small
 * one. Same rules: the full one failing is the error; the small one failing
 * keeps the full one alone.
 *
 * What differs is forced. The web crops in its own ImageCropper and shrinks
 * on a canvas; the phone has neither, so the system picker does the square
 * crop (allowsEditing, aspect 1:1) and expo-image-manipulator does both
 * sizes, passed in here as `render`. Supabase storage on React Native takes
 * bytes, not a Blob, so the files go up as ArrayBuffers.
 */

/** The longest edge of the full crop: the web's ImageCropper writes 1080px. */
export const AVATAR_FULL_EDGE = 1080;

export type PhoneBucket = {
  upload(
    path: string,
    body: ArrayBuffer,
    options: { upsert: boolean; cacheControl: string; contentType: string },
  ): PromiseLike<{ error: { message: string } | null }>;
  getPublicUrl(path: string): { data: { publicUrl: string } };
};

/** A picked photo rendered square at `edge` px as JPEG bytes. */
export type Render = (uri: string, edge: number) => Promise<ArrayBuffer>;

const OPTIONS = {
  // Not upsert, for the web's reason: the path is new every time, and an
  // upsert makes storage read the row back, which this bucket refuses.
  upsert: false,
  cacheControl: "3600",
  contentType: "image/jpeg",
} as const;

export type PhoneAvatarResult = { ok: true; url: string; paths: string[] } | { ok: false; message: string };

export async function uploadPhoneAvatar({
  bucket,
  userId,
  uri,
  render,
  now = Date.now,
}: {
  bucket: PhoneBucket;
  userId: string;
  uri: string;
  render: Render;
  now?: () => number;
}): Promise<PhoneAvatarResult> {
  const { full, small } = avatarPaths(userId, now());

  let fullBytes: ArrayBuffer;
  try {
    fullBytes = await render(uri, AVATAR_FULL_EDGE);
  } catch {
    return { ok: false, message: "Couldn't read that photo. Try another." };
  }
  const fullUp = await bucket.upload(full, fullBytes, OPTIONS);
  if (fullUp.error) return { ok: false, message: fullUp.error.message };
  const fullUrl = bucket.getPublicUrl(full).data.publicUrl;

  let smallBytes: ArrayBuffer;
  try {
    smallBytes = await render(uri, AVATAR_SMALL_EDGE);
  } catch {
    return { ok: true, url: fullUrl, paths: [full] };
  }
  // A small copy that is not smaller is not worth a second file.
  if (!(smallBytes.byteLength > 0) || smallBytes.byteLength >= fullBytes.byteLength) {
    return { ok: true, url: fullUrl, paths: [full] };
  }
  const smallUp = await bucket.upload(small, smallBytes, OPTIONS);
  if (smallUp.error) return { ok: true, url: fullUrl, paths: [full] };

  return { ok: true, url: bucket.getPublicUrl(small).data.publicUrl, paths: [small, full] };
}
