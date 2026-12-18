import { parseArchive, setArchived, type ArchivedItem } from "@hypefy/core/post-controls";

/**
 * Your Archive — the web's /settings/archive (ArchiveList.tsx), decided here
 * and drawn by app/settings/archive.tsx. my_archive() is the one function
 * that can still see an archived post or Shot, and it only answers for the
 * person asking; set_archived puts one back.
 *
 * Takes the client as an argument: @/supabase pulls in Expo modules Vitest
 * cannot evaluate.
 */

export type ArchiveDb = {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
};

/** The web's words. */
export const NOTE = "Only you can see these. Put one back and it returns where it was, with its hypes and comments.";
export const EMPTY = {
  title: "Nothing archived",
  text: "Archive a post or Shot to take it off everything without deleting it. Only you can see what is here.",
};

/**
 * Everything you archived, newest first. A refused read throws, where the
 * web's core loadArchive answers []: "Nothing archived" over a failure tells
 * someone their posts are gone.
 */
export async function loadMyArchive(db: ArchiveDb): Promise<ArchivedItem[]> {
  const { data, error } = await db.rpc("my_archive");
  if (error) throw new Error("Couldn't load your archive.");
  return parseArchive(data);
}

/** Put one back, through core setArchived (the web's call and refusal words). */
export async function putBack(db: ArchiveDb, item: ArchivedItem): Promise<{ ok: boolean; notice: string }> {
  // core types the client as SupabaseClient; it only ever calls rpc.
  const problem = await setArchived(db as never, item.kind, item.id, false);
  if (problem) return { ok: false, notice: problem };
  return { ok: true, notice: item.kind === "shot" ? "Shot is back" : "Post is back" };
}

export function putBackLabel(item: ArchivedItem): string {
  return `Put this ${item.kind === "shot" ? "Shot" : "post"} back`;
}
