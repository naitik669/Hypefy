import { toFolder, type Folder, type FolderCover } from "@hypefy/core/folders";
import { toInvites, type PlaylistInvite } from "@hypefy/core/playlists";
import { parseTrack, type Track } from "@hypefy/core/track";
import { itemKey, type SavedItem } from "@hypefy/core/saved";

/**
 * The Library's playlists, invites and sounds: the three reads the web's
 * /library page makes beside the saved grid (get_folders, saved_sounds,
 * my_playlist_invites), in the same shapes, through core's own row readers.
 *
 * A refusal throws, as the first screenful of saved things does (see
 * load.ts): a shelf with no playlists on it reads as "you have none".
 *
 * Takes the client as an argument: @/supabase pulls in Expo modules Vitest
 * cannot evaluate.
 */

type Answer = { data: unknown; error: unknown };
type Chain = PromiseLike<Answer> & {
  select(cols: string): Chain;
  delete(): Chain;
  eq(col: string, v: unknown): Chain;
  order(col: string, opts: { ascending: boolean }): Chain;
  limit(n: number): Chain;
};
export type ShelfDb = {
  from(table: string): Chain;
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<Answer>;
};

/** The web page's limit on sounds read at once. */
export const SOUNDS_LIMIT = 200;

export type Shelf = { folders: Folder[]; sounds: Track[]; invites: PlaylistInvite[] };

export async function loadShelf(db: ShelfDb, userId: string): Promise<Shelf> {
  const [folders, sounds, invites] = await Promise.all([
    db.rpc("get_folders"),
    db.from("saved_sounds").select("track").eq("user_id", userId).order("created_at", { ascending: false }).limit(SOUNDS_LIMIT),
    db.rpc("my_playlist_invites"),
  ]);
  if (folders.error) throw new Error("Couldn't load your playlists.");
  if (sounds.error) throw new Error("Couldn't load your sounds.");
  if (invites.error) throw new Error("Couldn't load your invitations.");
  return {
    folders: ((folders.data ?? []) as Parameters<typeof toFolder>[0][]).map(toFolder),
    sounds: ((sounds.data ?? []) as { track: unknown }[]).flatMap((r) => parseTrack(r.track) ?? []),
    invites: toInvites(invites.data),
  };
}

/** get_folders again, after joining one: the web's refreshFolders. Null on a refusal. */
export async function reloadFolders(db: ShelfDb): Promise<Folder[] | null> {
  const res = await db.rpc("get_folders");
  if (res.error) return null;
  return ((res.data ?? []) as Parameters<typeof toFolder>[0][]).map(toFolder);
}

/**
 * "Everything"'s mosaic: the newest four saved things you can see. The web
 * takes them from the newest-first list when that is the order shown, else
 * from what is on screen.
 */
export function everythingCovers(newest: SavedItem[], onScreen: SavedItem[], hidden: Set<string>): FolderCover[] {
  const keep = (l: SavedItem[]) => l.filter((i) => !hidden.has(itemKey(i)));
  const n = keep(newest);
  return (n.length ? n : keep(onScreen)).slice(0, 4).map((i) => ({ kind: i.kind, thumb: i.thumb, video: i.video }));
}

/** The count under a shelf tile, and who shares it: FolderShelf's foot line. */
export function shareFoot(f: Pick<Folder, "isOwner" | "memberCount" | "ownerUsername">): string | null {
  if (!(f.memberCount > 0 || !f.isOwner)) return null;
  return f.isOwner ? String(f.memberCount + 1) : f.ownerUsername ? `@${f.ownerUsername}` : "Shared";
}

/** The web's words. */
export const SOUNDS_EMPTY = { title: "No sounds in your Library", text: "Tap the sound on any Shot, then the bookmark on its page." };
export const REMOVE_FAILED = "Couldn't remove that. Try again.";

/** The web's toast when a new order could not be saved. */
export const ORDER_FAILED = "Couldn't save that order";

/** The shelf in its new order, positions renumbered (the web's optimistic setFolders). */
export function applyOrder<F extends { id: string; position: number }>(folders: readonly F[], ids: readonly string[]): F[] {
  const byId = new Map(folders.map((f) => [f.id, f]));
  return ids.flatMap((id, i) => (byId.has(id) ? [{ ...byId.get(id)!, position: i }] : []));
}

/** Saves the order through reorder_folders (0075). False when refused. */
export async function saveOrder(db: ShelfDb, ids: readonly string[]): Promise<boolean> {
  const res = await db.rpc("reorder_folders", { p_ids: [...ids] });
  return !res.error;
}
