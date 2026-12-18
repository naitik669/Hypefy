import { cleanFolderName, makeFolder, type Folder } from "@hypefy/core/folders";
import { itemKey, type SavedItem } from "@hypefy/core/saved";

/**
 * Making and changing playlists: the writes the web's SavedScreen,
 * FolderScreen and FolderAddPicker make, the same calls with the same
 * failure words, so the phone's sheets only draw.
 *
 * Takes the client as an argument: @/supabase pulls in Expo modules Vitest
 * cannot evaluate.
 */

type Answer = { data: unknown; error: { message?: string } | null };
type Chain = PromiseLike<Answer> & {
  select(cols: string): Chain;
  insert(row: Record<string, unknown>): Chain;
  update(row: Record<string, unknown>): Chain;
  delete(): Chain;
  eq(col: string, v: unknown): Chain;
  in(col: string, v: string[]): Chain;
  single(): PromiseLike<Answer>;
};
export type EditDb = {
  from(table: string): Chain;
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<Answer>;
};

export type FolderDraft = { name: string; emoji: string | null; color: string };

/** posts and Shots apart, as file_items and the deletes take them. */
export function split(items: SavedItem[]): { p_posts: string[]; p_shots: string[] } {
  return {
    p_posts: items.filter((i) => i.kind === "post").map((i) => i.id),
    p_shots: items.filter((i) => i.kind === "shot").map((i) => i.id),
  };
}

/** The editor's submit: the name it will save, or null while it will not do. */
export const draftName = (d: FolderDraft) => cleanFolderName(d.name);

/** Make one at the end of yours (core makeFolder). Null on a refusal. */
export function createPlaylist(db: EditDb, userId: string, draft: FolderDraft, after: Pick<Folder, "position">[]): Promise<Folder | null> {
  return makeFolder(db as never, userId, draft, after);
}

/** Name, emoji and colour. The web's words on a refusal, else null. */
export async function savePlaylist(db: EditDb, id: string, draft: FolderDraft): Promise<string | null> {
  const res = await db.from("collections").update({ name: draft.name, emoji: draft.emoji, color: draft.color }).eq("id", id);
  return res.error ? "Couldn't save that" : null;
}

/**
 * Delete one (only its owner can). `.select("id")` so a refusal, which row
 * security answers with no rows and no error, is not read as done.
 */
export async function deletePlaylist(db: EditDb, id: string): Promise<string | null> {
  const res = await db.from("collections").delete().eq("id", id).select("id");
  return res.error || !Array.isArray(res.data) || res.data.length === 0 ? "Couldn't delete that playlist" : null;
}

/** Make one picture the cover, or (null) go back to the newest. */
export async function setCover(db: EditDb, id: string, cover: string | null): Promise<string | null> {
  const res = await db.from("collections").update({ cover_url: cover }).eq("id", id);
  return res.error ? "Couldn't change the cover" : null;
}

/** Take things out of a playlist; they stay saved. */
export async function takeOut(db: EditDb, id: string, items: SavedItem[]): Promise<string | null> {
  const { p_posts, p_shots } = split(items);
  const none = Promise.resolve<Answer>({ data: null, error: null });
  const [a, b] = await Promise.all([
    p_posts.length ? db.from("collection_items").delete().eq("collection_id", id).in("post_id", p_posts) : none,
    p_shots.length ? db.from("collection_items").delete().eq("collection_id", id).in("shot_id", p_shots) : none,
  ]);
  return a.error || b.error ? "Couldn't take those out" : null;
}

/**
 * File things into a playlist (file_items). With `from`, they move out of
 * that one; without, they are added (the Library's Folder button).
 */
export async function fileInto(db: EditDb, target: string, items: SavedItem[], from?: string): Promise<string | null> {
  const res = await db.rpc("file_items", { p_folder: target, ...split(items), ...(from ? { p_from: from } : {}) });
  return res.error ? (from ? "Couldn't move those" : "Couldn't add to that playlist") : null;
}

/**
 * The Add picker's tap: put one thing in, or take it out, straight away. A
 * duplicate on the way in means it is already there, which is what was
 * wanted. The web's words on a refusal, else null.
 */
export async function toggleIn(db: EditDb, folderId: string, item: SavedItem, leaving: boolean): Promise<string | null> {
  const col = item.kind === "post" ? "post_id" : "shot_id";
  const res = leaving
    ? await db.from("collection_items").delete().eq("collection_id", folderId).eq(col, item.id)
    : await db.from("collection_items").insert({ collection_id: folderId, [col]: item.id });
  if (res.error && !/duplicate|unique/i.test(res.error.message ?? "")) return leaving ? "Couldn't take that out" : "Couldn't add that";
  return null;
}

/** The Add picker's ticks: everything already in the playlist. */
export const insideKeys = (items: SavedItem[]) => new Set(items.map(itemKey));

/** The web's toasts. */
export const words = {
  made: (name: string) => `Made ${name}`,
  added: (name: string) => `Added to ${name}`,
  moved: (name: string) => `Moved to ${name}`,
  deleted: (name: string) => `Deleted ${name}`,
  takenOut: (n: number) => (n === 1 ? "Taken out" : `Took out ${n}`),
  cover: (set: boolean) => (set ? "Cover set" : "Cover cleared"),
  makeFailed: "Couldn't make that playlist",
  deleteTitle: (name: string) => `Delete ${name}?`,
  deleteBody: "Everything in it stays in your Library. Anyone you shared it with loses it.",
};
