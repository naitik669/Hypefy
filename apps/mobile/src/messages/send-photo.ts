import { fitWithin, UPLOAD_QUALITY } from "@hypefy/core/upload-size";
import { sizeMeta } from "@hypefy/core/chat-media";
import type { PhotoBucket, Picked, Render } from "../create/photo-prep";

/**
 * Sending one photo in a chat, as the web's sendMedia / deliverMedia does
 * for a single picked photo:
 *
 *  1. redrawn to ALBUM_PHOTO_MAX_EDGE as a JPEG (the web's shrinkPhoto),
 *  2. uploaded to the private chat-media bucket under a name nobody can
 *     guess (core randomAlbumItemName's shape: <uid>/<uuid>-0.jpg),
 *  3. sent as an "image" message whose body is the object's URL and whose
 *     metadata carries its size, so both phones reserve its shape,
 *  4. the caption, if any, sent after it as its own text message.
 *
 * No React or native modules here; the rendering, the bucket and the id
 * come in as arguments so the tests drive it. The app passes
 * expo-image-manipulator and expo-modules-core's native uuid.v4.
 *
 * Not here yet: several photos at once (an album), view-once, and cleaning up a photo whose upload
 * landed but whose message was refused (/api/media/release takes cookies
 * only, which the phone does not have).
 */

/** The web's ALBUM_PHOTO_MAX_EDGE (src/lib/chat-album-upload.ts); a test holds them equal. */
export const CHAT_PHOTO_MAX_EDGE = 1600;

/** The web's words for the two ways this fails. */
export const UPLOAD_FAILED = "Didn't upload. Try again.";
export const SEND_FAILED = "Couldn't send. Try again.";
/** The photo went and its caption did not: the words stay in the composer. */
export const CAPTION_FAILED = "The photo went, but the words didn't. Send them again.";

type Answer = { data: unknown; error: { message: string } | null };
export type PhotoClient = { rpc(fn: string, args: Record<string, unknown>): PromiseLike<Answer> };

export async function sendChatPhoto(args: {
  client: PhotoClient;
  bucket: PhotoBucket;
  render: Render;
  newId: () => string;
  userId: string;
  conversationId: string;
  photo: Picked;
  caption: string;
  /** The message being answered, as the web's sendMedia passes. */
  replyToId: string | null;
}): Promise<{ ok: true; captionFailed: boolean } | { ok: false; error: string }> {
  const size = fitWithin(args.photo.width, args.photo.height, CHAT_PHOTO_MAX_EDGE);
  if (!size.width || !size.height) return { ok: false, error: UPLOAD_FAILED };

  let url: string;
  try {
    const bytes = await args.render(args.photo.uri, size, "jpeg", UPLOAD_QUALITY);
    if (!bytes.byteLength) return { ok: false, error: UPLOAD_FAILED };
    const path = `${args.userId}/${args.newId()}-0.jpg`;
    const up = await args.bucket.upload(path, bytes, { contentType: "image/jpeg", upsert: false });
    if (up.error) return { ok: false, error: UPLOAD_FAILED };
    url = args.bucket.getPublicUrl(path).data.publicUrl;
  } catch {
    return { ok: false, error: UPLOAD_FAILED };
  }

  const sent = await args.client.rpc("send_message", {
    p_conversation_id: args.conversationId,
    p_body: url,
    p_kind: "image",
    ...(args.replyToId ? { p_reply_to_id: args.replyToId } : {}),
    p_metadata: sizeMeta({ w: size.width, h: size.height }),
  });
  if (sent.error || !sent.data) return { ok: false, error: SEND_FAILED };

  const caption = args.caption.trim();
  if (caption) {
    // As the web: the photo has gone, so a refused caption does not unsend
    // it; the composer keeps the words so they can be sent again.
    const note = await args.client.rpc("send_message", {
      p_conversation_id: args.conversationId,
      p_body: caption,
      p_kind: "text",
    });
    if (note.error) return { ok: true, captionFailed: true };
  }
  return { ok: true, captionFailed: false };
}
