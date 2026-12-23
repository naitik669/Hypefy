/**
 * Uploading a cropped banner photo during sign-up. Edit profile has its own
 * path, which also takes a Premium GIF.
 */
type BannerBucket = {
  upload(
    path: string,
    body: Blob,
    options: { upsert: boolean; cacheControl: string; contentType: string },
  ): PromiseLike<{ error: { message: string } | null }>;
  getPublicUrl(path: string): { data: { publicUrl: string } };
};

export async function uploadBanner({
  bucket,
  userId,
  blob,
  now = Date.now,
}: {
  bucket: BannerBucket;
  userId: string;
  blob: Blob;
  now?: () => number;
}): Promise<{ ok: true; url: string } | { ok: false; message: string }> {
  const path = `${userId}/banner-${now()}.jpg`;
  const { error } = await bucket.upload(path, blob, {
    // The path is new every time. See avatar-upload.ts for why an upsert fails.
    upsert: false,
    cacheControl: "3600",
    contentType: "image/jpeg",
  });
  if (error) return { ok: false, message: error.message };
  return { ok: true, url: bucket.getPublicUrl(path).data.publicUrl };
}
