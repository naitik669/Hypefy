import { PROFILE_TAGS, pronounLabel, sanitizeInterests } from "@hypefy/core/profile";
import { LINK_PROBLEM, SIGNUP_BIO_MAX, SIGNUP_NAME_MAX, cleanUsername, signupLink } from "@hypefy/core/signup-flow";
import { isOnlyDigits, isUsernameAllowed, USERNAME_ONLY_DIGITS } from "@hypefy/core/username";

/**
 * Profile setup on the phone, without React, so the tests drive it.
 *
 * Ported from the web's SetupStepper and its saveProfile server action. The
 * phone cannot call a Next.js server action, so the same update is written
 * from here, under the same RLS and the same column grants (username,
 * display_name, bio, profile_tags, avatar_hue, avatar_url and
 * profile_completed are all granted to `authenticated`, read on live 14
 * Dec 2026). tests/mobile-setup.test.ts holds the web's rules and words
 * against these so the two cannot drift apart silently.
 */

export { PROFILE_TAGS, cleanUsername };

export const MAX_NAME = SIGNUP_NAME_MAX;
export const MAX_BIO = SIGNUP_BIO_MAX;

export { isOnlyDigits, isUsernameAllowed, USERNAME_ONLY_DIGITS };

export type UsernameStatus = "idle" | "invalid" | "checking" | "available" | "taken";

export type SetupForm = {
  displayName: string;
  username: string;
  avatarHue: number;
  avatarUrl: string | null;
  bannerUrl: string | null;
  bio: string;
  /** As typed; becomes the first button on the profile card. */
  link: string;
  tags: string[];
  interests: string[];
  pronouns: string | null;
};

/** Where a username stands before anyone has been asked about it. */
export function statusBeforeChecking(u: string): UsernameStatus {
  if (u.length === 0) return "idle";
  return isUsernameAllowed(u) ? "checking" : "invalid";
}

type Answer = { data?: unknown; error: { code?: string; message?: string } | null };
type Filter = PromiseLike<Answer> & {
  eq(column: string, value: unknown): Filter;
  maybeSingle(): PromiseLike<Answer>;
};
export type SetupClient = {
  from(table: string): {
    select(columns: string): Filter;
    update(row: Record<string, unknown>): Filter;
    insert(row: Record<string, unknown>): PromiseLike<Answer>;
  };
};

/** Is this username free for this person? A failed read is not "available". */
export async function checkUsername(
  supabase: SetupClient,
  username: string,
  userId: string,
): Promise<UsernameStatus> {
  if (!isUsernameAllowed(username)) return "invalid";
  const { data, error } = await supabase
    .from("profiles")
    .select("id")
    .eq("username", username)
    .maybeSingle();
  // The web reads only data here, so a failed read looks "available" and the
  // save is what refuses. Said as "checking" instead: Next stays off rather
  // than inviting a save that the unique index will turn down.
  if (error) return "checking";
  const row = data as { id?: string } | null;
  return row && row.id !== userId ? "taken" : "available";
}

/** saveProfile's checks, its update and its link, with its words. */
export async function saveSetup(
  supabase: SetupClient,
  userId: string,
  form: SetupForm,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!userId) return { ok: false, error: "Sign in to finish setting up." };
  const username = form.username.trim().toLowerCase();
  if (isOnlyDigits(username)) return { ok: false, error: USERNAME_ONLY_DIGITS };
  if (!isUsernameAllowed(username)) {
    return { ok: false, error: "Pick a valid username (3–20 chars, a–z 0–9 . _)." };
  }
  if (!form.displayName.trim()) return { ok: false, error: "Add a display name." };
  const link = signupLink(form.link);
  if (!link.ok) return { ok: false, error: LINK_PROBLEM };

  const { error } = await supabase
    .from("profiles")
    .update({
      username,
      display_name: form.displayName.trim(),
      bio: form.bio.trim() || null,
      profile_tags: form.tags,
      pronouns: pronounLabel(form.pronouns),
      interests: sanitizeInterests(form.interests),
      avatar_hue: form.avatarHue,
      avatar_url: form.avatarUrl ?? null,
      banner_url: form.bannerUrl ?? null,
      profile_completed: true,
    })
    .eq("id", userId);

  if (error) {
    if (error.code === "23505" || /duplicate|unique/i.test(error.message ?? "")) {
      return { ok: false, error: "That username is taken. Try another." };
    }
    return { ok: false, error: error.message || "Couldn't save your profile." };
  }
  if (link.link) {
    // After the profile, so a refusal here never leaves a link behind for the
    // next try to add twice.
    const { error: linkError } = await supabase
      .from("profile_links")
      .insert({ user_id: userId, label: link.link.label, url: link.link.url, position: 0 });
    if (linkError) {
      return { ok: false, error: "Your profile is saved, but the link isn't. Try again, or clear it and add it later." };
    }
  }
  return { ok: true };
}
