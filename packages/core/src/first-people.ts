import type { SupabaseClient } from "@supabase/supabase-js";
import { suggestedPeople, withoutExcludedPeople } from "./people-excluded";
import { tolerate } from "./query";

/** Someone to follow on the last step of sign-up. */
export type FirstPerson = {
  id: string;
  display_name: string | null;
  username: string | null;
  avatar_hue: number | null;
  avatar_url: string | null;
  bio: string | null;
  profile_tags: string[] | null;
  /** Up to three of their pictures, newest first. */
  photos: string[];
  /** What they have in common with the new account, from what both show on their profiles. */
  why: string | null;
};

/** "A creator, like you", for the first thing both say they do. Interests aren't on a profile, so they are never the reason given. */
export function likeYou(mine: string[], theirs: string[] | null): string | null {
  const both = theirs?.find((tag) => mine.includes(tag));
  return both ? `${/^[AEIOU]/.test(both) ? "An" : "A"} ${both.toLowerCase()}, like you` : null;
}

/** They are shown one screen each, so a dozen is plenty. */
const SHOWN = 12;

/**
 * Who a brand new account is offered: people like them first, then whoever
 * finished a profile most recently until there are a dozen. Recent people used
 * to come only when nobody matched, so picking interests could leave one face.
 */
export async function loadFirstPeople(supabase: SupabaseClient, me: string): Promise<FirstPerson[]> {
  type Row = Omit<FirstPerson, "photos" | "why">;
  let people = tolerate(await suggestedPeople<Row>(supabase as never, 20), "people like a new account") ?? [];

  if (people.length < SHOWN) {
    const follows = (tolerate(
      await supabase.from("follows").select("following_id").eq("follower_id", me),
      "who a new account follows",
    ) ?? []) as { following_id: string }[];
    let query = supabase
      .from("profiles")
      .select("id, display_name, username, avatar_hue, avatar_url, bio, profile_tags")
      .eq("profile_completed", true)
      .neq("id", me)
      .order("created_at", { ascending: false })
      .limit(20);
    if (follows.length > 0) query = query.not("id", "in", `(${follows.map((f) => f.following_id).join(",")})`);
    const recent = withoutExcludedPeople((tolerate(await query, "recent profiles") ?? []) as Row[], (p) => p.id);
    const already = new Set(people.map((p) => p.id));
    people = [...people, ...recent.filter((p) => !already.has(p.id))];
  }

  people = people.slice(0, SHOWN);
  if (people.length === 0) return [];
  const [photos, own] = await Promise.all([
    photosOf(supabase, people.map((p) => p.id)),
    supabase.from("profiles").select("profile_tags").eq("id", me).maybeSingle(),
  ]);
  const mine = (tolerate(own, "what a new account says it does") as { profile_tags: string[] | null } | null)?.profile_tags ?? [];
  return people.map((p) => ({ ...p, photos: photos.get(p.id) ?? [], why: likeYou(mine, p.profile_tags) }));
}

/** Each person's three newest pictures. RLS leaves out anyone whose posts are private. */
async function photosOf(supabase: SupabaseClient, ids: string[]): Promise<Map<string, string[]>> {
  const posts = tolerate(
    await supabase
      .from("posts")
      .select("user_id, image_url, image_urls")
      .in("user_id", ids)
      .or("image_url.not.is.null,image_urls.not.is.null")
      .order("created_at", { ascending: false })
      .limit(200),
    "pictures for the people to follow",
  );
  const out = new Map<string, string[]>();
  for (const post of (posts ?? []) as { user_id: string; image_url: string | null; image_urls: string[] | null }[]) {
    const src = post.image_urls?.[0] ?? post.image_url;
    const mine = out.get(post.user_id) ?? [];
    if (src && mine.length < 3) out.set(post.user_id, [...mine, src]);
  }
  return out;
}
