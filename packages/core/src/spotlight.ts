/**
 * Pages — a 24-hour note, one per person, for your mutual circle, on the
 * Spotlight screen. Called "Diary" in the code, where it was built; people
 * see "Spotlight" for the screen and "page" for each note.
 *
 * Built on the `notes` table rather than beside it. That table already is
 * exactly this: one row per user, a 24-hour expiry, an audience of mutuals or
 * close friends, an optional song, a get_notes() RPC that returns yours first
 * and then the people you may see, blocks honoured both ways, and reactions
 * that notify the owner. What was missing was a place to read them — the old
 * surface was a bubble on a profile, which is switched off.
 *
 * So "Spotlight" is the name of the screen, "page" of what is on it, and
 * "note" stays the name of the row.
 *
 * Moved from src/lib/diary.ts so the phone shows Spotlight from the same
 * rules. What the web keeps there is the localStorage half (which pages you
 * have seen, which reactions have flown in): the phone stores those its own
 * way.
 */

import type { Track } from "./track";
import { DIARY_HOURS, pageText } from "./page-look";
export { DIARY_HOURS, pageText };

export type DiaryEntry = {
  userId: string;
  text: string;
  audience: "mutual" | "close";
  createdAt: string;
  isSelf: boolean;
  name: string;
  username: string | null;
  hue: number;
  avatarUrl: string | null;
  track: Track | null;
  /** The page colour they picked (a DIARY_COLORS key), or null for the default. */
  color: string | null;
  /** A square picture above the words, or null for a page of words alone. */
  imageUrl: string | null;
};

/** Shape get_notes() returns. Kept loose: the RPC's typing is generated. */
type NoteRow = {
  user_id: string;
  text: string;
  audience: string;
  created_at: string;
  is_self: boolean;
  display_name: string | null;
  username: string | null;
  avatar_hue: number | null;
  avatar_url: string | null;
  track: unknown;
  color?: string | null;
  image_url?: string | null;
};

function asTrack(v: unknown): Track | null {
  if (!v || typeof v !== "object") return null;
  const t = v as Record<string, unknown>;
  // set_note refuses a track without these three, so anything missing one is
  // not a track this app wrote.
  if (typeof t.id !== "string" || typeof t.title !== "string" || typeof t.preview !== "string") {
    return null;
  }
  return v as Track;
}

export function toDiaryEntries(rows: NoteRow[] | null | undefined): DiaryEntry[] {
  return (rows ?? []).map((r) => ({
    userId: r.user_id,
    text: r.text,
    audience: r.audience === "close" ? "close" : "mutual",
    createdAt: r.created_at,
    isSelf: r.is_self,
    name: r.display_name ?? r.username ?? "Someone",
    username: r.username,
    hue: r.avatar_hue ?? 280,
    avatarUrl: r.avatar_url,
    track: asTrack(r.track),
    color: r.color ?? null,
    imageUrl: r.image_url ?? null,
  }));
}

/**
 * "18h left", "40m left", "ending".
 *
 * Derived from created_at rather than read from expires_at, which get_notes
 * does not return — set_note always sets it to exactly created_at + 24h.
 */
export function timeLeft(createdAt: string, now = Date.now()): string {
  const ends = new Date(createdAt).getTime() + DIARY_HOURS * 3_600_000;
  const ms = ends - now;
  if (!(ms > 0)) return "ending";
  const h = Math.floor(ms / 3_600_000);
  if (h >= 1) return `${h}h left`;
  const m = Math.max(1, Math.floor(ms / 60_000));
  return `${m}m left`;
}

/** Which page of each person you last looked at, by its created_at (kept on the device by each client). */
export type SeenMap = Record<string, string>;

/** Other people's diaries you have not looked at since they were written. */
export function unseen<T extends { userId: string; createdAt: string; isSelf?: boolean }>(
  entries: T[],
  seen: SeenMap
): T[] {
  return entries.filter((e) => !e.isSelf && seen[e.userId] !== e.createdAt);
}

/* ─── Who reacted to yours ─────────────────────────────────────────────── */

export type DiaryReaction = {
  userId: string;
  emoji: string;
  at: string;
  name: string;
  username: string | null;
  hue: number;
  avatarUrl: string | null;
};

/**
 * Reactions to YOUR current Diary, newest first.
 *
 * Only reactions whose note_created_at matches the Diary on screen: a
 * reaction row is kept per person, not per Diary, and is overwritten when
 * they react again — so without the match, yesterday's "❤️" would show under
 * today's page from someone who has not seen it.
 */
export const REACTIONS_SELECT =
  "emoji, created_at, reactor_id, profiles!note_reactions_reactor_id_fkey(display_name, username, avatar_hue, avatar_url)";

type ReactionRow = {
  emoji: string;
  created_at: string;
  reactor_id: string;
  profiles:
    | { display_name: string | null; username: string | null; avatar_hue: number | null; avatar_url: string | null }
    | { display_name: string | null; username: string | null; avatar_hue: number | null; avatar_url: string | null }[]
    | null;
};

export function toReactions(rows: ReactionRow[] | null | undefined): DiaryReaction[] {
  return (rows ?? [])
    .map((r) => {
      const p = Array.isArray(r.profiles) ? (r.profiles[0] ?? null) : r.profiles;
      return {
        userId: r.reactor_id,
        emoji: r.emoji,
        at: r.created_at,
        name: p?.display_name ?? p?.username ?? "Someone",
        username: p?.username ?? null,
        hue: p?.avatar_hue ?? 280,
        avatarUrl: p?.avatar_url ?? null,
      };
    })
    .sort((a, b) => b.at.localeCompare(a.at));
}

/** The star a hype shows as, beside the emoji people sent. */
export const HYPE = "⭐";

/**
 * Hypes on YOUR current page, as reactions with the star for an emoji — so
 * the tally and the who-sent-what list take both without a second shape.
 * Matched to the page on screen by note_created_at, like reactions.
 */
export const HYPES_SELECT =
  "created_at, note_created_at, hyper_id, profiles!note_hypes_hyper_id_fkey(display_name, username, avatar_hue, avatar_url)";

type HypeRow = Omit<ReactionRow, "emoji" | "reactor_id"> & { hyper_id: string };

export function toHypes(rows: HypeRow[] | null | undefined): DiaryReaction[] {
  return toReactions((rows ?? []).map((r) => ({ ...r, emoji: HYPE, reactor_id: r.hyper_id })));
}

/** "❤️ 3 · 😂 1", most-used first — the summary line under your page. */
export function reactionSummary(rs: DiaryReaction[]): { emoji: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const r of rs) counts.set(r.emoji, (counts.get(r.emoji) ?? 0) + 1);
  return [...counts]
    .map(([emoji, count]) => ({ emoji, count }))
    .sort((a, b) => b.count - a.count);
}

/* ─── Your archive ─────────────────────────────────────────────────────── */

export type ArchivedDiary = {
  text: string;
  audience: "mutual" | "close";
  track: Track | null;
  writtenAt: string;
  endedHow: "replaced" | "taken_down" | "expired";
  color: string | null;
  /** A photo page's photo. The archive has always carried it; nothing read it
   *  until the archive started showing pages as pages. */
  imageUrl: string | null;
};

type ArchiveRow = {
  text: string;
  audience: string;
  track: unknown;
  written_at: string;
  ended_how: string;
  color?: string | null;
  image_url?: string | null;
};

export function toArchive(rows: ArchiveRow[] | null | undefined): ArchivedDiary[] {
  return (rows ?? []).map((r) => ({
    text: r.text,
    audience: r.audience === "close" ? "close" : "mutual",
    track: asTrack(r.track),
    writtenAt: r.written_at,
    endedHow:
      r.ended_how === "replaced" || r.ended_how === "taken_down" ? r.ended_how : "expired",
    color: r.color ?? null,
    imageUrl: r.image_url ?? null,
  }));
}

/* ─── The archive, by when ─────────────────────────────────────────────── */

/** The piles the archive is kept in, newest first. */
export const ARCHIVE_PERIODS = ["Today", "This week", "This month", "Previous month", "Older"] as const;
export type ArchivePeriod = (typeof ARCHIVE_PERIODS)[number];

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/**
 * Which pile a page belongs to.
 *
 * Days first, then calendar months: a page from three days ago is "This week"
 * even when those three days crossed into a new month, because that is how
 * someone looking for it would think of it. Months are calendar months rather
 * than rolling thirty-day windows, so "Previous month" means the month before
 * this one and not "somewhere between 30 and 60 days ago".
 */
export function archivePeriod(writtenAt: string, now: Date = new Date()): ArchivePeriod {
  const at = new Date(writtenAt);
  // A page dated ahead of now — a phone whose clock runs behind the server's —
  // is the newest thing you have, not the oldest.
  if (at.getTime() > now.getTime() || sameDay(at, now)) return "Today";
  const days = (now.getTime() - at.getTime()) / 86_400_000;
  if (days < 7) return "This week";
  const months = (now.getFullYear() - at.getFullYear()) * 12 + (now.getMonth() - at.getMonth());
  if (months <= 0) return "This month";
  if (months === 1) return "Previous month";
  return "Older";
}

/**
 * The archive in its piles, newest first, with empty piles left out. A page
 * dated in the future — a phone whose clock runs behind the server's — counts
 * as today's rather than disappearing into "Older".
 */
export function archivePeriods(
  items: ArchivedDiary[],
  now: Date = new Date(),
): { label: ArchivePeriod; items: ArchivedDiary[] }[] {
  return ARCHIVE_PERIODS.map((label) => ({
    label,
    items: items.filter((i) => archivePeriod(i.writtenAt, now) === label),
  })).filter((g) => g.items.length > 0);
}

/* ─── Past pages, in words ─────────────────────────────────────────────── */

/** How a past page ended, on its shelf (the archive). Expired says nothing. */
export const ENDED_SHORT: Record<ArchivedDiary["endedHow"], string> = {
  expired: "",
  replaced: "Replaced",
  taken_down: "Taken down",
};

/** How a past page ended, once it is opened. */
export const ENDED_LONG: Record<ArchivedDiary["endedHow"], string> = {
  expired: "Ran its 24 hours",
  replaced: "Replaced by a newer page",
  taken_down: "Taken down",
};

/** When a past page went up, under it on the shelf. */
export function archiveDay(iso: string) {
  const d = new Date(iso);
  const days = Math.floor((Date.now() - d.getTime()) / 86_400_000);
  if (days < 1) return "Today";
  if (days < 2) return "Yesterday";
  if (days < 7) return d.toLocaleDateString(undefined, { weekday: "long" });
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: days > 300 ? "numeric" : undefined });
}

/** When a past page went up, at the top of it opened. */
export function pageDayAndTime(iso: string) {
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

/* ─── Stories ──────────────────────────────────────────────────────────── */

/** How long one Diary stays on screen before the next, when not held. */
export const STORY_MS = 6000;

/**
 * The order Diaries play in: ones you have not seen first, then newest. The
 * same order as the grid, so tapping the third card and swiping on reaches
 * the fourth — never a Diary the grid put somewhere else.
 */
export function storyOrder<T extends { userId: string; createdAt: string; isSelf?: boolean }>(
  entries: T[],
  fresh: ReadonlySet<string>
): T[] {
  return entries
    .filter((e) => !e.isSelf)
    .sort((a, b) => {
      const fa = fresh.has(a.userId) ? 1 : 0;
      const fb = fresh.has(b.userId) ? 1 : 0;
      if (fa !== fb) return fb - fa;
      return b.createdAt.localeCompare(a.createdAt);
    });
}

/**
 * The same order, started at one person's page — for opening Spotlight on
 * the page that was tapped elsewhere (the card floating in Messages). The
 * rest follow in their usual order and wrap round, so swiping on from there
 * reaches the page that was next where you tapped. Unknown or absent: as is.
 */
export function startFrom<T extends { userId: string }>(list: T[], userId: string | null | undefined): T[] {
  const i = userId ? list.findIndex((e) => e.userId === userId) : -1;
  return i <= 0 ? list : [...list.slice(i), ...list.slice(0, i)];
}

/**
 * Where "next" and "back" go. Past the last Diary is the end of the run
 * (null closes the viewer); back on the first stays on the first rather
 * than closing — a tap on the left edge is rarely a request to leave.
 */
export function stepStory(index: number, count: number, dir: 1 | -1): number | null {
  if (count <= 0) return null;
  const next = index + dir;
  if (next >= count) return null;
  return Math.max(0, next);
}

/* ─── The stack ────────────────────────────────────────────────────────── */

/**
 * The deck after the top card is swiped away: it goes to the back and the
 * next comes up. Swiping the other way (-1) brings the back card to the top,
 * so a card swiped by mistake is one swipe from coming back.
 */
export function cycleDeck<T>(deck: T[], dir: 1 | -1 = 1): T[] {
  if (deck.length < 2) return deck;
  return dir === 1 ? [...deck.slice(1), deck[0]] : [deck[deck.length - 1], ...deck.slice(0, -1)];
}

/**
 * Each card's own lean, in degrees — the same for a given person every time,
 * so a card does not change its tilt as the deck moves. Alternates in sign
 * by a hash of the id, between 2 and 5 degrees either way.
 */
export function cardTilt(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  h >>>= 0;
  const size = 2 + (h % 7) * 0.5; // 2, 2.5 … 5
  return (h >> 3) % 2 === 0 ? -size : size;
}

/** Reactions grouped by who sent them, newest first, with everything each sent (an emoji, a hype, or both). Moved from PageReactions.tsx. */
export function byPerson(reactions: DiaryReaction[]) {
  const people = new Map<string, DiaryReaction & { sent: string[] }>();
  for (const r of reactions) {
    const p = people.get(r.userId);
    if (p) p.sent.push(r.emoji);
    else people.set(r.userId, { ...r, sent: [r.emoji] });
  }
  return [...people.values()];
}

/**
 * Up to two faces for the toggle: other people first, then your own page,
 * then you — so there is always someone on it while there is a `me`.
 */
export function triggerFaces(
  pages: DiaryEntry[],
  me?: { name: string; hue: number; avatarUrl: string | null },
): { key: string; name: string; hue: number; avatarUrl: string | null }[] {
  const pick = (p: DiaryEntry) => ({ key: p.userId, name: p.name, hue: p.hue, avatarUrl: p.avatarUrl });
  const others = pages.filter((p) => !p.isSelf).slice(0, 2).map(pick);
  if (others.length > 0) return others;
  const mine = pages.find((p) => p.isSelf);
  if (mine) return [pick(mine)];
  return me ? [{ key: "me", name: me.name, hue: me.hue, avatarUrl: me.avatarUrl }] : [];
}
