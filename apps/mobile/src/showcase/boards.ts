import { tolerate } from "@hypefy/core/query";
import { boardLayers, showSong } from "@hypefy/core/show-layers";
import { boardEntries, type BoardEntry, type BoardRow } from "@hypefy/core/showcase-board";
import { boardCover, type BoardItem } from "@hypefy/core/showcase-cover";
import { colorHex, withStyleFallback } from "@hypefy/core/showcase-style";
import type { ReelShow } from "../shows/reel";

/**
 * Showcase boards, read as the web reads them: the rail on a profile
 * (src/components/showcase/ShowcaseRail.tsx) and one board played through
 * (src/app/(app)/showcase/[showcaseId]/page.tsx). The reading itself is
 * core's (boardEntries, boardCover, boardLayers), shared with the web, so
 * the two cannot disagree about which item is which or what the cover is.
 *
 * Each takes its client so the tests drive it.
 */

/** The web rail's select, with the style columns when the database has them. */
export function railColumns(withStyle: boolean): string {
  return `id, title, cover_url, position, created_at,${withStyle ? " color, emoji," : ""} showcase_items(media_url, poster_url, position, created_at, shows(media_url), shots(media_url, poster_url))`;
}

/** The web player's select, `layers` included so a kept Show keeps its stickers. */
export const BOARD_ITEM_COLUMNS =
  "id, kind, media_url, poster_url, caption, position, created_at, shows(id, media_url, poster_url, caption, created_at, track, layers), shots(id, media_url, poster_url, caption, created_at, track)";

export type Board = {
  id: string;
  title: string;
  cover: string | null;
  /** The cover is a video, so it is drawn from a frame. */
  coverIsVideo: boolean;
  count: number;
  /** The board's colour, as a ring round the cover. */
  ring: string | null;
  emoji: string | null;
};

type Result = PromiseLike<{ data: unknown; error: unknown }>;
type Chain = Result & {
  select(columns: string): Chain;
  eq(column: string, value: string): Chain;
  order(column: string): Chain;
  maybeSingle(): Result;
};
export type BoardClient = { from(table: "showcases" | "showcase_items" | "profiles"): Chain };

/** Someone's boards, in their order, as the rail draws them. */
export async function loadBoards(client: BoardClient, userId: string): Promise<Board[]> {
  const res = await withStyleFallback((withStyle) =>
    client.from("showcases").select(railColumns(withStyle)).eq("user_id", userId).order("position").order("created_at"),
  );
  const data = tolerate(res, "showcase rail");
  return ((data ?? []) as Record<string, unknown>[]).map((b) => {
    const items = (b.showcase_items ?? []) as BoardItem[];
    const { cover, coverIsVideo } = boardCover(b.cover_url as string | null, items);
    return {
      id: String(b.id),
      title: String(b.title ?? ""),
      cover,
      coverIsVideo,
      count: items.length,
      ring: colorHex(b.color as string | null),
      emoji: (b.emoji as string | null) ?? null,
    };
  });
}

export type PlayedBoard = {
  id: string;
  title: string;
  /** In board order, shaped as the Show viewer plays them. */
  items: ReelShow[];
  /** Which items are Shows: only they take a view, a hype or an answer (web `reactable`). */
  reactable: boolean[];
};

/**
 * One board, ready to play, or null when it is not there for you. RLS hides
 * a private account's boards from a non-follower, so "missing" and "not
 * yours" are the same answer, as on the web.
 */
export async function loadBoard(client: BoardClient, showcaseId: string): Promise<PlayedBoard | null> {
  const board = await client.from("showcases").select("id, user_id, title").eq("id", showcaseId).maybeSingle();
  if (board.error) throw new Error("That board didn't load.");
  const b = board.data as { id: string; user_id: string; title: string } | null;
  if (!b) return null;

  const [rowsRes, ownerRes] = await Promise.all([
    client.from("showcase_items").select(BOARD_ITEM_COLUMNS).eq("showcase_id", showcaseId).order("position").order("created_at"),
    client.from("profiles").select("display_name, username, avatar_hue, avatar_url").eq("id", b.user_id).maybeSingle(),
  ]);
  if (rowsRes.error) throw new Error("That board didn't load.");
  const owner = (tolerate(ownerRes, "board owner") ?? {}) as Record<string, unknown>;
  const author = {
    name: (owner.display_name as string) || (owner.username as string) || "User",
    username: (owner.username as string) ?? null,
    hue: typeof owner.avatar_hue === "number" ? owner.avatar_hue : 280,
    avatarUrl: (owner.avatar_url as string) ?? null,
  };

  const entries = boardEntries((rowsRes.data ?? []) as BoardRow[]);
  return {
    id: b.id,
    title: b.title,
    items: entries.map((e) => {
      // Only when the picture is the Show's own (core boardLayers says why).
      const layers = boardLayers(e.kind === "upload" ? e.media : null, e.show);
      return {
        id: e.playId,
        user_id: b.user_id,
        media_url: e.media,
        poster_url: e.thumb === e.media ? null : e.thumb,
        trim_start: null,
        trim_end: null,
        caption: e.caption,
        created_at: e.createdAt,
        layers,
        // What it plays, as the web's board player does (ShowViewer showSong).
        song: showSong(e.track, layers),
        author,
      };
    }),
    reactable: entries.map((e) => e.reactable),
  };
}

/** The web grid page's item select: no stickers, but when each Show's day ends. */
export const GRID_ITEM_COLUMNS =
  "id, kind, media_url, poster_url, caption, position, created_at, shows(id, media_url, poster_url, caption, created_at, expires_at), shots(id, media_url, poster_url, caption, created_at)";

export type BoardGrid = {
  id: string;
  userId: string;
  title: string;
  coverUrl: string | null;
  /** The board's colour key, for the owner's cover sheet. */
  color: string | null;
  emoji: string | null;
  username: string | null;
  entries: BoardEntry[];
  /** Whether colour and emoji can be saved (the style columns answered). */
  styling: boolean;
};

/**
 * A board as its own page (the web's /showcase/[id]/grid): its cover, its
 * owner's name and every item. Null when it is not there for you; a refused
 * read of the items throws, because the items are the page and must not
 * look like an empty board (the web's reason).
 */
export async function loadBoardGrid(client: BoardClient, showcaseId: string): Promise<BoardGrid | null> {
  const boardRes = await withStyleFallback((withStyle) =>
    client
      .from("showcases")
      .select(withStyle ? "id, user_id, title, cover_url, color, emoji" : "id, user_id, title, cover_url")
      .eq("id", showcaseId)
      .maybeSingle(),
  );
  if (boardRes.error) throw new Error("That board didn't load.");
  const b = boardRes.data as {
    id: string;
    user_id: string;
    title: string;
    cover_url: string | null;
    color?: string | null;
    emoji?: string | null;
  } | null;
  if (!b) return null;

  const [itemsRes, ownerRes] = await Promise.all([
    client.from("showcase_items").select(GRID_ITEM_COLUMNS).eq("showcase_id", showcaseId).order("position").order("created_at"),
    client.from("profiles").select("username").eq("id", b.user_id).maybeSingle(),
  ]);
  if (itemsRes.error) throw new Error("That board didn't load.");
  const owner = tolerate(ownerRes, "board owner") as { username?: string | null } | null;
  return {
    id: b.id,
    userId: b.user_id,
    title: b.title,
    coverUrl: b.cover_url ?? null,
    color: b.color ?? null,
    emoji: b.emoji ?? null,
    username: owner?.username ?? null,
    entries: boardEntries((itemsRes.data ?? []) as BoardRow[]),
    styling: boardRes.styling,
  };
}

/** The picture at the top of the page: the board's cover, else its first item (web `hero`). */
export function gridHero(coverUrl: string | null, entries: readonly BoardEntry[]): { src: string; isVideo: boolean } | null {
  if (coverUrl) return { src: coverUrl, isVideo: false };
  const first = entries[0];
  return first ? { src: first.thumb, isVideo: first.thumbIsVideo } : null;
}

/** "3 Shows", or "3 items" when not all of them are Shows (web `countLabel`). */
export function gridCount(entries: readonly BoardEntry[]): string {
  const n = entries.length;
  const allShows = entries.every((e) => e.kind === "show");
  return `${n} ${allShows ? (n === 1 ? "Show" : "Shows") : n === 1 ? "item" : "items"}`;
}

/** The board's address on the site, for Share (as the phone's other share links are written). */
export function boardLink(id: string): string {
  return `https://app.hypefy.chat/showcase/${id}`;
}
