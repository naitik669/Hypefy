import type { SupabaseClient } from "@supabase/supabase-js";

export type MascotMood =
  | "hype"
  | "curious"
  | "friendly"
  | "confused"
  | "proud"
  | "watching"
  | "calm"
  | "shocked"
  | "sleepy"
  | "thinking"
  | "welcome";

export type Profile = {
  id: string;
  username: string | null;
  displayName: string | null;
  bio: string | null;
  avatarUrl: string | null;
  avatarHue: number | null;
  bannerUrl: string | null;
  anthem: unknown;
  interests: string[];
  /** Profile-surface accent; see ./profile-accent.ts. */
  accentId: string | null;
  profileTags: string[];
  /** One of PRONOUNS, or null for not said. */
  pronouns: string | null;
  /** Their place in the join order, for the Hypefy ID. Null before onboarding ends. */
  memberNo: number | null;
  /** When the account started, for the ID's "since". */
  joinedAt: string | null;
  profileCompleted: boolean;
  isVerified: boolean;
  isPremium: boolean;
  nameFont: string | null;
  nameGlow: string | null;
  avatarDecoration: string | null;
  isAdmin: boolean;
  suspendedAt: string | null;
  suspendedUntil: string | null;
  suspensionReason: string | null;
  /** Recorded server-side; null means we never asked. See migration 0053. */
  dateOfBirth: string | null;
};

/**
 * What a banner space shows with no photo in it: the app's own dark grey.
 *
 * The preset colour banners (Lime Pulse, Rainbow Glow and four others) were
 * removed on 23 Dec 2026 at Naitik's request, and a banner is now a photo or
 * nothing. `profiles.banner_id` still holds the old choices, and is still in
 * PUBLIC_PROFILE_COLUMNS because that list must equal the database's grant;
 * nothing draws, offers or writes it.
 */
export const EMPTY_BANNER = "#1a1a1a";

/**
 * An uploaded banner that is animated — animated banners come with Premium.
 * A GIF, or the animated WebP a GIF banner is re-encoded into on upload,
 * which keeps ".gif" in its name for exactly this check
 * (src/lib/banner-compress.ts).
 */
export function isGifBanner(url: string | null | undefined): boolean {
  return !!url && /\.gif(\.webp)?(\?|#|$)/i.test(url);
}

/** Selectable identity/role tags shown as pills on profile. */
export const PROFILE_TAGS = [
  "Developer",
  "Designer",
  "Creator",
  "Gamer",
  "Founder",
  "Student",
  "Artist",
  "Photographer",
  "Animator",
  "Editor",
  "Writer",
  "Musician",
  "Meme Creator",
] as const;

/**
 * What someone may put beside their handle.
 *
 * A fixed list, matched by a check constraint in migration 0137. Five
 * entries cover nearly everyone and fit on a card without wrapping; a
 * public free-text field would be another moderation surface. Adding a
 * sixth is one line here and one in the constraint.
 */
export const PRONOUNS = ["he/him", "she/her", "they/them", "he/they", "she/they"] as const;

export type Pronouns = (typeof PRONOUNS)[number];

/** Null for anything not on the list, so a retired value never reaches a card. */
export function pronounLabel(value?: string | null): string | null {
  return (PRONOUNS as readonly string[]).includes(value ?? "") ? (value as string) : null;
}

export const INTERESTS = [
  "Memes",
  "Music",
  "Gaming",
  "Design",
  "Startups",
  "Coding",
  "Anime",
  "Editing",
  "Art",
  "Fitness",
  "Study",
  "Tech",
  "Creators",
  "Movies",
] as const;

/**
 * Keep only real interests, deduped and capped.
 *
 * These reach the feed ranker, so an arbitrary client string would become
 * a ranking input nobody can see or audit. Unknown values are dropped
 * rather than rejected — a stale client sending a retired interest should
 * save the rest, not fail the whole edit.
 */
export function sanitizeInterests(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const allowed = INTERESTS as readonly string[];
  return [...new Set(input.filter((i): i is string => typeof i === "string"))]
    .filter((i) => allowed.includes(i))
    .slice(0, INTERESTS.length);
}

/** Deterministic avatar hue from a string id so users get a stable color. */
export function hueFromId(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 360;
  return h;
}

/**
 * Every column of `profiles` the app may read off the table, its own row or
 * anyone's. The rest (date of birth, admin, why an account is suspended, who
 * referred whom, notification preferences) are not readable there at all,
 * by anyone: see migration 0130. Their owner gets them from
 * getPrivateProfile.
 *
 * A new column has to be added here AND granted in a migration before it can
 * be read. `select("*")` on profiles is refused by the database.
 */
export const PUBLIC_PROFILE_COLUMNS =
  "id, username, display_name, bio, avatar_url, avatar_hue, banner_id, banner_url, current_vibe, interests, profile_completed, created_at, updated_at, profile_tags, is_private, dm_privacy, last_seen_at, show_activity, is_verified, anthem, hide_read_receipts, card_layout, card_theme, accent_id, suspended_at, suspended_until, is_premium, badge_revoked, name_font, name_glow, avatar_decoration, bubble_style, nameplate, banner_color_1, banner_color_2, profile_colors, show_hypes, member_no, pronouns";

/** The signed-in person's own private fields. */
export type PrivateProfile = {
  dateOfBirth: string | null;
  isAdmin: boolean;
  suspensionReason: string | null;
  notifPrefs: Record<string, unknown>;
  /** How many people joined with their invite. */
  referralCount: number;
  /** Who may reach them by writing @them. */
  mentionPrivacy: "everyone" | "following" | "nobody";
  /** Whether the creator dashboard is unlocked. Private: see 0208. */
  creatorMode: boolean;
};

/** What my_private_profile() hands back, read without trusting its shape. */
export function parsePrivateProfile(raw: unknown): PrivateProfile | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const prefs = r.notif_prefs;
  return {
    dateOfBirth: typeof r.date_of_birth === "string" ? r.date_of_birth : null,
    isAdmin: r.is_admin === true,
    suspensionReason: typeof r.suspension_reason === "string" ? r.suspension_reason : null,
    notifPrefs: prefs && typeof prefs === "object" && !Array.isArray(prefs) ? (prefs as Record<string, unknown>) : {},
    referralCount: typeof r.referral_count === "number" ? r.referral_count : 0,
    mentionPrivacy:
      r.mention_privacy === "following" || r.mention_privacy === "nobody" ? r.mention_privacy : "everyone",
    creatorMode: r.creator_mode === true,
  };
}

/** The signed-in person's private fields, or null when signed out or it failed. */
export async function getPrivateProfile(supabase: SupabaseClient): Promise<PrivateProfile | null> {
  const { data, error } = await supabase.rpc("my_private_profile");
  if (error) return null;
  return parsePrivateProfile(data);
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function mapProfile(row: any, mine: PrivateProfile | null): Profile {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    bio: row.bio,
    avatarUrl: row.avatar_url,
    avatarHue: row.avatar_hue,
    bannerUrl: row.banner_url,
    anthem: row.anthem ?? null,
    interests: row.interests ?? [],
    accentId: (row as { accent_id?: string | null }).accent_id ?? null,
    profileTags: row.profile_tags ?? [],
    pronouns: pronounLabel(row.pronouns),
    memberNo: typeof row.member_no === "number" ? row.member_no : null,
    joinedAt: row.created_at ?? null,
    profileCompleted: row.profile_completed ?? false,
    isVerified: row.is_verified ?? false,
    isPremium: row.is_premium ?? false,
    nameFont: row.name_font ?? null,
    nameGlow: row.name_glow ?? null,
    avatarDecoration: row.avatar_decoration ?? null,
    isAdmin: mine?.isAdmin ?? false,
    suspendedAt: row.suspended_at ?? null,
    suspendedUntil: row.suspended_until ?? null,
    suspensionReason: mine?.suspensionReason ?? null,
    dateOfBirth: mine?.dateOfBirth ?? null,
  };
}

/**
 * Fetch the signed-in user's profile (server or client supabase client).
 *
 * Pass `user` when the caller already has one. Server callers get it from
 * `currentUser()`, which is cached for the request — without it this
 * function makes its own `getUser()` call, and that is a round trip to
 * GoTrue on top of the one the caller already paid for. This file is
 * imported by client components, so it cannot reach for the cached helper
 * itself.
 */
export async function getProfile(
  supabase: SupabaseClient,
  user?: { id: string } | null,
): Promise<Profile | null> {
  if (user === undefined) {
    const { data } = await supabase.auth.getUser();
    user = data.user;
  }
  if (!user) return null;

  const [{ data }, mine] = await Promise.all([
    supabase.from("profiles").select(PUBLIC_PROFILE_COLUMNS).eq("id", user.id).maybeSingle(),
    getPrivateProfile(supabase),
  ]);

  return data ? mapProfile(data, mine) : null;
}
