import { toArchive, type ArchivedDiary } from "@hypefy/core/spotlight";
import type { SpotlightClient } from "./load";

/**
 * Your past pages (web DiaryArchiveSheet): read with get_diary_archive and
 * deleted for good with forget_diary. Only you can read them; the archive
 * table has no policy that lets anyone else read a row, so that is the
 * database's doing, not this screen's.
 */

/** How many past pages are read, as the web reads. */
export const ARCHIVE_LIMIT = 200;

export const ARCHIVE_WORDS = {
  failed: "Couldn't load. Try again.",
  empty: "Pages you write end up here.",
  forget: "Gone for good — nobody can see this page now, including you.",
} as const;

export async function loadArchive(db: SpotlightClient): Promise<ArchivedDiary[] | null> {
  const got = await db.rpc("get_diary_archive", { p_limit: ARCHIVE_LIMIT });
  if (got.error) return null;
  return toArchive(got.data as never);
}

/** Delete one past page for good. True when the server did it. */
export async function forgetPage(db: SpotlightClient, writtenAt: string): Promise<boolean> {
  const { error } = await db.rpc("forget_diary", { p_written_at: writtenAt });
  return !error;
}

/** What is left on the shelf after a page is deleted. */
export function without(items: ArchivedDiary[] | null, writtenAt: string): ArchivedDiary[] {
  return (items ?? []).filter((i) => i.writtenAt !== writtenAt);
}
