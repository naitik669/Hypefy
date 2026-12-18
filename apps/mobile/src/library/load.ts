import {
  SAVED_POST_COLS,
  SAVED_SHOT_COLS,
  fetchSavedPage,
  foundItem,
  savedPost,
  savedShot,
  type SavedItem,
  type SavedOrder,
} from "@hypefy/core/saved";
import { count, rows } from "@hypefy/core/query";

/**
 * The Library's saved posts and Shots: the web's /library page and
 * SavedScreen (src/app/(app)/library/page.tsx,
 * src/components/saved/SavedScreen.tsx), read through core's saved module,
 * which is the web's own row mapping, paging and merge.
 *
 * The first screenful fails loudly (the web's server page quietly shows an
 * empty Library on a refused read, which reads as "you saved nothing");
 * later pages answer null on a failure, as the web's fetchSavedPage, so a
 * blip never marks a list finished.
 */

export const PAGE = 60;
export const SEARCH_LIMIT = 90;

type Answer = { data: unknown; error: unknown; count?: number | null };
type Builder = PromiseLike<Answer> & {
  select(columns: string, options?: { count: "exact"; head: true }): Builder;
  eq(column: string, value: unknown): Builder;
  in(column: string, values: string[]): Builder;
  order(column: string, options: { ascending: boolean }): Builder;
  limit(n: number): Builder;
  delete(): Builder;
};
export type LibraryClient = {
  from(table: string): Builder;
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<Answer>;
};

export type LibraryStart = {
  posts: SavedItem[];
  shots: SavedItem[];
  postsDone: boolean;
  shotsDone: boolean;
  /** Everything you saved, or null when a count was refused. */
  total: number | null;
};

export async function loadLibrary(db: LibraryClient, userId: string): Promise<LibraryStart> {
  const [p, s, pc, sc] = await Promise.all([
    db.from("saved_posts").select(SAVED_POST_COLS).eq("user_id", userId).order("created_at", { ascending: false }).limit(PAGE),
    db.from("saved_shots").select(SAVED_SHOT_COLS).eq("user_id", userId).order("created_at", { ascending: false }).limit(PAGE),
    db.from("saved_posts").select("post_id", { count: "exact", head: true }).eq("user_id", userId),
    db.from("saved_shots").select("shot_id", { count: "exact", head: true }).eq("user_id", userId),
  ]);
  const postRows = rows<Record<string, unknown>>(p, "saved_posts");
  const shotRows = rows<Record<string, unknown>>(s, "saved_shots");
  const posts = postRows.flatMap((r) => savedPost(r) ?? []);
  const shots = shotRows.flatMap((r) => savedShot(r) ?? []);
  let total: number | null = null;
  try {
    total = count({ count: pc.count ?? null, error: pc.error }, "saved_posts count") + count({ count: sc.count ?? null, error: sc.error }, "saved_shots count");
  } catch (e) {
    // Only the number is lost; the Library itself is fine.
    console.warn("[library] the count did not load", e);
  }
  // Done is judged on the rows asked for, not the items kept: a saved post
  // that was deleted since still took a place in the page.
  return { posts, shots, postsDone: postRows.length < PAGE, shotsDone: shotRows.length < PAGE, total };
}

/** The next page of one kind, from where the last ended; null on a failure. */
export function nextPage(db: LibraryClient, userId: string, kind: "post" | "shot", after: string | undefined, order: SavedOrder) {
  return fetchSavedPage(db as never, userId, kind, after, order, PAGE);
}

/** search_saved: your saved things by caption or by who posted them. */
export async function searchSaved(db: LibraryClient, q: string): Promise<SavedItem[]> {
  const answer = await db.rpc("search_saved", { p_q: q, p_limit: SEARCH_LIMIT });
  return rows<Parameters<typeof foundItem>[0]>(answer, "search_saved").map(foundItem);
}

/** The web's split: which ids are posts and which are Shots. */
export function splitItems(items: SavedItem[]): { posts: string[]; shots: string[] } {
  return {
    posts: items.filter((i) => i.kind === "post").map((i) => i.id),
    shots: items.filter((i) => i.kind === "shot").map((i) => i.id),
  };
}

/** Unsave: rows out of saved_posts and saved_shots. True when both went. */
export async function unsaveItems(db: LibraryClient, userId: string, items: SavedItem[]): Promise<boolean> {
  const { posts, shots } = splitItems(items);
  const [a, b] = await Promise.all([
    posts.length ? db.from("saved_posts").delete().eq("user_id", userId).in("post_id", posts) : Promise.resolve<Answer>({ data: null, error: null }),
    shots.length ? db.from("saved_shots").delete().eq("user_id", userId).in("shot_id", shots) : Promise.resolve<Answer>({ data: null, error: null }),
  ]);
  return !a.error && !b.error;
}

/** The web's empty-tab titles. */
export function emptyTitle(tab: "all" | "posts" | "shots"): string {
  return tab === "shots" ? "No Shots in your Library" : tab === "posts" ? "No posts in your Library" : "Nothing in your Library yet";
}
