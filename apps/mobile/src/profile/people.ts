import { formatCount } from "@hypefy/core/format";
import { row, rows } from "@hypefy/core/query";

/**
 * Followers and following: the web's /u/[username]/[list] page and its
 * PeopleList (src/app/(app)/u/[username]/[list]/page.tsx,
 * src/components/profile/PeopleList.tsx), read as the signed-in user.
 *
 * One list read from either end of `follows`: followers are the rows whose
 * following_id is the person, joined to the follower's profile; following
 * the other way round. Newest first, PAGE at a time, keyset on created_at.
 * A private account you don't follow is locked, as its profile is.
 */

export const PAGE = 60;
export type List = "followers" | "following";

export type PersonRow = { id: string; name: string; username: string | null; hue: number; avatarUrl: string | null; at: string };

export type PeoplePage = {
  owner: { id: string; name: string };
  rows: PersonRow[];
  total: number;
  /** Who you follow, for each row's Follow chip. */
  iFollow: Set<string>;
  locked: boolean;
};

type Answer = { data: unknown; error: unknown; count?: number | null };
type Builder = PromiseLike<Answer> & {
  select(columns: string, options?: { count: "exact" }): Builder;
  eq(column: string, value: unknown): Builder;
  lt(column: string, value: unknown): Builder;
  order(column: string, options: { ascending: boolean }): Builder;
  limit(count: number): Builder;
  maybeSingle(): PromiseLike<Answer>;
};
export type PeopleClient = { from(table: string): Builder };

export function isList(value: unknown): value is List {
  return value === "followers" || value === "following";
}

/** Which end of `follows` holds the people listed, and which holds the owner. */
export function columnsFor(list: List): { join: string; match: string } {
  return list === "followers" ? { join: "follower_id", match: "following_id" } : { join: "following_id", match: "follower_id" };
}

function selectFor(list: List): string {
  return `created_at, profile:profiles!${columnsFor(list).join}(id, display_name, username, avatar_hue, avatar_url)`;
}

/** The web's row mapping: a missing profile is dropped, a missing name falls back to the handle, then "User". */
export function toPeople(data: unknown): PersonRow[] {
  if (!Array.isArray(data)) return [];
  return data.flatMap((r: Record<string, unknown>) => {
    const p = Array.isArray(r.profile) ? r.profile[0] : r.profile;
    if (!p) return [];
    const prof = p as Record<string, unknown>;
    return [
      {
        id: prof.id as string,
        name: (prof.display_name as string) ?? (prof.username as string) ?? "User",
        username: (prof.username as string) ?? null,
        hue: (prof.avatar_hue as number) ?? 280,
        avatarUrl: (prof.avatar_url as string) ?? null,
        at: r.created_at as string,
      },
    ];
  });
}

export async function loadPeople(db: PeopleClient, viewerId: string, username: string, list: List): Promise<PeoplePage | null> {
  const profile = row<{ id: string; display_name: string | null; username: string | null; is_private: boolean | null }>(
    await db.from("profiles").select("id, display_name, username, is_private").eq("username", username).maybeSingle(),
    "profiles",
  );
  if (!profile) return null;
  const isOwn = profile.id === viewerId;

  // A private account's connections are as private as its posts.
  let locked = false;
  if (profile.is_private && !isOwn) {
    const follow = row(
      await db.from("follows").select("follower_id").eq("follower_id", viewerId).eq("following_id", profile.id).maybeSingle(),
      "follows",
    );
    locked = !follow;
  }

  const [first, mine] = await Promise.all([
    locked
      ? Promise.resolve<Answer>({ data: [], error: null, count: 0 })
      : db
          .from("follows")
          .select(selectFor(list), { count: "exact" })
          .eq(columnsFor(list).match, profile.id)
          .order("created_at", { ascending: false })
          .limit(PAGE),
    db.from("follows").select("following_id").eq("follower_id", viewerId).limit(2000),
  ]);
  const people = toPeople(rows(first, `follows (${list})`));
  const iFollow = new Set(rows<{ following_id: string }>(mine, "follows (yours)").map((m) => m.following_id));
  return {
    owner: { id: profile.id, name: profile.display_name ?? username },
    rows: people,
    total: first.count ?? people.length,
    iFollow,
    locked,
  };
}

/** The next page, older than the last row shown. Throws on a refusal, so a blip never marks the list finished. */
export async function morePeople(db: PeopleClient, ownerId: string, list: List, cursor: string | undefined): Promise<PersonRow[]> {
  const answer = await db
    .from("follows")
    .select(selectFor(list))
    .eq(columnsFor(list).match, ownerId)
    .lt("created_at", cursor ?? new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(PAGE);
  return toPeople(rows(answer, `follows (${list}, more)`));
}

/** Whether the first page already holds everyone (the web's initial `done`). */
export function startsDone(loaded: number, total: number): boolean {
  return loaded >= total || loaded < PAGE;
}

/** Filters what is loaded by name or handle, as the web's search box. */
export function filterPeople(people: PersonRow[], q: string): PersonRow[] {
  const term = q.trim().toLowerCase();
  if (!term) return people;
  return people.filter((r) => r.name.toLowerCase().includes(term) || (r.username ?? "").toLowerCase().includes(term));
}

/** "Search 1.2K followers", or just "Search followers" when there are none left. */
export function searchPlaceholder(left: number, list: List): string {
  return `Search ${left > 0 ? formatCount(left) + " " : ""}${list}`;
}

/** The web's empty states, by search and by list. */
export function emptyCopy(searching: boolean, list: List): { title: string; text: string } {
  if (searching) return { title: "Nobody by that name", text: "Try a different name." };
  return list === "followers"
    ? { title: "No followers yet", text: "Share a post — followers find you fast here." }
    : { title: "Not following anyone", text: "Find your people in Discover." };
}
