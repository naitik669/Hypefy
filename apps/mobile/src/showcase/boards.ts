import { tolerate } from "@hypefy/core/query";
import { boardLayers } from "@hypefy/core/show-layers";
import { boardEntries, type BoardRow } from "@hypefy/core/showcase-board";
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
    items: entries.map((e) => ({
      id: e.playId,
      user_id: b.user_id,
      media_url: e.media,
      poster_url: e.thumb === e.media ? null : e.thumb,
      trim_start: null,
      trim_end: null,
      caption: e.caption,
      created_at: e.createdAt,
      // Only when the picture is the Show's own (core boardLayers says why).
      layers: boardLayers(e.kind === "upload" ? e.media : null, e.show),
      author,
    })),
    reactable: entries.map((e) => e.reactable),
  };
}
