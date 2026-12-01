import { compressBanner, ownBannerGif, webpPathFor, type EncodeWebp, type ReadInfo } from "@/lib/banner-compress";

/**
 * What POST /api/banner/compress does, with everything it touches passed in,
 * so each refusal and each step is tested by calling it.
 *
 * Runs as the signed-in user, through their own session: storage RLS lets
 * them read and write only their own folder, so this cannot touch anyone
 * else's banner however it is called.
 */

export type BannerStorage = {
  download(path: string): PromiseLike<{ data: Blob | null; error: { message: string } | null }>;
  upload(
    path: string,
    body: Uint8Array,
    options: { contentType: string; upsert: boolean; cacheControl: string },
  ): PromiseLike<{ error: { message: string } | null }>;
  remove(paths: string[]): PromiseLike<unknown>;
  getPublicUrl(path: string): { data: { publicUrl: string } };
};

export type CompressAnswer =
  | { status: 200; body: { url: string; bytes: number; from: number; quality: number } }
  | { status: 400 | 401 | 403 | 404 | 422 | 502; body: { error: string } };

export async function handleBannerCompress({
  userId,
  isPremium,
  path,
  storage,
  readInfo,
  encode,
}: {
  userId: string | null;
  isPremium: boolean;
  path: unknown;
  storage: BannerStorage;
  readInfo: ReadInfo;
  encode: EncodeWebp;
}): Promise<CompressAnswer> {
  if (!userId) return { status: 401, body: { error: "unauthorized" } };
  // Animated banners are a Premium feature; nobody else uploads a GIF one.
  if (!isPremium) return { status: 403, body: { error: "premium_only" } };
  if (!ownBannerGif(userId, path)) return { status: 400, body: { error: "bad_path" } };

  const got = await storage.download(path);
  if (got.error || !got.data) return { status: 404, body: { error: "not_found" } };
  const gif = new Uint8Array(await got.data.arrayBuffer());

  const result = await compressBanner(gif, readInfo, encode);
  // Not an error for the person: their GIF is up and works as it always did.
  if (!result.ok) return { status: 422, body: { error: result.reason } };

  const webpPath = webpPathFor(path);
  const up = await storage.upload(webpPath, result.webp, {
    contentType: "image/webp",
    upsert: false,
    cacheControl: "3600",
  });
  if (up.error) return { status: 502, body: { error: "store_failed" } };

  // Read it back before anything else depends on it: an upload that said
  // yes is not proof the whole file is there. If it is not, clear it away
  // and keep the GIF, which still works.
  const back = await storage.download(webpPath);
  const backBytes = back.data && !back.error ? back.data.size : -1;
  if (backBytes !== result.webp.byteLength) {
    await storage.remove([webpPath]);
    return { status: 502, body: { error: "readback_failed" } };
  }

  // The GIF is replaced, and only now that the WebP is stored and readable.
  // It was uploaded seconds ago and no profile points at it yet: the form
  // saves the WebP's URL, not the GIF's.
  await storage.remove([path]);
  return {
    status: 200,
    body: {
      url: storage.getPublicUrl(webpPath).data.publicUrl,
      bytes: result.webp.byteLength,
      from: gif.byteLength,
      quality: result.quality,
    },
  };
}
