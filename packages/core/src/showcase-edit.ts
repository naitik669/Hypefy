import type { SupabaseClient } from "@supabase/supabase-js";
import { storedFileOf, type StoredFile } from "@hypefy/core/media-release";
import { cleanTitle, positionChanges } from "@hypefy/core/showcase-board";

/**
 * Every change to a Showcase after it is made.
 *
 * Before this, a board could be made and never touched again: no rename, no
 * reorder, no adding or removing, no cover, no delete. Every function takes
 * its client (and the file releaser) as arguments so the tests drive them.
 *
 * Each returns null on success or a sentence to show the person. RLS is the
 * real boundary (0068: only the owner writes a board or its items); these
 * do not re-check ownership and do not need to.
 */

/**
 * A write that matched no row is a failure, not a success. Postgres reports
 * no error when RLS hides every row from an update or delete, and this
 * project has already shipped deletes that said "done" and removed nothing
 * (PR 136). So every write here asks for the ids it touched back.
 */
function touched(res: { error: unknown; data: unknown }): boolean {
  return !res.error && Array.isArray(res.data) && res.data.length > 0;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Client = SupabaseClient<any, any, any>;
type Release = (what: { files: StoredFile[] }) => Promise<boolean>;

/** The files among these URLs that only a board held, so they go with it. */
function filesOf(urls: readonly (string | null | undefined)[]): StoredFile[] {
  return urls.flatMap((u) => {
    const f = u ? storedFileOf(u) : null;
    return f ? [f] : [];
  });
}

export async function renameBoard(supabase: Client, boardId: string, raw: string): Promise<string | null> {
  const title = cleanTitle(raw);
  if (!title) return "A name needs 1 to 40 characters";
  const res = await supabase.from("showcases").update({ title }).eq("id", boardId).select("id");
  return touched(res) ? null : "Couldn't rename it, try again";
}

/**
 * Set the cover, or clear it with null (back to "the first item").
 *
 * A cover the person uploaded is a file only this board holds, so the old
 * one is released once the new one is stored. The release endpoint refuses
 * a file anything still references, so passing a cover that is also an
 * item's media is safe.
 */
export async function setBoardCover(
  supabase: Client,
  release: Release,
  boardId: string,
  next: string | null,
  previous: string | null,
): Promise<string | null> {
  const res = await supabase.from("showcases").update({ cover_url: next }).eq("id", boardId).select("id");
  if (!touched(res)) return "Couldn't change the cover, try again";
  if (previous && previous !== next) await release({ files: filesOf([previous]) });
  return null;
}

/** Store a new order. Only the rows whose position changed are written. */
export async function saveBoardOrder(
  supabase: Client,
  order: readonly string[],
  current: ReadonlyMap<string, number>,
): Promise<string | null> {
  const changes = positionChanges(order, current);
  const results = await Promise.all(
    changes.map((c) =>
      supabase.from("showcase_items").update({ position: c.position }).eq("id", c.id).select("id"),
    ),
  );
  return results.every(touched) ? null : "Couldn't save the new order, try again";
}

/** Take one item off. An upload's own file goes with it; a Show or Shot stays where it lives. */
export async function removeBoardItem(
  supabase: Client,
  release: Release,
  itemId: string,
  ownFile: string | null,
): Promise<string | null> {
  const res = await supabase.from("showcase_items").delete().eq("id", itemId).select("id");
  if (!touched(res)) return "Couldn't remove that, try again";
  if (ownFile) await release({ files: filesOf([ownFile]) });
  return null;
}

/** Add Shows and Shots at the end, in the order they were picked. */
export async function addBoardItems(
  supabase: Client,
  boardId: string,
  picks: readonly { kind: "show" | "shot"; id: string }[],
  nextPosition: number,
): Promise<string | null> {
  if (picks.length === 0) return null;
  const rows = picks.map((p, i) => ({
    showcase_id: boardId,
    kind: p.kind,
    position: nextPosition + i,
    show_id: p.kind === "show" ? p.id : null,
    shot_id: p.kind === "shot" ? p.id : null,
  }));
  const res = await supabase.from("showcase_items").insert(rows).select("id");
  return Array.isArray(res.data) && res.data.length === rows.length && !res.error
    ? null
    : "Couldn't add those, try again";
}

/**
 * Delete a board. Its items go by cascade; the Shows and Shots they point at
 * stay. Uploads and an uploaded cover existed only here, so they are released
 * after the row is gone (the endpoint refuses a file still referenced).
 */
export async function deleteBoard(
  supabase: Client,
  release: Release,
  boardId: string,
  ownFiles: readonly (string | null)[],
): Promise<string | null> {
  const res = await supabase.from("showcases").delete().eq("id", boardId).select("id");
  if (!touched(res)) return "Couldn't delete it, try again";
  const files = filesOf(ownFiles);
  if (files.length > 0) await release({ files });
  return null;
}

/** Set the colour and emoji (0229). Either may be null for none. */
export async function setBoardStyle(
  supabase: Client,
  boardId: string,
  style: { color: string | null; emoji: string | null },
): Promise<string | null> {
  const res = await supabase
    .from("showcases")
    .update({ color: style.color, emoji: style.emoji })
    .eq("id", boardId)
    .select("id");
  return touched(res) ? null : "Couldn't save that, try again";
}
