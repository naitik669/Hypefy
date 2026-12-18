/**
 * What the author of a Shot can do to it from its sound card: the web's
 * "Your Shot" group and Delete Shot (ReelsFeed's saveCaption,
 * toggleShotShowcase, deleteShot). Archive and the Comments switch are
 * core's setArchived and setCommentsOff, called as the web calls them.
 *
 * Takes the database as an argument and imports nothing from React Native,
 * so the tests drive it.
 */

/** The web's caption box keeps the first 300 characters. */
export const CAPTION_MAX = 300;

/** The web's toasts for these, word for word. */
export const OWNER_WORDS = {
  captionSaved: "Caption saved",
  captionFailed: "Couldn't save that caption.",
  showcaseFailed: "Couldn't update your Showcase.",
  deleted: "Shot deleted",
  deleteFailed: "Couldn't delete that Shot.",
  archived: "Moved to your archive",
  commentsOff: "Comments are off for this Shot",
  commentsOn: "Comments are back on",
} as const;

type Answer = { data: unknown; error: { message?: string } | null };
type Chain = PromiseLike<Answer> & {
  select(cols: string): Chain;
  eq(col: string, v: unknown): Chain;
  maybeSingle(): PromiseLike<Answer>;
};
export type OwnerDb = {
  from(table: "shots"): {
    select(cols: string): Chain;
    update(row: Record<string, unknown>): Chain;
    delete(): Chain;
  };
};

/** Whether it is on your Showcase and taking comments; null if that could not be read. */
export async function loadOwnerState(db: OwnerDb, id: string): Promise<{ inShowcase: boolean; commentsOff: boolean } | null> {
  const res = await db.from("shots").select("in_showcase, comments_off").eq("id", id).maybeSingle();
  if (res.error || !res.data) return null;
  const row = res.data as { in_showcase?: boolean | null; comments_off?: boolean | null };
  return { inShowcase: !!row.in_showcase, commentsOff: !!row.comments_off };
}

/**
 * A new caption, trimmed; empty clears it. Returns what was saved, or
 * undefined if nothing was.
 *
 * The rows are asked back: an update RLS filters out succeeds with zero
 * rows and no error, and "Caption saved" for a caption that did not change
 * is the swallowed failure. (The web's saveCaption does not ask; its
 * showcase and delete do, for that reason.)
 */
export async function saveShotCaption(db: OwnerDb, id: string, text: string): Promise<{ caption: string | null } | undefined> {
  const next = text.slice(0, CAPTION_MAX).trim() || null;
  const res = await db.from("shots").update({ caption: next }).eq("id", id).select("id");
  if (res.error || !Array.isArray(res.data) || res.data.length === 0) return undefined;
  return { caption: next };
}

/** On your Showcase, or off it. False when nothing changed (the web's zero-rows check). */
export async function setShotShowcase(db: OwnerDb, id: string, on: boolean): Promise<boolean> {
  const res = await db.from("shots").update({ in_showcase: on }).eq("id", id).select("id");
  return !res.error && Array.isArray(res.data) && res.data.length > 0;
}

/** Deletes the row. Null when it went, else what to say (zero rows is a failure). */
export async function deleteShotRow(db: OwnerDb, id: string): Promise<string | null> {
  const res = await db.from("shots").delete().eq("id", id).select("id");
  if (res.error) return res.error.message || OWNER_WORDS.deleteFailed;
  if (!Array.isArray(res.data) || res.data.length === 0) return OWNER_WORDS.deleteFailed;
  return null;
}

/**
 * The web's deleteShot: deferred, not reversed. A Shot is a hard-deleted
 * row plus two files; once either is gone there is nothing to restore, so
 * the only honest Undo is one that stops it happening. Off the reel now,
 * the delete held for Undo's window; if the delete is refused it comes
 * back with the reason, and the files are released only after the row
 * has gone.
 */
export function deleteWithUndo(d: {
  drop: () => void;
  restore: () => void;
  remove: () => Promise<string | null>;
  release: () => void;
  schedule: (commit: () => Promise<void>) => () => void;
  offerUndo: (undo: () => void) => void;
  failed: (problem: string) => void;
}): void {
  d.drop();
  const cancel = d.schedule(async () => {
    const problem = await d.remove();
    if (problem) {
      d.restore();
      d.failed(problem);
      return;
    }
    d.release();
  });
  d.offerUndo(() => {
    cancel();
    d.restore();
  });
}
