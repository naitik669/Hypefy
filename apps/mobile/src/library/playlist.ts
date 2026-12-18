import { toFolder, type Folder } from "@hypefy/core/folders";
import { FOLDER_ITEM_COLS, folderItem, type SavedItem } from "@hypefy/core/saved";
import type { PlaylistRole } from "@hypefy/core/playlists";

/**
 * One playlist: the web's /collections/[collectionId] page, read the same
 * way — the playlist row, everything in it (newest in first, 500 at most),
 * and your role in it; for a playlist someone shared with you, whose it is.
 *
 * Row security shows a playlist to its owner and to people who joined it,
 * so a missing row is "gone" or "not yours", and a role that is neither
 * owner nor editor (invited, not answered) sends you back to the Library,
 * where invitations are answered — the web's redirect. A refused read
 * throws, where the web's server page would draw an empty playlist.
 */

type Answer = { data: unknown; error: unknown };
type Chain = PromiseLike<Answer> & {
  select(cols: string): Chain;
  eq(col: string, v: unknown): Chain;
  order(col: string, opts: { ascending: boolean }): Chain;
  limit(n: number): Chain;
  maybeSingle(): PromiseLike<Answer>;
};
export type PlaylistDb = {
  from(table: string): Chain;
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<Answer>;
};

export const ITEMS_LIMIT = 500;

export type PlaylistPage =
  | { kind: "ready"; folder: Folder; items: SavedItem[]; role: PlaylistRole }
  | { kind: "gone" }
  | { kind: "not-member" };

type FolderRow = Parameters<typeof toFolder>[0] & { user_id: string };

export async function loadPlaylist(db: PlaylistDb, id: string): Promise<PlaylistPage> {
  const [folder, rows, role] = await Promise.all([
    db.from("collections").select("id, user_id, name, emoji, color, position, cover_url").eq("id", id).maybeSingle(),
    db.from("collection_items").select(FOLDER_ITEM_COLS).eq("collection_id", id).order("created_at", { ascending: false }).limit(ITEMS_LIMIT),
    db.rpc("collection_role", { p_collection: id }),
  ]);
  if (folder.error || rows.error || role.error) throw new Error("Couldn't load that playlist.");
  const row = folder.data as FolderRow | null;
  if (!row) return { kind: "gone" };
  if (role.data !== "owner" && role.data !== "editor") return { kind: "not-member" };
  let ownerUsername: string | null = null;
  if (role.data !== "owner") {
    const owner = await db.from("profiles").select("username").eq("id", row.user_id).maybeSingle();
    // Only the "by @name" line is lost: the playlist itself is fine.
    ownerUsername = owner.error ? null : ((owner.data as { username?: string | null } | null)?.username ?? null);
  }
  const items = ((rows.data ?? []) as Record<string, unknown>[]).flatMap((r) => folderItem(r) ?? []);
  return {
    kind: "ready",
    role: role.data,
    items,
    folder: toFolder({ ...row, item_count: items.length, covers: [], is_owner: role.data === "owner", owner_username: ownerUsername }),
  };
}

/** The count line under the name: "3 items · by @maya". */
export function countLine(n: number, owner: boolean, ownerUsername: string | null): string {
  return `${n} ${n === 1 ? "item" : "items"}${!owner && ownerUsername ? ` · by @${ownerUsername}` : ""}`;
}

export const PLAYLIST_EMPTY = {
  title: "Nothing in here yet",
  text: "Add posts and Shots from your Library. Add a sound from its page.",
};
