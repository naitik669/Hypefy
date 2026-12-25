import { mediaBody } from "@hypefy/core/comments";
import { fitWithin } from "@hypefy/core/upload-size";
import type { PhotoBucket, Picked, Render } from "../create/photo-prep";

/**
 * The held comment's actions, the comment photo upload, and the undo
 * window — the web's CommentsSheet logic, with no React in it so the tests
 * drive it.
 */

export type HeldKey = "reply" | "copy" | "pin" | "unpin" | "edit" | "report" | "delete";

/**
 * What you can do to the comment you are holding, in the web's order (most
 * wanted first, destructive last):
 *
 *   Reply ..... when its author has a username to reply to.
 *   Copy ...... when it has words (not a GIF link, not empty).
 *   Pin ....... only the post's author: it is their post it pins to.
 *   Edit ...... your own, with words.
 *   Report .... anyone else's.
 *   Delete .... your own, or any on your own post.
 *
 * The web's Forward is not here: it opens the share-to-DM sheet, which the
 * phone does not have yet.
 */
export function heldActions(
  node: { user_id: string; body: string; pinned_at: string | null; profiles: { username: string | null } | null },
  viewerId: string | null,
  postOwnerId: string | null,
): HeldKey[] {
  const own = !!viewerId && node.user_id === viewerId;
  const isPostOwner = !!viewerId && viewerId === postOwnerId;
  const words = !mediaBody(node.body) && node.body.trim() !== "";
  const out: HeldKey[] = [];
  if (node.profiles?.username) out.push("reply");
  if (words) out.push("copy");
  if (isPostOwner) out.push(node.pinned_at ? "unpin" : "pin");
  if (own && words) out.push("edit");
  if (!own && viewerId) out.push("report");
  if (own || isPostOwner) out.push("delete");
  return out;
}

/** The web's COMMENT_PHOTO_MAX_EDGE (src/lib/comment-photo.ts); a test holds them equal. */
export const COMMENT_PHOTO_MAX_EDGE = 1440;
/** The web's QUALITY in the same file. */
export const COMMENT_PHOTO_QUALITY = 0.85;

/**
 * A picked photo, redrawn to fit 1440 as a JPEG and put in comment-images
 * under <uid>/<uuid>.jpg, as the web's uploadCommentPhoto does. Its public
 * URL, or null when it did not upload.
 *
 * One difference, forced: the web uploads a picked GIF as it is, still
 * animated. The phone redraws every pick through the image manipulator,
 * which has no GIF encoder, so a GIF from the gallery arrives still. GIFs
 * from the GIF button are links, not uploads, and stay animated.
 */
export async function uploadCommentPhoto(args: {
  bucket: PhotoBucket;
  render: Render;
  newId: () => string;
  userId: string;
  photo: Picked;
}): Promise<string | null> {
  const size = fitWithin(args.photo.width, args.photo.height, COMMENT_PHOTO_MAX_EDGE);
  if (!size.width || !size.height) return null;
  try {
    const bytes = await args.render(args.photo.uri, size, "jpeg", COMMENT_PHOTO_QUALITY);
    if (!bytes.byteLength) return null;
    const path = `${args.userId}/${args.newId()}.jpg`;
    const up = await args.bucket.upload(path, bytes, { contentType: "image/jpeg", upsert: false });
    if (up.error) return null;
    return args.bucket.getPublicUrl(path).data.publicUrl;
  } catch {
    return null;
  }
}

/** The web's UNDO_MS: how long a deleted comment can be taken back. */
export const UNDO_MS = 5000;

/**
 * Hold `commit` for UNDO_MS. `cancel` stops it; `flush` runs it now — the
 * screen flushes when it closes, as the web flushes on pagehide, so leaving
 * inside the window still deletes. Either, twice or late, is a no-op.
 */
export function undoable(
  commit: () => void | Promise<void>,
  delayMs = UNDO_MS,
  timers: {
    set: (run: () => void, ms: number) => ReturnType<typeof setTimeout>;
    clear: (timer: ReturnType<typeof setTimeout>) => void;
  } = {
    // Called plainly: a browser refuses setTimeout as another object's method.
    set: (run, ms) => setTimeout(run, ms),
    clear: (timer) => clearTimeout(timer),
  },
): { cancel: () => void; flush: () => void } {
  let live = true;
  const timer = timers.set(() => {
    if (!live) return;
    live = false;
    void commit();
  }, delayMs);
  return {
    cancel: () => {
      if (!live) return;
      live = false;
      timers.clear(timer);
    },
    flush: () => {
      if (!live) return;
      live = false;
      timers.clear(timer);
      void commit();
    },
  };
}
