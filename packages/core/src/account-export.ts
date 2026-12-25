import { PUBLIC_PROFILE_COLUMNS } from "./profile";

/**
 * "Download your data": the person's own rows, gathered into one object.
 *
 * Read under RLS with their own session, so it can only ever contain what
 * they can already read about themselves. The database is an argument, so
 * both clients gather the same things and a test can drive it.
 */

type Answer = PromiseLike<{ data: unknown; error?: unknown }>;

type Rows = {
  eq(column: string, value: string): Rows;
  order(column: string): Rows;
  range(from: number, to: number): Answer;
  maybeSingle(): Answer;
};

/** The slice of the Supabase client this needs. */
export type ExportDb = {
  from(table: string): { select(columns: string): Rows };
  rpc(fn: string): Answer;
};

/** PostgREST's default cap on one response. */
export const EXPORT_PAGE = 1000;

/**
 * Page through a table until it stops returning rows.
 *
 * Every one of these used to be a single unpaginated select, and PostgREST
 * caps a response at 1000 rows by default. A heavy account got a file
 * labelled "your complete data" that quietly stopped at a thousand posts —
 * the worst kind of wrong, because it looks right. A page that could not be
 * read throws for the same reason.
 */
async function all(page: (from: number, to: number) => Answer): Promise<unknown[]> {
  const rows: unknown[] = [];
  for (let from = 0; ; from += EXPORT_PAGE) {
    const { data, error } = await page(from, from + EXPORT_PAGE - 1);
    if (error) throw error;
    const batch = Array.isArray(data) ? data : [];
    rows.push(...batch);
    if (batch.length < EXPORT_PAGE) return rows;
  }
}

/** Everything the download holds. */
export async function gatherExport(
  db: ExportDb,
  user: { id: string; email?: string | null },
  now: Date,
) {
  const own = (table: string, columns = "*", owner = "user_id") =>
    all((from, to) =>
      db.from(table).select(columns).eq(owner, user.id).order("created_at").range(from, to),
    );

  const [profile, posts, shots, shows, comments, following, followers, savedPosts, notes, followedHashtags, phone] =
    await Promise.all([
      // The table gives the public columns; the private ones (date of
      // birth, notification preferences) come the only way they can.
      Promise.all([
        db.from("profiles").select(PUBLIC_PROFILE_COLUMNS).eq("id", user.id).maybeSingle(),
        db.rpc("my_private_profile"),
      ]).then(([pub, mine]) => {
        if (pub.error) throw pub.error;
        if (mine.error) throw mine.error;
        return pub.data
          ? {
              ...pub.data,
              ...(mine.data && typeof mine.data === "object" && !Array.isArray(mine.data) ? mine.data : {}),
            }
          : null;
      }),
      own("posts"),
      own("shots"),
      own("shows"),
      own("comments"),
      own("follows", "following_id, created_at", "follower_id"),
      own("follows", "follower_id, created_at", "following_id"),
      own("saved_posts", "post_id, created_at"),
      own("notes"),
      own("hashtag_follows", "tag, created_at"),
      db.rpc("my_phone").then(({ data, error }) => {
        if (error) throw error;
        return data ?? null;
      }),
    ]);

  return {
    exportedAt: now.toISOString(),
    app: "Hypefy",
    account: { id: user.id, email: user.email, phone },
    profile,
    posts,
    shots,
    shows,
    comments,
    following,
    followers,
    savedPosts,
    notes,
    followedHashtags,
  };
}

/** The file's name, dated. */
export function exportFileName(now: Date): string {
  return `hypefy-export-${now.toISOString().slice(0, 10)}.json`;
}
