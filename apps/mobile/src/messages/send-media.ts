import { ALBUM_CAPTION_MAX, ALBUM_MAX_ITEMS, encodeAlbum, type AlbumItem } from "@hypefy/core/chat-album";
import type { PhotoBucket, Picked, Render } from "../create/photo-prep";
import type { UploadVideo } from "../create/shot";
import { sendChatVideo, uploadChatVideo, videoProblem, type ClipBucket, type PickedClip } from "./files";
import { CAPTION_FAILED, SEND_FAILED, sendChatPhoto, uploadChatPhoto, type PhotoClient } from "./send-photo";

/**
 * What is waiting beside the composer, and sending it: the web's sendMedia
 * and deliverMedia. One goes as a photo or a video. Two or more go as one
 * folder with the words on it. No React or native modules, so the tests
 * drive it.
 *
 * Different from the web, and why:
 * - The web picks in a sheet with its own caption box, which stops at forty
 *   letters. Here the words come from the message box, which does not, so
 *   words too long to name a folder follow it as their own message rather
 *   than being cut.
 * - Nothing is drawn in the thread until it is sent; the picks stay beside
 *   the box, and pressing Send again uploads only what is missing.
 */

export type ChatPick =
  | { type: "image"; photo: Picked; url?: string }
  | { type: "video"; clip: PickedClip; url?: string };

export const pickUri = (p: ChatPick): string => (p.type === "image" ? p.photo.uri : p.clip.uri);

/** The web's words, from its picker and deliverMedia. */
export const TOO_MANY = `Up to ${ALBUM_MAX_ITEMS} at a time.`;
export const FOLDER_UPLOAD_FAILED = "Photos didn't upload. Try again.";
export const FOLDER_CAPTION_FAILED = "The photos went, but the words didn't. Send them again.";

/** Added to what is already waiting: a clip the bucket would refuse is left out, and ten is the most. */
export function addPicks(current: ChatPick[], added: ChatPick[]): { picks: ChatPick[]; problem: string | null } {
  const picks = [...current];
  let problem: string | null = null;
  for (const p of added) {
    if (picks.some((have) => pickUri(have) === pickUri(p))) continue;
    const wrong = p.type === "video" ? videoProblem(p.clip) : null;
    if (wrong) {
      problem ??= wrong;
      continue;
    }
    if (picks.length >= ALBUM_MAX_ITEMS) {
      problem ??= TOO_MANY;
      break;
    }
    picks.push(p);
  }
  return { picks, problem };
}

/** Uploads running at once (web PARALLEL). */
const PARALLEL = 2;

export type SendPicks = {
  client: PhotoClient;
  bucket: PhotoBucket & ClipBucket;
  render: Render;
  upload: UploadVideo;
  newId: () => string;
  userId: string;
  conversationId: string;
  picks: ChatPick[];
  caption: string;
  replyToId: string | null;
};

/**
 * Send what is waiting. `error` with `ok` means the picks went and the words
 * did not. Each upload's address is written onto its pick, so sending the
 * same picks again after a failure does not upload them twice.
 */
export async function sendPicks(args: SendPicks): Promise<{ ok: true; error: string | null } | { ok: false; error: string }> {
  const { picks } = args;
  if (picks.length === 1) {
    const one = picks[0];
    const sent = one.type === "image" ? await sendChatPhoto({ ...args, photo: one.photo }) : await sendChatVideo({ ...args, clip: one.clip });
    return sent.ok ? { ok: true, error: sent.captionFailed ? CAPTION_FAILED : null } : sent;
  }

  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(PARALLEL, picks.length) }, async () => {
      while (next < picks.length) {
        const index = next++;
        const p = picks[index];
        if (p.url) continue;
        const up =
          p.type === "image"
            ? await uploadChatPhoto({ ...args, photo: p.photo, index })
            : await uploadChatVideo({ ...args, clip: p.clip, index });
        if (up) p.url = up.url;
      }
    }),
  );
  const items: AlbumItem[] = [];
  for (const p of picks) if (p.url) items.push({ url: p.url, type: p.type });
  if (items.length < picks.length) return { ok: false, error: FOLDER_UPLOAD_FAILED };

  const words = args.caption.trim();
  const fits = words.length <= ALBUM_CAPTION_MAX;
  const sent = await args.client.rpc("send_message", {
    p_conversation_id: args.conversationId,
    p_body: encodeAlbum({ caption: fits ? words : "", items }),
    p_kind: "album",
    ...(args.replyToId ? { p_reply_to_id: args.replyToId } : {}),
  });
  if (sent.error || !sent.data) return { ok: false, error: SEND_FAILED };
  if (fits) return { ok: true, error: null };

  const note = await args.client.rpc("send_message", { p_conversation_id: args.conversationId, p_body: words, p_kind: "text" });
  return { ok: true, error: note.error ? FOLDER_CAPTION_FAILED : null };
}
