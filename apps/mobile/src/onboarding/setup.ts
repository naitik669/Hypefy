import { PROFILE_TAGS } from "@hypefy/core/profile";
import { usernameFromName } from "@hypefy/core/username-seed";
import { isOnlyDigits, isUsernameAllowed, USERNAME_ONLY_DIGITS } from "@hypefy/core/username";
import { APP_ORIGIN } from "@hypefy/core/profile-card";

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

export { PROFILE_TAGS, usernameFromName };

/** The web's avatar colour choices, in the web's order. */
export const HUES = [280, 200, 150, 30, 330, 95, 250, 10, 180, 45] as const;
export const MAX_TAGS = 3;
export const MAX_NAME = 30;
export const MAX_BIO = 160;

/** The web's link prefix: APP_ORIGIN without its scheme, then /u/. */
export const PROFILE_URL_PREFIX = `${APP_ORIGIN.replace(/^https?:\/\//, "")}/u/`;

export const STEPS = [
  { key: "name", label: "Name", optional: false },
  { key: "username", label: "Username", optional: false },
  { key: "avatar", label: "Photo", optional: true },
  { key: "bio", label: "Bio", optional: true },
  { key: "tags", label: "Tags", optional: true },
] as const;

/** Input steps plus the completion screen. */
export const TOTAL_STEPS = STEPS.length + 1;

export { isOnlyDigits, isUsernameAllowed, USERNAME_ONLY_DIGITS };

export type UsernameStatus = "idle" | "invalid" | "checking" | "available" | "taken";

export type SetupForm = {
  displayName: string;
  username: string;
  avatarHue: number;
  avatarUrl: string | null;
  bio: string;
  tags: string[];
};

/** What the field holds after a keystroke: lower case, allowed characters only. */
export function cleanUsername(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9_.]/g, "");
}

/** Where a username stands before anyone has been asked about it. */
export function statusBeforeChecking(u: string): UsernameStatus {
  if (u.length === 0) return "idle";
  return isUsernameAllowed(u) ? "checking" : "invalid";
}

/** Whether Next is allowed on this step. */
export function canAdvance(step: number, form: SetupForm, status: UsernameStatus): boolean {
  if (step === 0) return form.displayName.trim().length >= 2;
  if (step === 1) return isUsernameAllowed(form.username) && status === "available";
  return true;
}

/** Tapping a tag: on, off, or ignored at the cap. */
export function toggleTag(selected: string[], tag: string): string[] {
  return selected.includes(tag)
    ? selected.filter((t) => t !== tag)
    : [...selected, tag].slice(0, MAX_TAGS);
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

/** saveProfile's checks and its one update, with its words. */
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

  const { error } = await supabase
    .from("profiles")
    .update({
      username,
      display_name: form.displayName.trim(),
      bio: form.bio.trim() || null,
      profile_tags: form.tags,
      avatar_hue: form.avatarHue,
      avatar_url: form.avatarUrl ?? null,
      profile_completed: true,
    })
    .eq("id", userId);

  if (error) {
    if (error.code === "23505" || /duplicate|unique/i.test(error.message ?? "")) {
      return { ok: false, error: "That username is taken. Try another." };
    }
    return { ok: false, error: error.message || "Couldn't save your profile." };
  }
  return { ok: true };
}
