import { tolerate } from "@hypefy/core/query";
import type { StoredFile } from "@hypefy/core/media-release";
import type { PhotoBucket } from "../create/photo-prep";

/**
 * A board's cover from a photo, from the phone: the web CoverSheet's
 * upload() (src/components/showcase/ShowcaseGrid.tsx). Checked against
 * pictures taken down, stored, then handed to the board; a file the board
 * did not take is released, as it is nobody's.
 *
 * Forced by the platform: the photo is a JPEG fitted inside 1080px, made on
 * the phone (the web's shrinkForUpload(file, 1080)), and sent as bytes
 * (create/photo-prep.ts says why). So any picture the gallery hands over
 * can be a cover, where the web refuses what a browser can't show.
 *
 * No React Native here, so the tests drive it.
 */

/** The web's words. */
export const COVER_WORDS = {
  notPhoto: "Pick a photo for the cover",
  blocked: "That image can't be used",
  upload: "The upload failed, try again",
} as const;

/** The web's shrinkForUpload(file, 1080). */
export const COVER_EDGE = 1080;
export const COVER_BUCKET = "show-media" as const;

export type CoverClient = {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
  storage: { from(bucket: string): PhotoBucket };
};

export async function uploadCover(
  client: CoverClient,
  args: {
    userId: string;
    /** The cover as JPEG bytes and its hash (null: we do not know). */
    photo: () => Promise<{ bytes: ArrayBuffer; hash: string | null }>;
    /** Hands the URL to the board: null on success, else the words to show. */
    pick: (url: string) => Promise<string | null>;
    release: (what: { files: StoredFile[] }) => Promise<boolean>;
    now?: () => number;
  },
): Promise<string | null> {
  const now = args.now ?? Date.now;
  let ready: { bytes: ArrayBuffer; hash: string | null };
  try {
    ready = await args.photo();
  } catch {
    return COVER_WORDS.upload;
  }
  if (ready.hash) {
    // Optional, as everywhere else: a failed check lets it through, logged.
    const blocked = tolerate(await client.rpc("check_media", { p_hash: ready.hash }), "check_media");
    if (blocked) return COVER_WORDS.blocked;
  }
  const path = `${args.userId}/showcase-cover-${now()}.jpg`;
  const bucket = client.storage.from(COVER_BUCKET);
  const up = await bucket.upload(path, ready.bytes, { contentType: "image/jpeg", upsert: false });
  if (up.error) return COVER_WORDS.upload;
  const failed = await args.pick(bucket.getPublicUrl(path).data.publicUrl);
  if (failed) void args.release({ files: [{ bucket: COVER_BUCKET, path }] });
  return failed;
}
