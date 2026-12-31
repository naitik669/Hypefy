/**
 * Letters in a DM.
 *
 * A letter is written on a paper, slid into an envelope and sealed with
 * wax. The envelope travels in the message's metadata so a sealed letter
 * can be drawn without reading the letter itself; the words live in the
 * `letters` table and only `open_letter` hands them over.
 *
 * This file is the shared vocabulary of both clients — which papers exist,
 * where the words sit on each one, and the reading of the shapes that come
 * back from the database. No fetching, so the rules can be checked without
 * a database and the website and the app cannot drift apart on them.
 */

/** A paper, and where its writing sits. Both clients lay a letter out from
 *  these numbers, against a 390 x 690 sheet. */
export type Paper = {
  key: PaperKey;
  name: string;
  /** The words, the flourish on the paper, and the lines under it. */
  ink: string;
  soft: string;
  accent: string;
  /** y of the "To @name" line, of the first line of writing, and of the
   *  "From @name" line, which moves up where a paper is busy at the foot. */
  toY: number;
  bodyY: number;
  fromY: number;
  /** The wax this paper arrives with until the sender picks another. */
  wax: WaxKey;
  /** The first line, which the writing starts from. */
  opening: string;
};

export type PaperKey = "plain" | "love" | "birthday" | "sorry" | "thanks" | "missyou";
export type WaxKey = "red" | "lime" | "black" | "gold" | "pink" | "blue";
export type FontKey = "hand" | "type" | "classic" | "clean";
export type StampKey = "heart" | "star" | "moon" | "leaf";

export const PAPERS: readonly Paper[] = [
  { key: "plain", name: "Letterhead", ink: "#3a2a1a", soft: "#6d5840", accent: "#a3211f", toY: 62, bodyY: 136, fromY: 538, wax: "red", opening: "Dear {name}," },
  { key: "love", name: "Love", ink: "#5a1424", soft: "#8a3246", accent: "#a8263c", toY: 54, bodyY: 100, fromY: 538, wax: "red", opening: "My {name}," },
  { key: "birthday", name: "Birthday", ink: "#4a2f0a", soft: "#7a5312", accent: "#d0482a", toY: 112, bodyY: 146, fromY: 512, wax: "gold", opening: "Happy birthday {name}!" },
  { key: "sorry", name: "Sorry", ink: "#1f3a5c", soft: "#46617f", accent: "#2f5f96", toY: 96, bodyY: 132, fromY: 500, wax: "blue", opening: "{name}, I am sorry." },
  { key: "thanks", name: "Thank you", ink: "#2f4220", soft: "#56683f", accent: "#b4553c", toY: 66, bodyY: 106, fromY: 538, wax: "gold", opening: "Thank you, {name}." },
  { key: "missyou", name: "Miss you", ink: "#fff4d9", soft: "#cfc9e8", accent: "#f7d98a", toY: 108, bodyY: 146, fromY: 526, wax: "black", opening: "Hey {name}," },
] as const;

/** The six waxes, in the order they are offered. */
export const WAXES: readonly { key: WaxKey; name: string; mid: string }[] = [
  { key: "red", name: "Red", mid: "#b02a26" },
  { key: "lime", name: "Lime", mid: "#86c22c" },
  { key: "black", name: "Black", mid: "#2e2e2e" },
  { key: "gold", name: "Gold", mid: "#c08f22" },
  { key: "pink", name: "Pink", mid: "#cf4f86" },
  { key: "blue", name: "Blue", mid: "#2f5fb0" },
] as const;

export const FONTS: readonly { key: FontKey; name: string; css: string; size: number }[] = [
  { key: "hand", name: "Hand", css: "var(--font-caveat), cursive", size: 27 },
  { key: "type", name: "Type", css: "var(--font-elite), monospace", size: 18 },
  { key: "classic", name: "Classic", css: "var(--font-name-classic), serif", size: 20 },
  { key: "clean", name: "Clean", css: "inherit", size: 18 },
] as const;

/** The sheet every measurement above is against. */
export const SHEET_W = 390;
export const SHEET_H = 690;
/** The envelope, and the same for the stamp dragged around on it. */
export const COVER_W = 306;
export const COVER_H = 202;

export const MAX_LETTER_BODY = 4000;
export const MAX_LETTER_ITEMS = 24;
/** How long the seal is held before the wax sets. */
export const SEAL_HOLD_MS = 1200;

const PAPER_KEYS = PAPERS.map((p) => p.key);
const WAX_KEYS = WAXES.map((w) => w.key);
const FONT_KEYS = FONTS.map((f) => f.key);
const STAMP_KEYS: StampKey[] = ["heart", "star", "moon", "leaf"];

export const isPaperKey = (v: unknown): v is PaperKey => typeof v === "string" && (PAPER_KEYS as string[]).includes(v);
export const isWaxKey = (v: unknown): v is WaxKey => typeof v === "string" && (WAX_KEYS as string[]).includes(v);
export const isFontKey = (v: unknown): v is FontKey => typeof v === "string" && (FONT_KEYS as string[]).includes(v);
export const isStampKey = (v: unknown): v is StampKey => typeof v === "string" && (STAMP_KEYS as string[]).includes(v);

export const paperOf = (key: unknown): Paper => PAPERS.find((p) => p.key === key) ?? PAPERS[0];
export const fontOf = (key: unknown) => FONTS.find((f) => f.key === key) ?? FONTS[0];
export const waxOf = (key: unknown) => WAXES.find((w) => w.key === key) ?? WAXES[0];

/** The opening line a paper suggests, with the name filled in. A name is
 *  never required: "Dear ," would be worse than "Dear,". */
export function openingLine(paper: PaperKey, name: string | null | undefined): string {
  const p = paperOf(paper);
  const n = (name ?? "").trim();
  return n ? p.opening.replace("{name}", n) : p.opening.replace(" {name}", "").replace("{name}", "you");
}

/** Something stuck on the paper: a sticker, a photo, the song's disc, or a
 *  line drawn with a finger. */
export type LetterItem =
  | { k: "sticker"; s: StickerKey; x: number; y: number; r: number }
  | { k: "photo"; src: string; x: number; y: number; r: number }
  | { k: "song"; x: number; y: number; title: string; artist: string; src?: string; art?: string }
  | { k: "ink"; d: string; c: string };

/**
 * The stamp on the cover: which one it is and where it was dragged to.
 *
 * `src` carries a picture, which the picker no longer offers — Naitik
 * dropped the face stamp on 31 Dec — so it is here only to keep reading a
 * letter that was sent while it was still on offer.
 */
export type LetterStamp = { kind: StampKey; x: number; y: number; src?: string };

/** The envelope as the thread needs it, read from a message. */
export type LetterCard = {
  letterId: string;
  envelope: PaperKey;
  wax: WaxKey;
  stamp: LetterStamp;
  allowSave: boolean;
  opened: boolean;
};

const num = (v: unknown, lo: number, hi: number, fallback: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

/** The stamp in a blob of json, always something drawable. */
export function readStamp(v: unknown): LetterStamp {
  const o = (v ?? {}) as Record<string, unknown>;
  const kind = isStampKey(o.kind) ? o.kind : "heart";
  const src = typeof o.src === "string" && o.src.length < 2048 ? o.src : undefined;
  return {
    kind,
    x: num(o.x, 0, COVER_W, 14),
    y: num(o.y, 0, COVER_H, 128),
    ...(src ? { src } : {}),
  };
}

/**
 * The letter in a message, or null if there is not one.
 *
 * Everything is checked rather than trusted, because metadata is a jsonb
 * column: an older message, a half-written row or a future version's shape
 * must read as "not a letter" and fall back to the plain bubble, not throw
 * in the middle of a thread.
 */
export function readLetterCard(m: {
  kind: string;
  is_unsent?: boolean;
  metadata?: unknown;
}): LetterCard | null {
  if (m.kind !== "letter" || m.is_unsent) return null;
  const meta = m.metadata as Record<string, unknown> | null | undefined;
  if (!meta || typeof meta !== "object") return null;
  const letterId = meta.letter_id;
  if (typeof letterId !== "string" || !letterId) return null;
  return {
    letterId,
    envelope: isPaperKey(meta.envelope) ? meta.envelope : "plain",
    wax: isWaxKey(meta.wax) ? meta.wax : "red",
    stamp: readStamp(meta.stamp),
    allowSave: meta.allow_save !== false,
    opened: meta.opened === true,
  };
}

/** What `open_letter` handed back, checked the same way. */
export type OpenedLetter = {
  paper: PaperKey;
  font: FontKey;
  ink: string | null;
  body: string;
  items: LetterItem[];
  allowSave: boolean;
  openedAt: string | null;
};

import { dayLabel } from "./chat-rows";

const HEX = /^#[0-9a-fA-F]{6}$/;
export type StickerKey = "heart" | "star" | "bolt" | "moon" | "leaf" | "h";
export const STICKERS: readonly StickerKey[] = ["heart", "star", "bolt", "moon", "leaf", "h"] as const;
const isStickerKey = (v: unknown): v is StickerKey =>
  typeof v === "string" && (STICKERS as readonly string[]).includes(v);

/** The items on a letter, dropping anything this version cannot draw. */
export function readItems(v: unknown): LetterItem[] {
  if (!Array.isArray(v)) return [];
  const out: LetterItem[] = [];
  for (const raw of v.slice(0, MAX_LETTER_ITEMS)) {
    const o = (raw ?? {}) as Record<string, unknown>;
    const x = num(o.x, -40, SHEET_W, 40);
    const y = num(o.y, -40, SHEET_H, 40);
    const r = num(o.r, -45, 45, 0);
    if (o.k === "sticker" && isStickerKey(o.s)) {
      out.push({ k: "sticker", s: o.s, x, y, r });
    } else if (o.k === "photo" && typeof o.src === "string" && o.src.length < 2048) {
      out.push({ k: "photo", src: o.src, x, y, r });
    } else if (o.k === "song") {
      out.push({
        k: "song",
        x,
        y,
        title: typeof o.title === "string" ? o.title.slice(0, 80) : "",
        artist: typeof o.artist === "string" ? o.artist.slice(0, 80) : "",
        // The 30-second preview and the artwork, so the disc can play and
        // look like the record it is. Both are https, both optional: a
        // Spotify track has no preview, and the letter still names the song.
        ...(typeof o.src === "string" && /^https:\/\//.test(o.src) && o.src.length < 2048 ? { src: o.src } : {}),
        ...(typeof o.art === "string" && /^https:\/\//.test(o.art) && o.art.length < 2048 ? { art: o.art } : {}),
      });
    } else if (o.k === "ink" && typeof o.d === "string" && o.d.length < 4000) {
      out.push({ k: "ink", d: o.d, c: typeof o.c === "string" && HEX.test(o.c) ? o.c : "#3a2a1a" });
    }
  }
  return out;
}

export function readOpenedLetter(v: unknown): OpenedLetter | null {
  const o = (v ?? {}) as Record<string, unknown>;
  if (typeof o.body !== "string") return null;
  return {
    paper: isPaperKey(o.paper) ? o.paper : "plain",
    font: isFontKey(o.font) ? o.font : "hand",
    ink: typeof o.ink === "string" && HEX.test(o.ink) ? o.ink : null,
    body: o.body.slice(0, MAX_LETTER_BODY),
    items: readItems(o.items),
    allowSave: o.allow_save !== false,
    openedAt: typeof o.opened_at === "string" ? o.opened_at : null,
  };
}

/** What the conversation list and a notification may say about a letter.
 *  Never its words: an unopened letter has not been read yet, and a read
 *  one is still nobody else's business. */
export function letterPreview(mine: boolean, opened: boolean): string {
  if (mine) return opened ? "Your letter was opened" : "You sent a letter";
  return opened ? "Letter" : "Sent you a letter";
}

/** One envelope in the Inbox, as `my_letters` hands it over: never the words. */
export type LetterRow = {
  messageId: string;
  conversationId: string;
  envelope: PaperKey;
  wax: WaxKey;
  stamp: LetterStamp;
  opened: boolean;
  createdAt: string;
  /** The other person: who sent it, or who it went to. */
  withUsername: string | null;
  withName: string | null;
  withAvatar: string | null;
  withHue: number;
};

export function readLetterRows(v: unknown): LetterRow[] {
  if (!Array.isArray(v)) return [];
  const out: LetterRow[] = [];
  for (const raw of v) {
    const o = (raw ?? {}) as Record<string, unknown>;
    if (typeof o.message_id !== "string") continue;
    out.push({
      messageId: o.message_id,
      conversationId: typeof o.conversation_id === "string" ? o.conversation_id : "",
      envelope: isPaperKey(o.envelope) ? o.envelope : "plain",
      wax: isWaxKey(o.wax) ? o.wax : "red",
      stamp: readStamp(o.stamp),
      opened: o.opened === true,
      createdAt: typeof o.created_at === "string" ? o.created_at : "",
      withUsername: typeof o.with_username === "string" ? o.with_username : null,
      withName: typeof o.with_name === "string" ? o.with_name : null,
      withAvatar: typeof o.with_avatar === "string" ? o.with_avatar : null,
      withHue: typeof o.with_hue === "number" ? o.with_hue : 0,
    });
  }
  return out;
}

/**
 * When a letter arrived, as the Inbox says it: "Now" while it is still
 * warm, then Today, Yesterday, then the date — the same words the chat
 * list uses, so one screen does not call Tuesday something the other does
 * not.
 */
export function letterWhen(iso: string, now = Date.now()): string {
  const at = new Date(iso).getTime();
  if (!Number.isFinite(at)) return "";
  if (now - at < 2 * 60 * 1000) return "Now";
  return dayLabel(iso);
}
