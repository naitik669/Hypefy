/**
 * The decisions the Studio tab on your own profile makes, kept out of the JSX
 * so a test can hand it rows and read the answer back.
 *
 * Studio is design D from the 8 Dec 2026 creator-insights canvas: your own
 * grid with a count on every tile, sortable by what did best, a tile opening
 * the "How it did" sheet. It reads creator_item_stats and creator_totals,
 * which already return only the signed-in user's own content (security
 * definer, filtered on auth.uid()), so nobody's numbers but your own can
 * reach it.
 */
import { num, type ItemRow } from "./creator-content";

/**
 * The orders Studio offers. Three, matching the design: who it reached,
 * what people did about it, and when.
 */
export const STUDIO_SORTS = [
  { key: "people", label: "Most people" },
  { key: "hyped", label: "Most hyped" },
  { key: "recent", label: "Newest" },
] as const;

export type StudioSort = (typeof STUDIO_SORTS)[number]["key"];

/**
 * The grid in the asked-for order, as a new array. Ties break on recency so
 * two tiles with the same count never swap places between renders.
 */
export function sortStudio(rows: readonly ItemRow[], by: StudioSort): ItemRow[] {
  const time = (r: ItemRow) => new Date(r.created_at).getTime();
  const newest = (a: ItemRow, b: ItemRow) => time(b) - time(a);
  if (by === "recent") return [...rows].sort(newest);
  const score = by === "people" ? (r: ItemRow) => num(r.reach) : (r: ItemRow) => num(r.hypes);
  return [...rows].sort((a, b) => score(b) - score(a) || newest(a, b));
}

/** The four figures across the top of Studio. */
export type StudioFigure = { key: string; label: string; value: number };

/**
 * Views, people, hypes and followers, all as counts over all time.
 *
 * One window for all four. creator_totals is all-time; putting a 28-day
 * follower change beside all-time views would read as one period when it
 * is two. Followers is the live count passed in, not a sum of anything.
 */
export function studioFigures(
  totals: Record<string, unknown> | null,
  followers: number | null,
): StudioFigure[] {
  const t = totals ?? {};
  return [
    { key: "views", label: "views", value: num(t.views as number | string | null) },
    { key: "people", label: "people", value: num(t.reach as number | string | null) },
    { key: "hypes", label: "hypes", value: num(t.hypes as number | string | null) },
    { key: "followers", label: "followers", value: num(followers) },
  ];
}

/** A file that is a video rather than a picture, judged by its extension. */
const VIDEO = /\.(mp4|mov|webm|m4v)(\?|#|$)/i;

/**
 * The picture a Studio tile shows, or null for a plain tile.
 *
 * creator_item_stats falls back to a Shot's video file when it has no
 * poster. Put in an <img> that is a broken image; put in a <video> it is a
 * download of the clip for a 120px square, which bandwidth cannot afford.
 * So a video gets no picture. A post photo gets its small copy where one
 * exists (postThumbUrl leaves older photos as they are).
 */
export function tileCover(
  row: Pick<ItemRow, "kind" | "cover">,
  thumb: (url: string) => string,
): string | null {
  const url = row.cover;
  if (!url || VIDEO.test(url)) return null;
  return row.kind === "post" ? thumb(url) : url;
}
