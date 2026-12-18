/**
 * Scheduled — the web's /create/scheduled (page.tsx) and its ScheduledList,
 * decided here and drawn by app/create/scheduled.tsx. Same two reads, same
 * merge, same words, same cancel.
 *
 * Where the web's server render reads `postRows ?? []` and shows "Nothing
 * scheduled" over a refusal, this throws: telling someone nothing is waiting
 * when a post is about to go out is the one wrong answer this screen can give.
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
};
export type ScheduledDb = { from(table: string): Chain };

export type Scheduled = {
  id: string;
  caption: string | null;
  body: string | null;
  image: string | null;
  scheduledAt: string;
  kind: "post" | "shot";
};

type PostRow = { id: string; caption: string | null; body: string | null; image_urls: string[] | null; scheduled_at: string };
type ShotRow = { id: string; caption: string | null; poster_url: string | null; scheduled_at: string };

/** Soonest first, both kinds together: the web's sort. */
export function soonestFirst(list: Scheduled[]): Scheduled[] {
  return [...list].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
}

/**
 * Both kinds, merged by when they go up. A Shot you had scheduled and could
 * not see here would be one you could not cancel either (the web's words).
 */
export async function loadScheduled(db: ScheduledDb, viewerId: string): Promise<Scheduled[]> {
  const [posts, shots] = await Promise.all([
    db
      .from("scheduled_posts")
      .select("id, caption, body, image_urls, scheduled_at")
      .eq("user_id", viewerId)
      .order("scheduled_at", { ascending: true }),
    db
      .from("scheduled_shots")
      .select("id, caption, poster_url, scheduled_at")
      .eq("user_id", viewerId)
      .order("scheduled_at", { ascending: true }),
  ]);
  if (posts.error || shots.error) throw new Error("Couldn't load what you scheduled.");
  return soonestFirst([
    ...((posts.data ?? []) as PostRow[]).map((p) => ({
      id: p.id,
      caption: p.caption,
      body: p.body,
      image: (p.image_urls ?? [])[0] ?? null,
      scheduledAt: p.scheduled_at,
      kind: "post" as const,
    })),
    ...((shots.data ?? []) as ShotRow[]).map((s) => ({
      id: s.id,
      caption: s.caption,
      body: null,
      image: s.poster_url,
      scheduledAt: s.scheduled_at,
      kind: "shot" as const,
    })),
  ]);
}

/**
 * Cancel one: delete from the right table. Deleting a Shot's id from
 * scheduled_posts succeeds and removes nothing, so the row would quietly
 * publish anyway after the list had said it was cancelled (the web's words).
 * Returns the web's failure toast, or null.
 */
export async function cancelScheduled(db: ScheduledDb, item: Scheduled): Promise<string | null> {
  const table = item.kind === "shot" ? "scheduled_shots" : "scheduled_posts";
  const res = await db.from(table).delete().eq("id", item.id);
  return res.error ? "Couldn't cancel" : null;
}

/** The row's title: the web's `caption || body || "Post"`. */
export const titleOf = (item: Scheduled) => item.caption || item.body || "Post";

/** The web's relative half of the when line. */
export function relative(iso: string, now: number): string {
  const mins = Math.round((new Date(iso).getTime() - now) / 60000);
  return mins <= 0
    ? "publishing now"
    : mins < 60
      ? `in ${mins}m`
      : mins < 1440
        ? `in ${Math.round(mins / 60)}h`
        : `in ${Math.round(mins / 1440)}d`;
}

/** The web's whenLabel: "Dec 18, 3:05 PM · in 2h". */
export function whenLabel(iso: string, now: number): string {
  const d = new Date(iso);
  const day = d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return `${day} · ${relative(iso, now)}`;
}

export const EMPTY = {
  title: "Nothing scheduled",
  text: "Schedule a post from the composer and it'll wait here until it's due.",
};

/** The web's Undo toast words. */
export const CANCELLED = "Scheduled post cancelled";
