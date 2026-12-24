import type { Track } from "@hypefy/core/track";
import { joinStatus, type StatusValue } from "@hypefy/core/status-line";
import type { SpotlightClient } from "./load";

/**
 * Your UpDate: the one-line page written from the row across Messages, the
 * web's NoteEditorSheet. Notes store one 60-character string; the emoji
 * rides at the front of it.
 */
export const NOTE_MAX = 60;
/** Room left for "<emoji> ". */
export const NOTE_MAX_TEXT = NOTE_MAX - 3;

/** What the empty bubble asks, one at a time, PROMPT_MS each (web PROMPTS). */
export const PROMPTS = [
  "share your thought…",
  "bored today?",
  "are you hyped up?",
  "what's the mood?",
  "on repeat right now?",
  "up to anything?",
  "how's today going?",
  "anyone around?",
  "say something…",
  "what's new?",
];
export const PROMPT_MS = 2600;

/**
 * What you have up. A page saved from Spotlight also carries its colour and
 * photo. An UpDate sends neither: set_note then KEEPS the colour
 * (coalesce, read from live 24 Dec) and clears the photo, so the screen
 * keeps the colour it had (undefined) and draws no photo (null).
 */
export type MyNote = {
  text: string;
  audience: "mutual" | "close";
  track: Track | null;
  color?: string | null;
  imageUrl?: string | null;
} | null;

/** The string set_note stores: the emoji, a space, the words, at most 60. */
export function noteValue(draft: StatusValue): string {
  return joinStatus(draft).slice(0, NOTE_MAX);
}

/** Typing into the bubble: one line, at most NOTE_MAX_TEXT. */
export function typedNote(text: string): string {
  return text.replace(/\n/g, "").slice(0, NOTE_MAX_TEXT);
}

/**
 * Share it (set_note), as the web does: the song only when there is one.
 * The web stays silent on a refusal and leaves the sheet open; the phone
 * leaves it open too and says why.
 */
export async function saveNote(
  db: SpotlightClient,
  draft: StatusValue,
  audience: "mutual" | "close",
  track: Track | null,
): Promise<{ ok: true; note: NonNullable<MyNote> } | { ok: false; problem: string }> {
  const value = noteValue(draft);
  if (!value) return { ok: false, problem: "Write something first" };
  const { error } = await db.rpc("set_note", {
    p_text: value,
    p_audience: audience,
    ...(track ? { p_track: track } : {}),
  });
  if (error) return { ok: false, problem: "Couldn't share your UpDate. Try again." };
  return { ok: true, note: { text: value, audience, track, imageUrl: null } };
}

/** Take it down (clear_note). The caller holds this for Undo's window first. */
export async function clearNote(db: SpotlightClient): Promise<string | null> {
  const { error } = await db.rpc("clear_note");
  return error ? "Couldn't remove your UpDate. Try again." : null;
}
