import { sizeMeta } from "@hypefy/core/chat-media";
import { isAllowedVideo, uploadContentType } from "@hypefy/core/video-mime";
import { extensionOf, type UploadVideo } from "../create/shot";
import { SEND_FAILED, UPLOAD_FAILED, type PhotoClient } from "./send-photo";

/**
 * Files and videos in a chat: what a file's message says, and sending one
 * video from the gallery (the web's pickFile limits and deliverMedia). No
 * React or native modules, so the tests drive it.
 */

export type ChatDocument = { url: string; name: string; size?: number };

/**
 * A file's body: `{ url, name, size }` as JSON, or (on the oldest rows) the
 * bare URL. The web's inline parse in RealChatView, step for step.
 */
export function documentOf(body: string | null | undefined): ChatDocument | null {
  if (!body) return null;
  try {
    const p = JSON.parse(body) as { url?: unknown; name?: unknown; size?: unknown } | null;
    return {
      url: typeof p?.url === "string" ? p.url : body,
      name: typeof p?.name === "string" && p.name ? p.name : "Document",
      size: typeof p?.size === "number" ? p.size : undefined,
    };
  } catch {
    return { url: body, name: "Document" };
  }
}

/** The web's cap on a chat video, which is also the bucket's. */
export const VIDEO_MAX_MB = 50;

export type PickedClip = {
  uri: string;
  width: number;
  height: number;
  mime: string | null;
  /** Bytes, when the gallery says. */
  size: number | null;
};

/** Why this video can't go, in words, or null. A size the gallery does not give is left to the bucket. */
export function videoProblem(clip: PickedClip): string | null {
  if (clip.size && clip.size > VIDEO_MAX_MB * 1024 * 1024) return `Video is too large (max ${VIDEO_MAX_MB}MB).`;
  if (!isAllowedVideo({ type: clip.mime ?? "", name: clip.uri })) return "That video format isn't supported.";
  return null;
}

export type ClipBucket = {
  createSignedUploadUrl(path: string): PromiseLike<{ data: { signedUrl: string } | null; error: unknown }>;
  getPublicUrl(path: string): { data: { publicUrl: string } };
};

/**
 * One clip, streamed from disk to the private chat-media bucket (supabase-js
 * uploads zero bytes from a React Native file object). `index` is its place
 * in a folder. Null when it didn't land.
 */
export async function uploadChatVideo(args: {
  bucket: ClipBucket;
  upload: UploadVideo;
  newId: () => string;
  userId: string;
  clip: PickedClip;
  index?: number;
}): Promise<{ url: string } | null> {
  try {
    const contentType = uploadContentType({ type: args.clip.mime ?? "", name: args.clip.uri }, "video/mp4");
    const path = `${args.userId}/${args.newId()}-${args.index ?? 0}.${extensionOf(contentType)}`;
    const signed = await args.bucket.createSignedUploadUrl(path);
    if (signed.error || !signed.data) return null;
    const up = await args.upload(signed.data.signedUrl, args.clip.uri, contentType);
    return up.ok ? { url: args.bucket.getPublicUrl(path).data.publicUrl } : null;
  } catch {
    return null;
  }
}

/**
 * One video into a chat: stored, then sent as a "video" message carrying its
 * size, then the caption as its own message, as a photo's is.
 */
export async function sendChatVideo(args: {
  client: PhotoClient;
  bucket: ClipBucket;
  upload: UploadVideo;
  newId: () => string;
  userId: string;
  conversationId: string;
  clip: PickedClip;
  caption: string;
  replyToId: string | null;
}): Promise<{ ok: true; captionFailed: boolean } | { ok: false; error: string }> {
  const problem = videoProblem(args.clip);
  if (problem) return { ok: false, error: problem };

  const up = await uploadChatVideo(args);
  if (!up) return { ok: false, error: UPLOAD_FAILED };

  const sent = await args.client.rpc("send_message", {
    p_conversation_id: args.conversationId,
    p_body: up.url,
    p_kind: "video",
    ...(args.replyToId ? { p_reply_to_id: args.replyToId } : {}),
    p_metadata: sizeMeta({ w: args.clip.width, h: args.clip.height }),
  });
  if (sent.error || !sent.data) return { ok: false, error: SEND_FAILED };

  const caption = args.caption.trim();
  if (!caption) return { ok: true, captionFailed: false };
  const note = await args.client.rpc("send_message", { p_conversation_id: args.conversationId, p_body: caption, p_kind: "text" });
  return { ok: true, captionFailed: !!note.error };
}
