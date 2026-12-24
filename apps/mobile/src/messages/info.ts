import { tolerate } from "@hypefy/core/query";
import { CHAT_THEMES, type ChatTheme } from "@hypefy/core/chat-looks";
import { unlocked } from "@hypefy/core/cosmetic-tiers";
import { mergeNicknames, tidyNickname, type Nicknames } from "@hypefy/core/nicknames";

/**
 * A chat's info page, from the phone: the web's /messages/[id]/info
 * (src/app/(app)/messages/[threadId]/info/page.tsx) and the writes its
 * ConversationInfo makes (src/components/messages/ConversationInfo.tsx),
 * with the nickname reads and rename of its useNicknames.
 *
 * Every function takes its client, so the tests drive them. Each write
 * returns whether it took; the screen says so either way, as the web does
 * ("Every write here says something").
 *
 * RLS is the boundary: only members read a chat, only admins change a
 * group (the RPCs check), so nothing here re-checks a role.
 */

export const INFO_MEMBER_COLUMNS = "user_id, role, muted_at, profiles(id, display_name, username, avatar_hue, avatar_url)";
export const INFO_CONVERSATION_COLUMNS = "type, title, avatar_url, vanish_mode, auto_delete_after, screenshot_alert_at, theme";

/** The only durations set_auto_delete accepts (the web's AUTO_DELETE_OPTIONS). */
export const AUTO_DELETE_OPTIONS: readonly { label: string; value: string | null }[] = [
  { label: "Off", value: null },
  { label: "24 hours", value: "24 hours" },
  { label: "7 days", value: "7 days" },
  { label: "30 days", value: "30 days" },
];

/** Postgres hands back "24:00:00" or "7 days": the option it is (the web's match). */
export function autoDeleteFrom(stored: string | null | undefined): string | null {
  return AUTO_DELETE_OPTIONS.find((o) => o.value && stored?.includes(o.value.split(" ")[0]))?.value ?? null;
}

export type RosterMember = {
  id: string;
  name: string;
  username: string | null;
  hue: number;
  avatarUrl: string | null;
  role: string;
};

export type ChatInfo = {
  isGroup: boolean;
  title: string;
  avatarUrl: string | null;
  peer: { id: string; username: string | null; hue: number } | null;
  members: RosterMember[];
  myRole: string;
  muted: boolean;
  vanishMode: boolean;
  autoDelete: string | null;
  screenshotAlert: boolean;
  /** The chat's theme id, or null for the default look. */
  theme: string | null;
};

type Answer = { data: unknown; error: unknown };
type Chain = PromiseLike<Answer> & {
  select(columns: string): Chain;
  eq(column: string, value: string): Chain;
  in(column: string, values: string[]): Chain;
  or(filter: string): Chain;
  limit(n: number): Chain;
  maybeSingle(): PromiseLike<Answer>;
  update(row: Record<string, unknown>): Chain;
};
export type InfoClient = {
  from(table: string): Chain;
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<Answer>;
};

type ProfileRow = { id: string; display_name: string | null; username: string | null; avatar_hue: number | null; avatar_url: string | null };
type MemberRow = { user_id: string; role: string | null; muted_at: string | null; profiles: ProfileRow | ProfileRow[] | null };

const prof = (m: MemberRow): ProfileRow | null => (Array.isArray(m.profiles) ? (m.profiles[0] ?? null) : m.profiles);
const nameOf = (p: ProfileRow) => p.display_name ?? p.username ?? "User";

/**
 * The page's reads, shaped as the web page shapes them. Null when the chat
 * is not yours: RLS returns no members to a non-member, which the web
 * treats as not found.
 */
export async function loadChatInfo(client: InfoClient, conversationId: string, me: string): Promise<ChatInfo | null> {
  const [membersRes, convRes] = await Promise.all([
    client.from("conversation_members").select(INFO_MEMBER_COLUMNS).eq("conversation_id", conversationId),
    client.from("conversations").select(INFO_CONVERSATION_COLUMNS).eq("id", conversationId).maybeSingle(),
  ]);
  const members = (tolerate(membersRes, "chat info members") ?? []) as MemberRow[];
  const mine = members.find((m) => m.user_id === me);
  if (!mine) return null;
  const conv = tolerate(convRes, "chat info") as Record<string, unknown> | null;

  const isGroup = conv?.type === "group";
  const others = members.filter((m) => m.user_id !== me).flatMap((m) => (prof(m) ? [prof(m)!] : []));
  const roster: RosterMember[] = members.flatMap((m) => {
    const p = prof(m);
    if (!p) return [];
    return [{ id: p.id, name: nameOf(p), username: p.username ?? null, hue: p.avatar_hue ?? 280, avatarUrl: p.avatar_url ?? null, role: m.role ?? "member" }];
  });
  const peer = others[0] ?? null;
  const title = isGroup
    ? (conv?.title as string) || others.slice(0, 3).map(nameOf).join(", ")
    : peer
      ? nameOf(peer)
      : "User";

  return {
    isGroup,
    title,
    avatarUrl: isGroup ? ((conv?.avatar_url as string | null) ?? null) : (peer?.avatar_url ?? null),
    peer: peer ? { id: peer.id, username: peer.username ?? null, hue: peer.avatar_hue ?? 280 } : null,
    members: roster,
    myRole: mine.role ?? "member",
    muted: !!mine.muted_at,
    vanishMode: !!conv?.vanish_mode,
    autoDelete: autoDeleteFrom(conv?.auto_delete_after as string | null),
    screenshotAlert: !!conv?.screenshot_alert_at,
    theme: typeof conv?.theme === "string" && conv.theme ? conv.theme : null,
  };
}

/**
 * What this person can theme a chat with, as the web page reads it: their
 * Premium and the shop items they have bought. A refused read counts as
 * neither, which offers the free themes only — never one they would be
 * refused.
 */
export async function loadThemeAccess(client: InfoClient, me: string): Promise<{ isPremium: boolean; owned: string[] }> {
  const [mineRes, boughtRes] = await Promise.all([
    client.from("profiles").select("is_premium").eq("id", me).maybeSingle(),
    client.from("purchases").select("product_id").eq("user_id", me),
  ]);
  const mine = tolerate(mineRes, "your Premium") as { is_premium?: boolean | null } | null;
  const bought = (tolerate(boughtRes, "your purchases") ?? []) as { product_id: string }[];
  return { isPremium: mine?.is_premium === true, owned: bought.map((b) => b.product_id) };
}

/**
 * The themes the phone offers: the ones you can use, and the chat's own.
 * Why locked ones are left out is written in ThemePicker.tsx.
 */
export function themesOffered(current: string | null, isPremium: boolean, owned: string[]): ChatTheme[] {
  return CHAT_THEMES.filter((t) => t.id === current || unlocked(t.tier, t.id, owned, isPremium));
}

/**
 * Set the chat's theme, or null for the default (web ChatThemePicker.pick).
 * Everyone in the chat sees it, and the server prints who changed it.
 */
export async function setChatTheme(
  client: InfoClient,
  conversationId: string,
  themeId: string | null,
): Promise<{ ok: true } | { ok: false; problem: string }> {
  const { error } = await client.rpc("set_chat_theme", { p_conversation_id: conversationId, p_theme: themeId });
  if (!error) return { ok: true };
  const message = (error as { message?: unknown }).message;
  return {
    ok: false,
    problem: typeof message === "string" && message.includes("Not unlocked") ? "That theme isn't unlocked yet" : "Couldn't change the theme",
  };
}

/**
 * Mute or unmute for you. Asks for the row back, as the web does: an
 * RLS-scoped update that matches nothing reports no error.
 */
export async function muteChat(
  client: InfoClient,
  conversationId: string,
  me: string,
  muted: boolean,
  now: () => string = () => new Date().toISOString(),
): Promise<boolean> {
  const res = await client
    .from("conversation_members")
    .update({ muted_at: muted ? now() : null })
    .eq("conversation_id", conversationId)
    .eq("user_id", me)
    .select("conversation_id");
  return !res.error && Array.isArray(res.data) && res.data.length > 0;
}

const ok = (res: Answer) => !res.error;

export async function renameGroup(client: InfoClient, conversationId: string, title: string): Promise<boolean> {
  return ok(await client.rpc("update_conversation", { p_conversation_id: conversationId, p_title: title.trim(), p_avatar_url: undefined }));
}

export async function setAutoDelete(client: InfoClient, conversationId: string, after: string | null): Promise<boolean> {
  return ok(await client.rpc("set_auto_delete", { p_conversation_id: conversationId, p_after: after }));
}

export async function toggleVanish(client: InfoClient, conversationId: string): Promise<boolean> {
  return ok(await client.rpc("toggle_vanish_mode", { p_conversation_id: conversationId }));
}

export async function toggleScreenshotAlert(client: InfoClient, conversationId: string): Promise<boolean> {
  return ok(await client.rpc("toggle_screenshot_alert", { p_conversation_id: conversationId }));
}

export async function addMember(client: InfoClient, conversationId: string, userId: string): Promise<boolean> {
  return ok(await client.rpc("add_conversation_member", { p_conversation_id: conversationId, p_user_id: userId }));
}

export async function setMemberRole(client: InfoClient, conversationId: string, userId: string, role: "admin" | "member"): Promise<boolean> {
  return ok(await client.rpc("set_member_role", { p_conversation_id: conversationId, p_user_id: userId, p_role: role }));
}

export async function removeMember(client: InfoClient, conversationId: string, userId: string): Promise<boolean> {
  return ok(await client.rpc("remove_conversation_member", { p_conversation_id: conversationId, p_user_id: userId }));
}

export async function blockPerson(client: InfoClient, userId: string): Promise<boolean> {
  return ok(await client.rpc("block_user", { p_blocked: userId }));
}

export type Found = { id: string; name: string; username: string | null; hue: number; avatarUrl: string | null };

/**
 * Someone to add to the group: only people you follow or who follow you,
 * as the web's search (a stranger is the wrong default for a private
 * group), not already in it, at most 15.
 */
export async function searchKnown(client: InfoClient, me: string, term: string, memberIds: ReadonlySet<string>): Promise<Found[]> {
  const q = term.trim();
  if (!q) return [];
  const [following, followers] = await Promise.all([
    client.from("follows").select("following_id").eq("follower_id", me).limit(200),
    client.from("follows").select("follower_id").eq("following_id", me).limit(200),
  ]);
  const known = new Set<string>();
  for (const r of (tolerate(following, "known following") ?? []) as { following_id: string }[]) known.add(r.following_id);
  for (const r of (tolerate(followers, "known followers") ?? []) as { follower_id: string }[]) known.add(r.follower_id);
  known.delete(me);
  if (known.size === 0) return [];
  const res = await client
    .from("profiles")
    .select("id, display_name, username, avatar_hue, avatar_url")
    .in("id", [...known])
    .or(`username.ilike.%${q}%,display_name.ilike.%${q}%`)
    .limit(15);
  return ((tolerate(res, "known search") ?? []) as ProfileRow[])
    .filter((p) => !memberIds.has(p.id))
    .map((p) => ({ id: p.id, name: nameOf(p), username: p.username ?? null, hue: p.avatar_hue ?? 280, avatarUrl: p.avatar_url ?? null }));
}

/** The two nickname tables, as the web's useNicknames reads them. */
export async function loadNicknames(client: InfoClient, conversationId: string): Promise<{ shared: Nicknames; personal: Nicknames }> {
  const [mine, ours] = await Promise.all([
    client.from("conversation_nicknames").select("subject_id, nickname").eq("conversation_id", conversationId),
    client.from("conversation_display_names").select("subject_id, nickname").eq("conversation_id", conversationId),
  ]);
  const byId = (rows: unknown) => {
    const next: Record<string, string> = {};
    for (const r of (rows ?? []) as { subject_id: string; nickname: string }[]) next[r.subject_id] = r.nickname;
    return next;
  };
  return { personal: byId(tolerate(mine, "nicknames")), shared: byId(tolerate(ours, "shared nicknames")) };
}

/** What the chat calls everyone: the shared name, else your private one (core decides). */
export { mergeNicknames, tidyNickname };

/** Name someone for the whole chat, or clear it with a blank name. */
export async function renameShared(client: InfoClient, conversationId: string, subjectId: string, name: string): Promise<boolean> {
  return ok(await client.rpc("set_shared_nickname", { p_conversation_id: conversationId, p_subject_id: subjectId, p_nickname: tidyNickname(name) }));
}

/** The web's words, kept beside the writes that say them. */
export const INFO_WORDS = {
  muteFailed: "Couldn't update notifications for this chat.",
  renamed: "Group renamed",
  renameFailed: "Couldn't rename this group.",
  autoDeleteFailed: "Couldn't change auto-delete.",
  vanishFailed: "Couldn't change vanish mode.",
  shotFailed: "Couldn't change screenshot alerts.",
  addFailed: "Couldn't add them.",
  roleFailed: "Couldn't change their role.",
  removeFailed: "Couldn't remove them.",
  blockFailed: "Couldn't block, try again.",
  nicknameFailed: "Couldn't change that nickname.",
  autoDeleteBody:
    "This applies to messages already in this chat, not just new ones. Anything older than that window is removed for everyone the next time the timer runs.",
  blockBody: "They can't message or call you, and you stop seeing each other. They aren't told.",
  removeBody: "They lose access to this group and its history from here on.",
  timerNote: "Deletes for everyone, and applies to messages already in this chat.",
  privacyNote: "These apply to everyone in this chat.",
} as const;
