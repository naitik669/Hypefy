import { toFolder, type Folder } from "@hypefy/core/folders";

/**
 * Filing one post or Shot from its bookmark: the web's folder-store.ts.
 * Without React, so the tests drive it.
 */

type Answer = { data: unknown; error: { message?: string } | null };
export type FilingDb = {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<Answer>;
  from(table: string): { select(columns: string): { eq(column: string, value: string): PromiseLike<Answer> } };
};
export type FilingTarget = { post: string } | { shot: string };

/** Your folders, so that the fan opens the moment a hold lands. */
let kept: { userId: string; folders: Folder[] } | null = null;

export function forgetFolders() {
  kept = null;
}

/** Your folders and which of them this is in. Null when either could not be read: that is not "no folders". */
export async function loadFiling(db: FilingDb, userId: string, target: FilingTarget): Promise<{ folders: Folder[]; inside: Set<string> } | null> {
  try {
    const [folders, inside] = await Promise.all([readFolders(db, userId), readInside(db, target)]);
    return { folders, inside };
  } catch (e) {
    console.warn("[library] playlists did not load", e);
    return null;
  }
}

async function readFolders(db: FilingDb, userId: string): Promise<Folder[]> {
  if (kept?.userId === userId) return kept.folders;
  const { data, error } = await db.rpc("get_folders");
  if (error) throw new Error(error.message ?? "get_folders");
  const folders = ((data ?? []) as Parameters<typeof toFolder>[0][]).map(toFolder);
  kept = { userId, folders };
  return folders;
}

async function readInside(db: FilingDb, target: FilingTarget): Promise<Set<string>> {
  const from = db.from("collection_items").select("collection_id");
  const { data, error } = await ("post" in target ? from.eq("post_id", target.post) : from.eq("shot_id", target.shot));
  if (error) throw new Error(error.message ?? "collection_items");
  return new Set(((data ?? []) as { collection_id: string }[]).map((r) => r.collection_id));
}

/** File it in exactly `next`; filing saves it too (a trigger does that). */
export async function fileExactly(db: FilingDb, target: FilingTarget, next: Set<string>): Promise<boolean> {
  try {
    const { error } = await db.rpc("set_item_folders", { ...("post" in target ? { p_post: target.post } : { p_shot: target.shot }), p_folders: [...next] });
    return !error;
  } catch {
    return false;
  }
}

/** The counts beside the folders, in step with a filing change. */
export function recount(folders: Folder[], before: Set<string>, next: Set<string>): Folder[] {
  return folders.map((f) => {
    const by = Number(next.has(f.id)) - Number(before.has(f.id));
    return by === 0 ? f : { ...f, itemCount: Math.max(0, f.itemCount + by) };
  });
}

export function keepFolders(userId: string, folders: Folder[]) {
  kept = { userId, folders };
}

/** The first save explains the hold, once on this phone (the web's hypefy_save_hint_seen). */
export const HINT_FILE = "save-hint-seen.json";
type Files = { read(name: string): Promise<string | null>; write(name: string, text: string): Promise<void> };

/** Whether to show the hint now, noting that it has been shown. Never nags when it cannot tell. */
export async function firstSave(files: Files): Promise<boolean> {
  try {
    if ((await files.read(HINT_FILE)) !== null) return false;
    await files.write(HINT_FILE, "true");
    return true;
  } catch {
    return false;
  }
}
