import {
  PEOPLE_COLUMNS,
  PEOPLE_LIMIT,
  TAG_COLUMNS,
  TAG_SAMPLE,
  peopleFilter,
  rankPeople,
  tallyTags,
  type Suggestion,
} from "@hypefy/core/mention-suggest";

/**
 * What a tag on a Show might become, asked as the web's TagWriter asks:
 * people through the chat composer's search (core mention-suggest), tags
 * people already use, and places through the site's /api/places.
 *
 * Each takes what it talks to as an argument, so the tests drive it.
 */

/** As much of a supabase-js query chain as the two lookups use. */
type Chain = {
  select(columns: string): Chain;
  eq(column: string, value: unknown): Chain;
  or(filter: string): Chain;
  order(column: string, opts: { ascending: boolean }): Chain;
  limit(n: number): PromiseLike<{ data: unknown[] | null; error: unknown }>;
};
export type SuggestClient = { from(table: string): Chain };

export type PersonSuggestion = Extract<Suggestion, { kind: "mention" }>;
export type TagSuggestion = Extract<Suggestion, { kind: "hashtag" }>;

/** People for an @, best first. Nothing typed is nobody, as on the web. */
export async function suggestPeople(client: SuggestClient, typed: string): Promise<PersonSuggestion[]> {
  const q = typed.replace(/^@+/, "").toLowerCase();
  // The web's trigger is \w*: anything else ends the mention there.
  if (!q || !/^\w+$/.test(q)) return [];
  try {
    const res = await client
      .from("profiles")
      .select(PEOPLE_COLUMNS)
      .eq("profile_completed", true)
      .or(peopleFilter(q))
      .limit(PEOPLE_LIMIT);
    if (res.error) return [];
    return rankPeople(res.data as Parameters<typeof rankPeople>[0], q) as PersonSuggestion[];
  } catch {
    return [];
  }
}

/** Tags for a #, most used first; what was typed when nothing matches. */
export async function suggestTags(client: SuggestClient, typed: string): Promise<TagSuggestion[]> {
  const q = typed.replace(/^#+/, "");
  if (q && !/^\w+$/.test(q)) return [];
  try {
    const res = await client
      .from("posts")
      .select(TAG_COLUMNS)
      .order("created_at", { ascending: false })
      .limit(TAG_SAMPLE);
    if (res.error) return [];
    return tallyTags(res.data as { hashtags?: unknown }[] | null, q) as TagSuggestion[];
  } catch {
    return [];
  }
}

/** One place, as /api/places shapes it (src/lib/places.ts). */
export type Place = { name: string; area: string };

/** How long typing has to pause before a place is looked up (web PLACE_PAUSE_MS). */
export const PLACE_PAUSE_MS = 450;

export type PlaceFetch = (url: string, init: { headers: Record<string, string> }) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

/**
 * Places matching what was typed, from the site. The phone proves who it is
 * with its access token, as for GIFs; without one there is nothing to ask.
 * A slow or failed lookup is no suggestions: the place can still be typed.
 */
export async function suggestPlaces(args: {
  fetch: PlaceFetch;
  origin: string;
  token: string | null;
  query: string;
}): Promise<Place[]> {
  const q = args.query.trim();
  if (q.length < 2 || !args.token) return [];
  try {
    const res = await args.fetch(`${args.origin}/api/places?q=${encodeURIComponent(q)}`, {
      headers: { authorization: `Bearer ${args.token}` },
    });
    if (!res.ok) return [];
    const list = ((await res.json()) as { places?: unknown } | null)?.places;
    if (!Array.isArray(list)) return [];
    return list.flatMap((p) => {
      const o = p as { name?: unknown; area?: unknown };
      return typeof o?.name === "string" && o.name ? [{ name: o.name, area: typeof o.area === "string" ? o.area : "" }] : [];
    });
  } catch {
    return [];
  }
}
