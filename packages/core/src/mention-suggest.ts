/**
 * What an @ or a # might become: people by handle or name, and tags people
 * already use, ranked.
 *
 * Moved from the web's useMentionHashtag (src/components/ui/MentionHashtagPicker.tsx,
 * 17 Dec 2026) so the phone's Show tag writer asks the same question and
 * ranks the answer the same way. The asking stays with each client; the
 * columns, the filter and the ranking live here.
 */

export type Suggestion =
  | { kind: "hashtag"; tag: string; count: number }
  | { kind: "mention"; id: string; username: string; display_name: string | null; avatar_hue: number | null; avatar_url: string | null };

/** How many recent posts' tags are tallied for a # suggestion. */
export const TAG_SAMPLE = 500;

/** The posts columns a # suggestion reads. */
export const TAG_COLUMNS = "hashtags";

/**
 * Tags from recent posts that start with what was typed, most used first.
 * Fetch recent posts (hashtags column only) and tally matches client-side:
 * no PostgREST operator supports "array element starts-with".
 */
export function tallyTags(rows: readonly { hashtags?: unknown }[] | null, query: string): Suggestion[] {
  const q = query.toLowerCase();
  const counts = new Map<string, number>();
  for (const row of rows ?? []) {
    for (const tag of (row.hashtags ?? []) as string[]) {
      const tl = tag.toLowerCase();
      if (!q || tl.startsWith(q)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  const sorted = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([tag, count]) => ({ kind: "hashtag" as const, tag, count }));
  // If no existing tags match the typed query, offer the raw query as a new tag
  return sorted.length ? sorted : q ? [{ kind: "hashtag", tag: q, count: 0 }] : [];
}

/** The profiles columns an @ suggestion reads. */
export const PEOPLE_COLUMNS = "id, username, display_name, avatar_hue, avatar_url";
export const PEOPLE_LIMIT = 20;

/**
 * Names as well as handles. Nobody remembers everyone's username, and the
 * handle is often nothing like the name on the profile — typing what you
 * call someone should find them. The trigger is \w* so the query cannot
 * carry a comma or a bracket into the filter. Anywhere in the name,
 * because a surname is a perfectly ordinary way to look for a person.
 */
export function peopleFilter(query: string): string {
  const q = query.toLowerCase();
  return `username.ilike.${q}*,display_name.ilike.*${q}*`;
}

type PersonRow = {
  id: string;
  username: string | null;
  display_name: string | null;
  avatar_hue: number | null;
  avatar_url: string | null;
};

/**
 * Handle first, then name-from-the-start, then the rest: typing someone's
 * exact handle should not rank below a stranger whose surname happens to
 * contain it.
 */
export function rankPeople(rows: readonly PersonRow[] | null, query: string): Suggestion[] {
  const q = query.toLowerCase();
  const rank = (p: PersonRow) => {
    const u = (p.username ?? "").toLowerCase();
    const d = (p.display_name ?? "").toLowerCase();
    if (u === q) return 0;
    if (u.startsWith(q)) return 1;
    if (d.startsWith(q)) return 2;
    return 3;
  };
  return (
    (rows ?? [])
      // A mention is a handle, so an account without one cannot be
      // offered however well its name matches.
      .filter((p): p is PersonRow & { username: string } => !!p.username)
      .sort((a, b) => rank(a) - rank(b) || a.username.length - b.username.length)
      .slice(0, 8)
      .map((p) => ({
        kind: "mention" as const,
        id: p.id,
        username: p.username,
        display_name: p.display_name,
        avatar_hue: p.avatar_hue ?? 280,
        avatar_url: p.avatar_url,
      }))
  );
}
