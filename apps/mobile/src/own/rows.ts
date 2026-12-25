import { TAG_LIMIT_MESSAGE, captionTagsOk } from "@hypefy/core/caption-tags";

/**
 * The reads and writes behind the owner's menus: a post's (web
 * PostActionsSheet and EditPostSheet) and a Show's (web ShowViewer's
 * deleteShow). Pin, archive and the comments switch are core's
 * post-controls; keeping a Show is core's show-keep.
 *
 * Every write asks its rows back, because one that RLS filters out succeeds
 * with none and no error, and "Post deleted" for a post that is still there
 * is the swallowed failure.
 *
 * Takes the database as an argument, so the tests drive it.
 */
export const OWN_WORDS = {
  postDeleted: "Post deleted",
  postDeleteFailed: "Couldn't delete post",
  archived: "Moved to your archive",
  pinned: "Pinned to your profile",
  unpinned: "Unpinned",
  commentsOff: "Comments are off for this post",
  commentsOn: "Comments are back on",
  editFailed: "Couldn't save that. Try again.",
  showDeleted: "Show deleted",
  showDeleteFailed: "Couldn't delete that Show. Try again.",
  showcaseFailed: "Couldn't update your showcase. Try again.",
} as const;

/** The web's EditPostSheet limits. */
export const EDIT_CAPTION_MAX = 300;
export const EDIT_BODY_MAX = 1000;

export const POST_STATE_COLUMNS = "comments_off, pinned_at";
export const POST_FILE_COLUMNS = "image_url, image_urls, media";
export const SHOW_FILE_COLUMNS = "media_url, poster_url";
export const SHOW_KEPT_COLUMNS = "id, removed_at";

type Answer = { data: unknown; error: { message?: string } | null };
type Chain = PromiseLike<Answer> & {
  select(cols: string): Chain;
  eq(col: string, v: unknown): Chain;
  maybeSingle(): PromiseLike<Answer>;
};
export type OwnDb = {
  from(table: string): {
    select(cols: string): Chain;
    update(row: Record<string, unknown>): Chain;
    delete(): Chain;
  };
};

const cameBack = (res: Answer) => !res.error && Array.isArray(res.data) && res.data.length > 0;

/** Pinned, and taking comments; null if that could not be read. */
export async function loadPostState(db: OwnDb, id: string): Promise<{ pinned: boolean; commentsOff: boolean } | null> {
  const res = await db.from("posts").select(POST_STATE_COLUMNS).eq("id", id).maybeSingle();
  if (res.error || !res.data) return null;
  const row = res.data as { comments_off?: boolean | null; pinned_at?: string | null };
  return { pinned: !!row.pinned_at, commentsOff: !!row.comments_off };
}

/** A post's words; `body` is missing on a read that did not ask for it. */
export type Words = { caption: string | null; body?: string | null };

/** The words as saved, trimmed and empty as null; or what to say. */
export async function savePostWords(
  db: OwnDb,
  id: string,
  typed: { caption: string; body: string },
): Promise<{ saved: Words } | { problem: string }> {
  const saved: Words = {
    caption: typed.caption.slice(0, EDIT_CAPTION_MAX).trim() || null,
    body: typed.body.slice(0, EDIT_BODY_MAX).trim() || null,
  };
  // The composer's own rule and words; the database refuses the seventh tag too.
  if (!captionTagsOk(`${saved.caption ?? ""} ${saved.body ?? ""}`)) return { problem: TAG_LIMIT_MESSAGE };
  const res = await db.from("posts").update(saved).eq("id", id).select("id");
  return cameBack(res) ? { saved } : { problem: OWN_WORDS.editFailed };
}

/** Deletes a row and hands back what names its files; null when nothing went. */
async function deleteRow(db: OwnDb, table: "posts" | "shows", id: string, files: string): Promise<unknown> {
  const res = await db.from(table).delete().eq("id", id).select(files);
  return cameBack(res) ? (res.data as unknown[])[0] : null;
}
export const deletePostRow = (db: OwnDb, id: string) => deleteRow(db, "posts", id, POST_FILE_COLUMNS);
export const deleteShowRow = (db: OwnDb, id: string) => deleteRow(db, "shows", id, SHOW_FILE_COLUMNS);

/** Whether a Show is on a Showcase, as the web's page reads it; null if that could not be read. */
export async function loadShowKept(db: OwnDb, showId: string): Promise<boolean | null> {
  const res = await db.from("showcase_items").select(SHOW_KEPT_COLUMNS).eq("show_id", showId);
  if (res.error || !Array.isArray(res.data)) return null;
  return (res.data as { removed_at: string | null }[]).some((i) => !i.removed_at);
}
