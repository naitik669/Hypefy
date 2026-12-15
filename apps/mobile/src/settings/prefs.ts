import { parsePrivateProfile } from "@hypefy/core/profile";
import { levelValue, type ActivityPrefs, type Level, type LevelKey } from "@hypefy/core/activity-prefs";
import { unmuteUser } from "@hypefy/core/feed-quiet";
import { tolerate } from "@hypefy/core/query";
import { rows } from "../query";

/**
 * What Settings → Privacy, Notifications and Topics you follow read and
 * write, as the web's pages do (src/app/(app)/settings/privacy,
 * notifications, topics and their components).
 *
 * Every function takes its client as an argument, so a test drives it with
 * a stub and sees the question asked. No react-native import, so Node can
 * load it.
 */

type Answer = { data: unknown; error: unknown };
/* eslint-disable @typescript-eslint/no-explicit-any */
type Db = any;
/* eslint-enable @typescript-eslint/no-explicit-any */

export type DmPrivacy = "everyone" | "following";
export type MentionPrivacy = "everyone" | "following" | "nobody";

export type PrivacyState = {
  isPrivate: boolean;
  dmPrivacy: DmPrivacy;
  showActivity: boolean;
  hideReadReceipts: boolean;
  showHypes: boolean;
  mentionPrivacy: MentionPrivacy;
};

/** The columns the web's Privacy page reads, and the defaults it falls back to. */
export const PRIVACY_COLUMNS = "is_private, dm_privacy, show_activity, hide_read_receipts, show_hypes";

/**
 * The profile row's own switches, plus the mention rule, which is nobody
 * else's business and so comes with the private fields, as on the web.
 *
 * Throws when the row cannot be read: drawing every switch at its default
 * would show a private account as public, and the next tap would make it so.
 */
export async function loadPrivacy(supabase: Db, userId: string): Promise<PrivacyState> {
  const [profile, mine] = await Promise.all([
    supabase.from("profiles").select(PRIVACY_COLUMNS).eq("id", userId).maybeSingle() as PromiseLike<Answer>,
    supabase.rpc("my_private_profile") as PromiseLike<Answer>,
  ]);
  if (profile.error) throw new Error("Couldn't load your privacy settings.");
  const p = (profile.data ?? {}) as Record<string, unknown>;
  const private_ = parsePrivateProfile(tolerate(mine, "my private profile"));
  return {
    isPrivate: p.is_private === true,
    dmPrivacy: p.dm_privacy === "following" ? "following" : "everyone",
    showActivity: p.show_activity !== false,
    hideReadReceipts: p.hide_read_receipts === true,
    showHypes: p.show_hypes !== false,
    mentionPrivacy: private_?.mentionPrivacy ?? "everyone",
  };
}

export type PrivacyPatch = {
  is_private?: boolean;
  dm_privacy?: DmPrivacy;
  mention_privacy?: MentionPrivacy;
  show_activity?: boolean;
  hide_read_receipts?: boolean;
  show_hypes?: boolean;
};

/** One switch, written to this person's own row; true when it saved. */
export async function savePrivacy(supabase: Db, userId: string, patch: PrivacyPatch): Promise<boolean> {
  const { error } = (await supabase.from("profiles").update(patch).eq("id", userId)) as Answer;
  return !error;
}

export type PersonRow = {
  /** The blocked_users row id for a block; the account id for a mute. */
  id: string;
  userId: string;
  name: string;
  username: string | null;
  hue: number;
  avatarUrl: string | null;
};

function one<T>(raw: unknown): T | null {
  if (Array.isArray(raw)) return (raw[0] as T) ?? null;
  return (raw as T) ?? null;
}

type ProfileBits = {
  display_name: string | null;
  username: string | null;
  avatar_hue: number | null;
  avatar_url: string | null;
};

/** Everyone you blocked, newest first, as the web's BlockedList reads them. */
export async function loadBlocked(supabase: Db, userId: string): Promise<PersonRow[]> {
  const res = (await supabase
    .from("blocked_users")
    .select("id, blocked_id, profiles:blocked_id(display_name, username, avatar_hue, avatar_url)")
    .eq("blocker_id", userId)
    .order("created_at", { ascending: false })) as Answer;
  return rows<{ id: string; blocked_id: string; profiles: unknown }>(res, "blocked accounts").map((r) => {
    const p = one<ProfileBits>(r.profiles);
    return {
      id: r.id,
      userId: r.blocked_id,
      name: p?.display_name ?? p?.username ?? "User",
      username: p?.username ?? null,
      hue: p?.avatar_hue ?? 280,
      avatarUrl: p?.avatar_url ?? null,
    };
  });
}

export async function unblock(supabase: Db, rowId: string): Promise<boolean> {
  const { error } = (await supabase.from("blocked_users").delete().eq("id", rowId)) as Answer;
  return !error;
}

/**
 * Everyone you muted, newest first. Two reads, as the web makes them: the
 * mutes, then the profiles. An account deleted since is left out — nothing
 * to show and nothing to unmute.
 */
export async function loadMuted(supabase: Db, userId: string): Promise<PersonRow[]> {
  const muted = (await supabase
    .from("muted_users")
    .select("muted_id, created_at")
    .eq("muter_id", userId)
    .order("created_at", { ascending: false })) as Answer;
  const ids = rows<{ muted_id: string }>(muted, "muted accounts").map((m) => m.muted_id);
  if (ids.length === 0) return [];
  const people = (await supabase
    .from("profiles")
    .select("id, display_name, username, avatar_hue, avatar_url")
    .in("id", ids)) as Answer;
  const byId = new Map(rows<ProfileBits & { id: string }>(people, "muted profiles").map((p) => [p.id, p]));
  return ids.flatMap((id) => {
    const p = byId.get(id);
    if (!p) return [];
    return [
      {
        id,
        userId: id,
        name: p.display_name ?? p.username ?? "User",
        username: p.username ?? null,
        hue: p.avatar_hue ?? 280,
        avatarUrl: p.avatar_url ?? null,
      },
    ];
  });
}

/** Core's unmute, the web's own. */
export function unmute(supabase: Db, userId: string, mutedId: string): Promise<boolean> {
  return unmuteUser(supabase, userId, mutedId);
}

/**
 * This person's notification choices: the same stored object the web's
 * Settings → Notifications and its Tune sheet edit. Throws when it cannot be
 * read, for the same reason as loadPrivacy — "All" drawn over a kind that is
 * really Off would switch it back on at the next tap.
 */
export async function loadNotifPrefs(supabase: Db): Promise<ActivityPrefs> {
  const res = (await supabase.rpc("my_private_profile")) as Answer;
  if (res.error) throw new Error("Couldn't load your notification settings.");
  return (parsePrivateProfile(res.data)?.notifPrefs ?? {}) as ActivityPrefs;
}

/**
 * One kind's level, through set_activity_pref, the door the web uses. The
 * server's merged copy comes back and is the truth (it carries what another
 * device changed); null when the save failed.
 */
export async function saveLevel(supabase: Db, key: LevelKey, level: Level): Promise<ActivityPrefs | null> {
  const res = (await supabase.rpc("set_activity_pref", { p_key: key, p_value: levelValue(level) })) as Answer;
  if (res.error) return null;
  return res.data && typeof res.data === "object" ? (res.data as ActivityPrefs) : {};
}

/** Messages stays a plain switch, through set_notif_pref, as on the web. */
export async function saveMessages(supabase: Db, on: boolean): Promise<ActivityPrefs | null> {
  const res = (await supabase.rpc("set_notif_pref", { p_key: "messages", p_on: on })) as Answer;
  if (res.error) return null;
  return res.data && typeof res.data === "object" ? (res.data as ActivityPrefs) : {};
}

/** The prefs as they look the moment a level is picked, before the server answers. */
export function withLevel(prefs: ActivityPrefs, key: LevelKey, level: Level): ActivityPrefs {
  const value = levelValue(level);
  const next: Record<string, unknown> = { ...prefs };
  if (value === null) delete next[key];
  else next[key] = value;
  return next as ActivityPrefs;
}

/** The kinds that have a level, the web's list and words. */
export const LEVEL_ITEMS: readonly { key: LevelKey; label: string; sub: string }[] = [
  { key: "hypes", label: "Hypes", sub: "On your posts, Shots and comments" },
  { key: "rehypes", label: "Rehypes", sub: "Someone passes your post or Shot on" },
  { key: "comments", label: "Comments", sub: "New comments and replies" },
  { key: "follows", label: "Follows", sub: "Someone starts following you" },
  { key: "mentions", label: "Mentions", sub: "Someone @mentions you" },
];

/** The tags this person follows, newest first. */
export async function loadTopics(supabase: Db, userId: string): Promise<string[]> {
  const res = (await supabase
    .from("hashtag_follows")
    .select("tag")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })) as Answer;
  return rows<{ tag: string }>(res, "followed topics").map((r) => r.tag);
}

/** toggle_hashtag_follow flips; from this list it can only unfollow. */
export async function unfollowTopic(supabase: Db, tag: string): Promise<boolean> {
  const { error } = (await supabase.rpc("toggle_hashtag_follow", { p_tag: tag })) as Answer;
  return !error;
}

/**
 * Whether this account has a device row to push to, as the web's native
 * shell asks it (src/lib/native-push.ts nativePushEnabled). A read that
 * fails is "off": the switch then offers to turn push on, which re-registers
 * and is harmless, rather than claiming a delivery that may not exist.
 */
export async function pushStored(supabase: Db, userId: string): Promise<boolean> {
  const res = (await supabase.from("push_devices").select("token").eq("user_id", userId).limit(1)) as Answer;
  const data = tolerate(res, "push devices");
  return Array.isArray(data) && data.length > 0;
}

/** The web's words for each way turning push on can end (PushToggle, native branch). */
export function pushFailureWords(result: "denied" | "unsupported" | "failed"): string {
  return result === "denied"
    ? "Notifications are off for Hypefy in your device settings."
    : "Couldn't register this device for notifications.";
}
