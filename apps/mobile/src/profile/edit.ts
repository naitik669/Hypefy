import { PRONOUNS, pronounLabel } from "@hypefy/core/profile";
import { USERNAME_SHAPE, type SetupClient } from "../onboarding/setup";

/**
 * Edit profile on the phone, without React, so the tests drive it.
 *
 * Ported from the web's EditProfileForm and its updateProfile server action
 * (src/app/(app)/settings/profile/actions.ts). The phone cannot call a
 * server action, so the same update is written from here under the same
 * RLS and column grants (every column below is granted UPDATE to
 * `authenticated`, read on live 14 Dec 2026). tests/mobile-edit-profile
 * holds the web's rules and words against these.
 *
 * Not here yet, and said rather than faked: banner, accent and interests.
 * The update sends only the columns this screen edits, so those keep
 * whatever the web set.
 */

/** The web's edit form allows five tags (setup allows three). */
export const MAX_EDIT_TAGS = 5;

export { PRONOUNS };

export const EDIT_COLUMNS = "display_name, username, bio, profile_tags, pronouns, avatar_hue, avatar_url";

export type EditForm = {
  displayName: string;
  username: string;
  bio: string;
  tags: string[];
  pronouns: string | null;
  avatarHue: number;
  avatarUrl: string | null;
};

type Row = {
  display_name: string | null;
  username: string | null;
  bio: string | null;
  profile_tags: string[] | null;
  pronouns: string | null;
  avatar_hue: number | null;
  avatar_url: string | null;
};

/** The form as the profile row has it, or an error to say. */
export async function loadEditable(
  supabase: SetupClient,
  userId: string,
): Promise<{ ok: true; form: EditForm } | { ok: false; error: string }> {
  const { data, error } = await supabase.from("profiles").select(EDIT_COLUMNS).eq("id", userId).maybeSingle();
  if (error) return { ok: false, error: error.message || "Couldn't load your profile." };
  const row = data as Row | null;
  if (!row) return { ok: false, error: "Couldn't find your profile." };
  return {
    ok: true,
    form: {
      displayName: row.display_name ?? "",
      username: row.username ?? "",
      bio: row.bio ?? "",
      tags: row.profile_tags ?? [],
      pronouns: pronounLabel(row.pronouns),
      avatarHue: row.avatar_hue ?? 200,
      avatarUrl: row.avatar_url,
    },
  };
}

/** Up to five; tapping a chosen one takes it off. */
export function toggleEditTag(selected: string[], tag: string): string[] {
  if (selected.includes(tag)) return selected.filter((t) => t !== tag);
  return selected.length >= MAX_EDIT_TAGS ? selected : [...selected, tag];
}

/** Tapping the chosen pronouns turns them off, as on the web. */
export function togglePronouns(current: string | null, picked: string): string | null {
  return current === picked ? null : picked;
}

/** updateProfile's checks and its one update, with its words. */
export async function saveProfileEdit(
  supabase: SetupClient,
  userId: string,
  form: EditForm,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!userId) return { ok: false, error: "You're signed out. Sign in and try again." };
  const username = form.username.trim().toLowerCase();
  if (!USERNAME_SHAPE.test(username)) {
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
      pronouns: pronounLabel(form.pronouns),
      avatar_hue: form.avatarHue,
      avatar_url: form.avatarUrl ?? null,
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
