import { tolerate } from "@hypefy/core/query";
import type { BoardEntry } from "@hypefy/core/showcase-board";
import type { StoredFile } from "@hypefy/core/media-release";
import { releaseOnServer, type ReleaseFetch } from "../media/release";

/**
 * Editing a Showcase from its grid page, as the owner: the web's
 * ShowcaseGrid (src/components/showcase/ShowcaseGrid.tsx) and the owner's
 * reads on its page (src/app/(app)/showcase/[showcaseId]/grid/page.tsx).
 * The writes themselves are core's showcase-edit, the web's own, so the
 * two clients change a board the same way; this is what sits around them.
 *
 * No React Native here, so the tests drive it.
 */

/** The web page's reads of what the owner can add. */
export const ADD_SHOW_COLUMNS = "id, media_url, poster_url, created_at";
export const ADD_SHOT_COLUMNS = "id, media_url, poster_url, created_at";
export const ADD_LIMIT = 60;

/** One of the owner's Shows or Shots that could join (web `Addable`). */
export type Addable = { kind: "show" | "shot"; id: string; media: string; poster: string | null };

/** The web's words for what isn't a write's own failure. */
export const EDIT_WORDS = {
  menuEmpty: "Nothing here yet. Use ⋯ to add Shows.",
  addEmpty: "Everything you can add is already here. Post a Show and it can join.",
  deleteBody:
    "The Showcase goes. Shows and Shots in it stay where they are. Shows that have ended go back to Your Shows, and leave 30 days after they ended unless another Showcase holds them.",
  removeTitle: "Remove this Show?",
  removeBody: "It ended more than 30 days ago, so unless another Showcase holds it, it will be deleted for good.",
} as const;

type Result = PromiseLike<{ data: unknown; error: unknown }>;
type Chain = Result & {
  select(columns: string): Chain;
  eq(column: string, value: string): Chain;
  order(column: string, options: { ascending: boolean }): Chain;
  limit(n: number): Chain;
};
export type AddableClient = { from(table: "shows" | "shots"): Chain };

/** The owner's Shows then Shots, newest first, 60 of each, as the web page reads them. */
export async function loadAddable(client: AddableClient, userId: string): Promise<Addable[]> {
  const [shows, shots] = await Promise.all([
    client.from("shows").select(ADD_SHOW_COLUMNS).eq("user_id", userId).order("created_at", { ascending: false }).limit(ADD_LIMIT),
    client.from("shots").select(ADD_SHOT_COLUMNS).eq("user_id", userId).order("created_at", { ascending: false }).limit(ADD_LIMIT),
  ]);
  const rows = (res: unknown) => (res ?? []) as Record<string, unknown>[];
  return [
    ...rows(tolerate(shows, "showcase addable shows")).map((s) => ({
      kind: "show" as const,
      id: String(s.id),
      media: String(s.media_url),
      poster: (s.poster_url as string | null) ?? null,
    })),
    ...rows(tolerate(shots, "showcase addable shots")).map((s) => ({
      kind: "shot" as const,
      id: String(s.id),
      media: String(s.media_url),
      poster: (s.poster_url as string | null) ?? null,
    })),
  ];
}

/**
 * What the Add sheet offers: everything not already on the board. A Shot's
 * item plays under its item id, so a Shot is matched by its media instead
 * (the web's reason, and its filter).
 */
export function addOptions(addable: readonly Addable[], entries: readonly BoardEntry[]): Addable[] {
  return addable.filter(
    (a) =>
      !entries.some((e) => e.kind === a.kind && e.playId === a.id) &&
      !(a.kind === "shot" && entries.some((e) => e.kind === "shot" && e.media === a.media)),
  );
}

/** Where added items start: after everything here, whatever positions it holds (web). */
export function nextPosition(entries: readonly unknown[], stored: ReadonlyMap<string, number>): number {
  return Math.max(entries.length - 1, ...Array.from(stored.values())) + 1;
}

/** The order as stored, for putting the grid back after a save fails. */
export function storedOrder<T extends { itemId: string }>(list: readonly T[], stored: ReadonlyMap<string, number>): T[] {
  return [...list].sort((a, b) => (stored.get(a.itemId) ?? 0) - (stored.get(b.itemId) ?? 0));
}

/** The grid's measures: three across, 4px gaps, 3:4 tiles (web grid-cols-3 gap-1 aspect-[3/4]). */
export type TileGrid = { tile: number; gap: number; cols: number };

export function tileHeight(g: TileGrid): number {
  return Math.round((g.tile * 4) / 3);
}

/**
 * Which tile a point in the grid is over, or -1 over a gap or past the end:
 * the phone's elementFromPoint(...).closest("[data-tile]").
 */
export function tileAt(x: number, y: number, g: TileGrid, count: number): number {
  if (x < 0 || y < 0) return -1;
  const h = tileHeight(g);
  const col = Math.floor(x / (g.tile + g.gap));
  const row = Math.floor(y / (h + g.gap));
  if (col >= g.cols) return -1;
  if (x - col * (g.tile + g.gap) > g.tile || y - row * (h + g.gap) > h) return -1;
  const i = row * g.cols + col;
  return i < count ? i : -1;
}

/**
 * The web's releaseMedia, as core's showcase-edit calls it ({ files }),
 * from the phone: signed with the access token (media/release.ts says why).
 */
export function phoneRelease(args: {
  fetch: ReleaseFetch;
  origin: string;
  token: () => Promise<string | null>;
}): (what: { files: StoredFile[] }) => Promise<boolean> {
  return async (what) =>
    releaseOnServer({ fetch: args.fetch, origin: args.origin, token: await args.token(), files: what.files });
}
