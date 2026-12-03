import { isVideoUrl } from "@/lib/video-mime";
import { SHOW_ARCHIVE_DAYS } from "@/lib/show-media";

const DAY_MS = 86_400_000;

/**
 * A Showcase board, worked out from its rows. Pure: no I/O, no DOM.
 *
 * The player (/showcase/[id]) and the grid page (/showcase/[id]/grid) both
 * read a board the same way, so the reading lives here once rather than
 * twice with a chance to disagree about which item is which.
 */

/** One showcase_items row with its source embedded, as both pages select it. */
export type BoardRow = {
  id: string;
  kind: "show" | "shot" | "upload" | string;
  media_url: string | null;
  poster_url: string | null;
  caption: string | null;
  position: number | null;
  created_at: string;
  shows: {
    id: string;
    media_url: string | null;
    poster_url?: string | null;
    caption: string | null;
    created_at: string;
    expires_at?: string | null;
    track?: unknown;
    layers?: unknown;
  } | null;
  shots: {
    id: string;
    media_url: string | null;
    poster_url: string | null;
    caption: string | null;
    created_at: string;
    track?: unknown;
  } | null;
};

/** An item ready to play or to draw as a tile. */
export type BoardEntry = {
  /** The showcase_items row. What edits act on. */
  itemId: string;
  /**
   * What the player keys its screens on and every hype, reply, view and
   * poll is written against.
   *
   * For a kept Show this is the SHOW's id, not the item's. It used to be
   * the item's, so a hype on a kept Show was written against an id no Show
   * has, and failed. A board cannot hold the same Show twice
   * (showcase_items_unique_show), so the Show's id is still unique here.
   */
  playId: string;
  kind: "show" | "shot" | "upload";
  media: string;
  /** A still for the grid, when one exists without decoding the video. */
  thumb: string;
  thumbIsVideo: boolean;
  caption: string | null;
  createdAt: string;
  track: unknown;
  /** The Show's own row, for its stickers; null for a Shot or an upload. */
  show: BoardRow["shows"];
  /**
   * Whether hype and reply apply. Only a Show has the rows they write to;
   * a Shot is hyped on its own screen, and an upload exists nowhere else.
   */
  reactable: boolean;
  /** An upload's own file, which only this board holds. Released with it. */
  ownFile: string | null;
  /** When a Show's day ends or ended. Null for anything else. */
  expiresAt: string | null;
};

/** Board order: position, then the order they were added. */
export function sortRows<T extends { position: number | null; created_at: string }>(rows: readonly T[]): T[] {
  return [...rows].sort(
    (x, y) =>
      (Number(x.position) || 0) - (Number(y.position) || 0) ||
      String(x.created_at).localeCompare(String(y.created_at)),
  );
}

/**
 * Rows to entries, in board order.
 *
 * A referenced Show or Shot that was deleted or moderated away comes back
 * null through the embed and is dropped rather than drawn as a gap.
 */
export function boardEntries(rows: readonly BoardRow[]): BoardEntry[] {
  return sortRows(rows).flatMap((r): BoardEntry[] => {
    const kind = r.kind === "show" || r.kind === "shot" ? r.kind : "upload";
    const src = kind === "show" ? r.shows : kind === "shot" ? r.shots : null;
    const media = (kind === "upload" ? r.media_url : src?.media_url) ?? null;
    if (!media) return [];

    const poster = r.poster_url ?? src?.poster_url ?? null;
    return [
      {
        itemId: r.id,
        playId: kind === "show" && r.shows ? r.shows.id : r.id,
        kind,
        media,
        thumb: poster ?? media,
        // A photo is never a video, whatever kind of item carries it (PR 158).
        thumbIsVideo: !poster && isVideoUrl(media),
        caption: r.caption ?? src?.caption ?? null,
        createdAt: src?.created_at ?? r.created_at,
        track: src?.track ?? null,
        show: kind === "show" ? r.shows : null,
        reactable: kind === "show",
        ownFile: kind === "upload" ? r.media_url : null,
        expiresAt: kind === "show" ? (r.shows?.expires_at ?? null) : null,
      },
    ];
  });
}

/** Where to start playing, from `?at=`: an index into the board, clamped. */
export function startIndex(at: string | string[] | undefined, length: number): number {
  const raw = Array.isArray(at) ? at[0] : at;
  const n = Number.parseInt(raw ?? "", 10);
  if (!Number.isFinite(n) || n < 0 || length === 0) return 0;
  return Math.min(n, length - 1);
}

/** The list with one entry moved from `from` to `to`. Out of range is a no-op. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) {
    return [...list];
  }
  const next = [...list];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/** The position each item must be written with to store this order. Only those that changed. */
export function positionChanges(
  order: readonly string[],
  current: ReadonlyMap<string, number>,
): { id: string; position: number }[] {
  return order.flatMap((id, position) => (current.get(id) === position ? [] : [{ id, position }]));
}

/** A board's title as stored: trimmed, 1 to 40 characters (showcases_title_len). Null if it cannot be. */
export function cleanTitle(raw: string): string | null {
  const t = raw.trim();
  if (t.length < 1 || t.length > 40) return null;
  return t;
}

/** How long a press must last, nearly still, to open the thumbnail strip. */
export const STRIP_HOLD_MS = 450;
/** How far a hold may drift and still be a hold. */
export const STRIP_HOLD_SLOP_PX = 14;

/**
 * Whether a press on a board's player was a hold that should open the strip.
 *
 * storyGesture already treats a long, still press as "nothing" (a hold to
 * look), so this only adds a decision on top of a press that moved nothing.
 */
export function wasStripHold(press: { dx: number; dy: number; ms: number }): boolean {
  return (
    press.ms >= STRIP_HOLD_MS &&
    Math.abs(press.dx) < STRIP_HOLD_SLOP_PX &&
    Math.abs(press.dy) < STRIP_HOLD_SLOP_PX
  );
}

/**
 * Whole days an ended Show has left in its owner's private archive, or null
 * while it is still up.
 *
 * Every Show goes to the archive (Your Shows) when its day ends and the
 * reaper deletes it SHOW_ARCHIVE_DAYS later (0181, /api/shows/reap),
 * unless a Showcase holds it. 0 means it goes at the next run.
 */
export function archiveDaysLeft(
  expiresAt: string | null | undefined,
  now: number = Date.now(),
  days: number = SHOW_ARCHIVE_DAYS,
): number | null {
  const t = expiresAt ? Date.parse(expiresAt) : NaN;
  if (!Number.isFinite(t) || t > now) return null;
  return Math.max(0, Math.ceil((t + days * DAY_MS - now) / DAY_MS));
}

/** Days left at which the archive countdown turns to a warning. */
export const ARCHIVE_WARN_DAYS = 3;

/** What an archive tile says: "In a Showcase", "12 days left", "Leaving today". */
export function archiveBadge(daysLeft: number, kept: boolean): { text: string; warn: boolean } {
  if (kept) return { text: "In a Showcase", warn: false };
  if (daysLeft <= 0) return { text: "Leaving today", warn: true };
  return {
    text: `${daysLeft} ${daysLeft === 1 ? "day" : "days"} left`,
    warn: daysLeft <= ARCHIVE_WARN_DAYS,
  };
}

/**
 * Whether taking this item off could delete it for good.
 *
 * An ended Show that leaves its last Showcase goes back to the archive for
 * whatever is left of its 30 days. Once those have run out, the reaper
 * takes it at the next run, so the page asks first. Inside the window it
 * just goes back to the archive, and says how long it has there.
 */
export function removalMayDelete(
  entry: Pick<BoardEntry, "kind" | "expiresAt">,
  now: number = Date.now(),
): boolean {
  // Only a Show carries expiresAt (boardEntries), so nothing else can match.
  return archiveDaysLeft(entry.expiresAt, now) === 0;
}

/**
 * The items that can be a cover.
 *
 * A cover is stored as a URL and always drawn as a picture (boardCover
 * treats an explicit cover as a still). A video item with no poster would
 * be a <video> file drawn as an <img>, which is the grey box again, so only
 * items with a real still are offered.
 */
export function coverChoices(entries: readonly BoardEntry[]): BoardEntry[] {
  return entries.filter((e) => !e.thumbIsVideo);
}
