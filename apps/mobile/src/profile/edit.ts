import { INTERESTS, PRONOUNS, pronounLabel, sanitizeInterests } from "@hypefy/core/profile";
import { ACCENTS, DEFAULT_ACCENT_ID } from "@hypefy/core/profile-accent";
import { avatarFilesOf } from "@hypefy/core/avatar-variants";
import { USERNAME_ONLY_DIGITS, isOnlyDigits, isUsernameAllowed, type SetupClient } from "../onboarding/setup";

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
 * Since 15 Dec 2026 it carries everything the web's form does: banner
 * (preset or photo), accent and interests as well.
 */

/** The web's edit form's avatar colours (EditProfileForm HUES): eight, not setup's ten. */
export const EDIT_HUES = [280, 200, 150, 30, 330, 95, 250, 10] as const;

/** The web's swatch: linear-gradient(140deg, hsl(h 75% 52%), hsl(h+50 70% 38%)). */
export function swatchStops(h: number): { from: { h: number; s: number; l: number }; to: { h: number; s: number; l: number } } {
  return { from: { h, s: 75, l: 52 }, to: { h: (h + 50) % 360, s: 70, l: 38 } };
}

/** The web's edit form allows five tags (setup allows three). */
export const MAX_EDIT_TAGS = 5;

export { PRONOUNS, INTERESTS };

export const EDIT_COLUMNS =
  "display_name, username, bio, profile_tags, pronouns, avatar_hue, avatar_url, banner_url, accent_id, interests, is_premium";

export type EditForm = {
  displayName: string;
  username: string;
  bio: string;
  tags: string[];
  pronouns: string | null;
  avatarHue: number;
  avatarUrl: string | null;
  bannerUrl: string | null;
  accentId: string | null;
  interests: string[];
};

type Row = {
  display_name: string | null;
  username: string | null;
  bio: string | null;
  profile_tags: string[] | null;
  pronouns: string | null;
  avatar_hue: number | null;
  avatar_url: string | null;
  banner_url: string | null;
  accent_id: string | null;
  interests: string[] | null;
  is_premium: boolean | null;
};

/** The form as the profile row has it, or an error to say. */
export async function loadEditable(
  supabase: SetupClient,
  userId: string,
): Promise<{ ok: true; form: EditForm; isPremium: boolean } | { ok: false; error: string }> {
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
      bannerUrl: row.banner_url,
      accentId: row.accent_id,
      interests: row.interests ?? [],
    },
    isPremium: !!row.is_premium,
  };
}

/** Chosen from a list, so turned off and on again is the same choice. */
const sameChoices = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));

/** Whether Save would write anything different: what leaving would lose. */
export function profileChanged(saved: EditForm, now: EditForm): boolean {
  return (
    now.displayName.trim() !== saved.displayName.trim() ||
    now.bio.trim() !== saved.bio.trim() ||
    now.username !== saved.username ||
    now.pronouns !== saved.pronouns ||
    now.avatarHue !== saved.avatarHue ||
    now.avatarUrl !== saved.avatarUrl ||
    now.bannerUrl !== saved.bannerUrl ||
    (now.accentId ?? DEFAULT_ACCENT_ID) !== (saved.accentId ?? DEFAULT_ACCENT_ID) ||
    !sameChoices(now.tags, saved.tags) ||
    !sameChoices(now.interests, saved.interests)
  );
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
      pronouns: pronounLabel(form.pronouns),
      // As the web's action: unknown interests dropped, a retired accent
      // falls back rather than refusing the rest of the edit.
      interests: sanitizeInterests(form.interests),
      accent_id: ACCENTS.some((a) => a.id === form.accentId) ? (form.accentId as string) : DEFAULT_ACCENT_ID,
      avatar_hue: form.avatarHue,
      avatar_url: form.avatarUrl ?? null,
      banner_url: form.bannerUrl ?? null,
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

/** Tapping an interest adds it, tapping it again takes it off; no limit, as the web's InterestPills. */
export function toggleInterest(selected: string[], interest: string): string[] {
  return selected.includes(interest) ? selected.filter((i) => i !== interest) : [...selected, interest];
}

/**
 * The storage path inside `bucket` a public URL points at, or null: the
 * web's ownedPath. Only a file under your own folder, which is also all the
 * storage policy lets you remove; an externally hosted picture is never one.
 */
export function ownedPath(url: string | null, bucket: string, userId: string): string | null {
  if (!url) return null;
  const marker = `/object/public/${bucket}/`;
  const at = url.indexOf(marker);
  if (at === -1) return null;
  const path = url.slice(at + marker.length).split("?")[0];
  return path.startsWith(`${userId}/`) ? path : null;
}

export type Replaced = { bucket: "avatars" | "banners"; paths: string[] };

/** What a replaced picture leaves behind: an avatar is two files, a banner one. */
export function replacedFiles(kind: "avatar" | "banner", url: string | null, userId: string): Replaced | null {
  const bucket = kind === "avatar" ? "avatars" : "banners";
  const path = ownedPath(url, bucket, userId);
  if (!path) return null;
  return { bucket, paths: kind === "avatar" ? avatarFilesOf(path) : [path] };
}

/**
 * The files to remove once Save has worked, per bucket: everything replaced
 * during this edit, never a file the saved profile now points at. The web
 * removes them only after Save, so leaving without saving never blanks a
 * profile that still points at the old file.
 */
export function staleFiles(replaced: readonly Replaced[], form: Pick<EditForm, "avatarUrl" | "bannerUrl">, userId: string): Replaced[] {
  const inUse = [
    ...avatarFilesOf(ownedPath(form.avatarUrl, "avatars", userId) ?? ""),
    ownedPath(form.bannerUrl, "banners", userId) ?? "",
  ];
  const out: Replaced[] = [];
  for (const bucket of ["avatars", "banners"] as const) {
    const gone = [...new Set(replaced.filter((r) => r.bucket === bucket).flatMap((r) => r.paths))].filter(
      (p) => !inUse.includes(p),
    );
    if (gone.length > 0) out.push({ bucket, paths: gone });
  }
  return out;
}
