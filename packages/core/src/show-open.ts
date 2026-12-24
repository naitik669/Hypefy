/**
 * Which Shows a Show's page plays, and where it starts.
 *
 * The reel is the live Shows of the reel the Show belongs to (its author's
 * own, or its shared Show's). A Show that is no longer live is not in that
 * list: an archived one opened from Your Shows, or one kept past its day.
 * It used to fall back to the first live Show — somebody else's Show, or
 * another of yours — or, with nothing live, to "off air", so the archive
 * could not be watched. Now it plays alone, if it can still be read at
 * all; whether it can is the database's decision (RLS), not this one's.
 */
export async function openShowReel<T extends { id: string }>(
  live: T[],
  showId: string,
  fetchAlone: () => Promise<T | null>,
): Promise<{ shows: T[]; start: number } | null> {
  const at = live.findIndex((s) => s.id === showId);
  if (at >= 0) return { shows: live, start: at };
  const alone = await fetchAlone();
  return alone ? { shows: [alone], start: 0 } : null;
}
