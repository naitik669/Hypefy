import type { SupabaseClient, User } from "@supabase/supabase-js";
import { tolerate } from "./query";

/**
 * "Make it yours": the three things a new account is offered at the top of
 * Home, and how each is known to be done. Both clients draw it from here.
 */

/** An account is new for a week. After that Home is just Home. */
const NEW_MS = 7 * 24 * 60 * 60 * 1000;

/** On the account, not the device, so hiding it on the phone hides it on the website too. */
export const HIDE_FIRST_THINGS = { data: { first_things_hidden: true } } as const;

type Account = { created_at: string; user_metadata?: Record<string, unknown> };

export function isNewAccount(user: Account, now = Date.now()): boolean {
  return now - new Date(user.created_at).getTime() < NEW_MS;
}

export function wantsFirstThings(user: Account, now = Date.now()): boolean {
  return isNewAccount(user, now) && user.user_metadata?.first_things_hidden !== true;
}

/** Who to greet in Activity: a new account's name, or null for everyone else. */
export async function newcomerName(supabase: SupabaseClient): Promise<string | null> {
  const { user } = tolerate<{ user: User | null }>(await supabase.auth.getUser(), "who is signed in");
  if (!user || !isNewAccount(user)) return null;
  const me = tolerate(
    await supabase.from("profiles").select("display_name, username").eq("id", user.id).maybeSingle(),
    "a new account's name",
  ) as { display_name: string | null; username: string | null } | null;
  return me?.display_name ?? me?.username ?? null;
}

export type FirstState = {
  /** People followed, counted no further than three. */
  followed: number;
  hyped: boolean;
  posted: boolean;
};

/** Null when any of it could not be read: a card that says the wrong thing is worse than none. */
export async function loadFirstState(supabase: SupabaseClient, me: string): Promise<FirstState | null> {
  const [follows, hypes, posts, shots, shows] = await Promise.all([
    supabase.from("follows").select("following_id").eq("follower_id", me).limit(3),
    supabase.from("hypes").select("target_id").eq("user_id", me).limit(1),
    supabase.from("posts").select("id").eq("user_id", me).limit(1),
    supabase.from("shots").select("id").eq("user_id", me).limit(1),
    supabase.from("shows").select("id").eq("user_id", me).limit(1),
  ]);
  const failed = [follows, hypes, posts, shots, shows].find((r) => r.error);
  if (failed) {
    console.error("[first things] did not load", failed.error);
    return null;
  }
  const any = (r: { data: unknown[] | null }) => (r.data?.length ?? 0) > 0;
  return { followed: follows.data?.length ?? 0, hyped: any(hypes), posted: any(posts) || any(shots) || any(shows) };
}

export type FirstThing = { key: "follow" | "hype" | "post"; title: string; sub: string; done: boolean };

/** The rows, or nothing once all three are done. */
export function firstThings({ followed, hyped, posted }: FirstState): FirstThing[] {
  const follow = followed >= 3;
  if (follow && hyped && posted) return [];
  const row = (key: FirstThing["key"], title: string, sub: string, done: boolean) => ({ key, title, sub: done ? "Done" : sub, done });
  return [
    row("follow", "Follow three people", followed > 0 ? `${followed} of 3 so far.` : "Their posts fill your Home.", follow),
    row("hype", "Hype a post you like", "Tap the star under it.", hyped),
    row("post", "Post your first photo", "Or a Show, which is gone in a day.", posted),
  ];
}

/** Says a first thing may just have happened, so the card can look again. */
const watching = new Set<() => void>();
export function onFirstThing(then: () => void): () => void {
  watching.add(then);
  return () => {
    watching.delete(then);
  };
}
export function didFirstThing(): void {
  watching.forEach((then) => then());
}
