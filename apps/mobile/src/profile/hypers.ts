/**
 * Your Hype buddies — the web's /hypers (src/lib/circles.ts fetchCircle +
 * src/components/profile/CircleList.tsx), decided here and drawn by
 * app/hypers.tsx. Same table (close_friends), same reads, same words.
 *
 * Takes the client as an argument: @/supabase pulls in Expo modules Vitest
 * cannot evaluate.
 */

export type HypePerson = {
  id: string;
  name: string;
  username: string | null;
  hue: number;
  avatarUrl: string | null;
};

type Result = { data: unknown; error: unknown };
type Chain = PromiseLike<Result> & {
  select(cols: string): Chain;
  eq(col: string, v: unknown): Chain;
  order(col: string, opts: { ascending: boolean }): Chain;
  limit(n: number): Chain;
  insert(row: Record<string, unknown>): PromiseLike<{ error: unknown }>;
  delete(): Chain;
};
export type HypersDb = { from(table: string): Chain };

const COLS = "id, display_name, username, avatar_hue, avatar_url";

/** The web's words. */
export const BLURB = "Your closest people. Their posts come first in the Hype buddies feed, and they're never told.";
export const EMPTY = {
  title: "No Hype buddies yet",
  text: "Pick a few below, or use the ··· menu on anyone's profile to add them as a Hype buddy.",
};

function toPerson(raw: unknown): HypePerson | null {
  const p = (Array.isArray(raw) ? raw[0] : raw) as Record<string, unknown> | null | undefined;
  if (!p) return null;
  return {
    id: p.id as string,
    name: (p.display_name as string) ?? (p.username as string) ?? "User",
    username: (p.username as string) ?? null,
    hue: (p.avatar_hue as number) ?? 280,
    avatarUrl: (p.avatar_url as string) ?? null,
  };
}

/**
 * Your list, newest first, up to 500. A refused read throws: the web draws
 * "No Hype buddies yet" over a failure, which reads as the list being lost.
 */
export async function loadHypers(db: HypersDb, viewerId: string): Promise<HypePerson[]> {
  const { data, error } = await db
    .from("close_friends")
    .select(`created_at, profile:profiles!close_friends_friend_id_fkey(${COLS})`)
    .eq("user_id", viewerId)
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) throw new Error("Couldn't load your Hype buddies.");
  return ((data ?? []) as Record<string, unknown>[]).flatMap((r) => {
    const p = toPerson(r.profile);
    return p ? [p] : [];
  });
}

/**
 * People you already know — who you follow, then who follows you, each once.
 * A refused side just suggests fewer, as on the web: suggestions are a
 * convenience, the list above them is the page.
 */
export async function loadSuggestions(db: HypersDb, viewerId: string): Promise<HypePerson[]> {
  const [following, followers] = await Promise.all([
    db.from("follows").select(`profiles:profiles!follows_following_id_fkey(${COLS})`).eq("follower_id", viewerId).limit(300),
    db.from("follows").select(`profiles:profiles!follows_follower_id_fkey(${COLS})`).eq("following_id", viewerId).limit(300),
  ]);
  const byId = new Map<string, HypePerson>();
  for (const side of [following, followers]) {
    if (side.error) continue;
    for (const row of (side.data ?? []) as Record<string, unknown>[]) {
      const p = toPerson(row.profiles);
      if (p && !byId.has(p.id)) byId.set(p.id, p);
    }
  }
  return [...byId.values()];
}

/** Suggestions not already in the list. */
export function unlisted(suggestions: HypePerson[], rows: HypePerson[]): HypePerson[] {
  const inList = new Set(rows.map((r) => r.id));
  return suggestions.filter((p) => !inList.has(p.id));
}

/** Add someone. Returns null when added, else the web's message. */
export async function addHyper(db: HypersDb, viewerId: string, person: HypePerson): Promise<string | null> {
  const { error } = await db.from("close_friends").insert({ user_id: viewerId, friend_id: person.id });
  return error ? "Couldn't add to your hypers." : null;
}

/** Remove someone. Returns null when removed, else the web's message. */
export async function removeHyper(db: HypersDb, viewerId: string, person: HypePerson): Promise<string | null> {
  const { error } = await db.from("close_friends").delete().eq("user_id", viewerId).eq("friend_id", person.id);
  return error ? "Couldn't remove from your hypers." : null;
}
