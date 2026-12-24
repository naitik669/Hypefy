import type { Track } from "@hypefy/core/track";
import type { PhotoBucket } from "../create/photo-prep";
import type { SpotlightClient } from "./load";

/**
 * Writing your Spotlight page from the phone: the web's DiaryComposer
 * (src/components/diary/DiaryEditor.tsx), its calls and words. No React
 * Native here, so the tests drive it.
 */

/** notes.text is capped at 60 characters by the database. */
export const PAGE_MAX = 60;

/** The web's starters, for when nothing comes to mind. */
export const STARTERS = [
  "🎧 on repeat today",
  "☕ chai at 5, who's in",
  "🌙 can't sleep, talk?",
  "📚 locked in till exams end",
  "🫠 long day",
];

/** Emoji on the line, before the rest (web QUICK_COUNT). */
export const QUICK_COUNT = 5;

export const PAGE_WORDS = {
  photo: "Couldn't add that photo. Try again.",
  save: "Couldn't save. Try again.",
  down: "Couldn't take your page down. Try again.",
} as const;

export type PageDraft = {
  text: string;
  audience: "mutual" | "close";
  track: Track | null;
  color: string | null;
  imageUrl: string | null;
};

/** Typing on the page: one line, at most 60 (web: newlines become spaces). */
export function typedPage(text: string): string {
  return text.replace(/\n/g, " ").slice(0, PAGE_MAX);
}

/** A picture on its own is a page; words on their own always were. */
export function canPost(text: string, photoUrl: string | null, busy: boolean, uploading: boolean): boolean {
  return (!!text.trim() || !!photoUrl) && !busy && !uploading;
}

export type PageClient = SpotlightClient & { storage: { from(bucket: string): PhotoBucket } };

/**
 * Put the page's photo in page-media, in the writer's own folder (what the
 * bucket's delete policy is written against), and hand back its address.
 */
export async function uploadPagePhoto(
  client: PageClient,
  userId: string,
  bytes: ArrayBuffer,
  now: () => number = Date.now,
): Promise<{ ok: true; url: string } | { ok: false; problem: string }> {
  const path = `${userId}/${now()}.jpg`;
  const bucket = client.storage.from("page-media");
  const up = await bucket.upload(path, bytes, { contentType: "image/jpeg", upsert: false });
  if (up.error) return { ok: false, problem: PAGE_WORDS.photo };
  return { ok: true, url: bucket.getPublicUrl(path).data.publicUrl };
}

/** Post or update the page (set_note), as the web's post() does. */
export async function savePage(
  db: SpotlightClient,
  draft: PageDraft,
): Promise<{ ok: true; page: PageDraft } | { ok: false; problem: string }> {
  const text = draft.text.trim().slice(0, PAGE_MAX);
  if (!text && !draft.imageUrl) return { ok: false, problem: PAGE_WORDS.save };
  const { error } = await db.rpc("set_note", {
    p_text: text,
    p_audience: draft.audience,
    ...(draft.track ? { p_track: draft.track } : {}),
    p_color: draft.color,
    ...(draft.imageUrl ? { p_image_url: draft.imageUrl } : {}),
  });
  if (error) return { ok: false, problem: PAGE_WORDS.save };
  return { ok: true, page: { ...draft, text } };
}
