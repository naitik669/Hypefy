import { visibleBubbleStyle } from "@hypefy/core/chat-looks";
import { rows, row } from "../query";
import type { ChatLevel } from "@hypefy/core/chat-lock";
import { chatLevels } from "../vault/api";
import { inboxPreview } from "@hypefy/core/inbox-preview";
import { SHARED_POST_COLUMNS, SHARED_SHOT_COLUMNS, type SharedPostRow, type SharedShotRow } from "./cards";

/**
 * Messages: the inbox, and one thread.
 *
 * **The inner join is the whole performance story and is carried over
 * deliberately.** Selecting straight from `conversations` and trusting
 * RLS looks equivalent and is not: the policy is `is_conv_member(id)`, a
 * SECURITY DEFINER function, so the planner can neither inline it nor
 * use it as an index qual. It walks conversations newest-first calling
 * that function — and a membership lookup inside it — once per row until
 * it has found fifty you can see. Someone in twenty chats paid for a
 * walk of nearly the whole table, growing with every conversation anyone
 * else creates.
 *
 * Starting from `conversation_members` instead makes your rows a direct
 * index lookup. RLS still applies; it is simply not what finds the rows.
 * The web's own note says the same, and writing a "simpler" query here
 * would reintroduce it on the phone only.
 *
 * `get_inbox_summary` does the last-message and unread arithmetic in the
 * database. Without it the inbox pulls every message across all fifty
 * conversations into the app to derive two fields.
 *
 * **What the web has and this does not:**
 *
 *  - **Nicknames**, so a chat renamed on the web reads by real name here.
 *  - **Reactions as the preview**, pinning, muting, requests, groups'
 *    own titles beyond what the row carries.
 *  - **Sending anything but text**: no photos, voice notes, replies,
 *    posts or Shots forwarded into a chat. Stickers, GIPHY stickers,
 *    GIFs and photos that arrive ARE drawn (src/messages/media.ts).
 *  - **E2EE**, which is off and parked on both clients.
 */

/** The web's window. */
export const INBOX_LIMIT = 50;
/** How many messages a thread opens with. */
export const THREAD_PAGE = 50;

/**
 * The columns a bubble reads.
 *
 * Named so tests/mobile-columns.test.ts can check them against the
 * schema — the standing rule after the blank feed of #83: every select
 * the phone makes gets an entry there.
 */
export const MESSAGE_COLUMNS =
  "id, conversation_id, sender_id, body, kind, created_at, is_unsent, removed_at, metadata, reply_to_id, pinned_at, edited_at, post_id, shot_id, " +
  `post:posts(${SHARED_POST_COLUMNS}), shot:shots(${SHARED_SHOT_COLUMNS})`;

/** A reaction row, as the web's thread reads them (message_reactions). */
export const REACTION_COLUMNS = "message_id, user_id, emoji";

export type ChatProfile = {
  id: string;
  display_name: string | null;
  username: string | null;
  avatar_hue: number | null;
  avatar_url: string | null;
  is_verified: boolean | null;
  /** For the frame over the avatar (cosmetics/AvatarFrame). */
  is_premium: boolean | null;
  avatar_decoration: string | null;
  /** For the name's face and glow (cosmetics/DisplayName). */
  name_font: string | null;
  name_glow: string | null;
  /** Drawn behind their row in the Messages list (cosmetics/Nameplate). */
  nameplate: string | null;
};

export type InboxRow = {
  id: string;
  type: string | null;
  title: string | null;
  last_message_at: string | null;
  /** The other person, or the first of them in a group. */
  other: ChatProfile | null;
  lastBody: string | null;
  lastKind: string | null;
  lastAt: string | null;
  lastSenderId: string | null;
  /** The last message is yours: the web writes "You: ..." before it. */
  lastMine: boolean;
  /** In a group, who sent the last message, for "Name: ...". */
  lastSenderName: string | null;
  unread: number;
  /** A 1:1 chat you have not accepted yet (request_accepted = false). */
  isRequest: boolean;
  /** You muted it: the web shows no unread badge for it. */
  muted: boolean;
  /** You pinned it: the web lists it first, under "Pinned". */
  pinned: boolean;
};

export type ChatMessage = {
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string | null;
  kind: string | null;
  created_at: string;
  is_unsent: boolean | null;
  removed_at: string | null;
  /** A sticker's file and edge, a GIF or photo's size (send_message, 0237). */
  metadata: unknown;
  /** The message this one answers: drawn as a quote above the bubble. */
  reply_to_id?: string | null;
  /** On the chat's pin board: the web says "Pinned" above the bubble. */
  pinned_at?: string | null;
  /** Changed after sending: "edited ·" before the time. */
  edited_at?: string | null;
  /** A shared post or Shot, and the card's row (cards.ts), joined in. */
  post_id?: string | null;
  shot_id?: string | null;
  post?: SharedPostRow | null;
  shot?: SharedShotRow | null;
  /** On this phone only, for a message sent from it: see outgoing.ts. */
  _status?: "pending" | "failed";
  _key?: string;
  _after?: string;
};

export type ReactionRow = { message_id: string; user_id: string; emoji: string };

/** Someone in the chat who is not you, as the thread draws them. */
export type ChatMember = {
  name: string;
  username: string | null;
  hue: number;
  avatarUrl: string | null;
  nameplate: string | null;
};

/** How far someone has read, for "Seen" (core chat-receipts). */
export type ChatReader = { userId: string; lastReadAt: string | null; hideReadReceipts: boolean };

type Answer = { data: unknown; error: unknown };

type Builder = PromiseLike<Answer> & {
  select(columns: string): Builder;
  eq(column: string, value: string): Builder;
  lt(column: string, value: string): Builder;
  gte(column: string, value: string): Builder;
  neq(column: string, value: string): Builder;
  in(column: string, values: string[]): Builder;
  order(column: string, options: { ascending: boolean }): Builder;
  limit(count: number): Builder;
  maybeSingle(): PromiseLike<Answer>;
  update(values: Record<string, unknown>): Builder;
};

/** A call that can be given up on; supabase-js's rpc is one. */
type Call = PromiseLike<Answer> & { abortSignal?(signal: AbortSignal): PromiseLike<Answer> };

type Queryable = {
  from(table: string): Builder;
  rpc(fn: string, args?: Record<string, unknown>): Call;
};

function one<T>(raw: unknown): T | null {
  if (Array.isArray(raw)) return (raw[0] as T) ?? null;
  return (raw as T) ?? null;
}

/**
 * The newest fifty conversations this person is in.
 *
 * `conversation_members!inner(user_id)` with `.eq` on the joined column
 * is what makes it an index lookup. Both halves matter: the `!inner`
 * makes it a join rather than an embed, and the `.eq` on the joined
 * column is what the index serves.
 */
export async function loadInbox(
  supabase: Queryable,
  userId: string,
  /** Which list: the inbox, the locked chats, or the Vault's hidden ones. */
  level: ChatLevel = "normal",
): Promise<InboxRow[]> {
  // Both at once, as the web's loader does: knowing the levels costs no
  // extra wait. Only ids at the level asked for go on to the queries below,
  // so the inbox never receives a locked chat's name, face or last message.
  const newest = () =>
    supabase
      .from("conversations")
      .select("id, last_message_at, type, title, conversation_members!inner(user_id)")
      .eq("conversation_members.user_id", userId)
      .order("last_message_at", { ascending: false })
      .limit(INBOX_LIMIT);
  const asked = level === "normal" ? newest() : null;
  const [levels, first] = await Promise.all([chatLevels(supabase), asked]);
  let convsRes = first;
  if (!convsRes) {
    // A locked or hidden list is every chat at that level, however old:
    // there is nowhere else to find one. That needs the ids first.
    const at = [...levels].flatMap(([id, l]) => (l === level ? [id] : []));
    if (at.length === 0) return [];
    convsRes = await supabase
      .from("conversations")
      .select("id, last_message_at, type, title")
      .in("id", at)
      .order("last_message_at", { ascending: false });
  }

  const convs = rows<{
    id: string;
    last_message_at: string | null;
    type: string | null;
    title: string | null;
  }>(convsRes, "conversations").filter((c) => levels.get(c.id) === level);
  if (convs.length === 0) return [];

  const ids = convs.map((c) => c.id);

  const [membersRes, summaryRes, mineRes] = await Promise.all([
    supabase
      .from("conversation_members")
      .select(
        "conversation_id, user_id, profiles(id, display_name, username, avatar_hue, avatar_url, is_verified, is_premium, avatar_decoration, name_font, name_glow, nameplate)",
      )
      .in("conversation_id", ids)
      // Everyone but me: the row is about who I am talking to.
      .neq("user_id", userId),
    supabase.rpc("get_inbox_summary", { p_conversation_ids: ids }),
    // Your own row in each chat: the web's loader reads the same four
    // flags (load-rows.ts) to hide chats you blocked, hold requests apart,
    // quiet muted chats and pin pinned ones.
    supabase
      .from("conversation_members")
      .select("conversation_id, request_accepted, blocked_at, muted_at, pinned_at")
      .in("conversation_id", ids)
      .eq("user_id", userId),
  ]);

  const mine = new Map<
    string,
    { request_accepted: boolean | null; blocked_at: string | null; muted_at: string | null; pinned_at: string | null }
  >();
  for (const m of rows<{
    conversation_id: string;
    request_accepted: boolean | null;
    blocked_at: string | null;
    muted_at: string | null;
    pinned_at: string | null;
  }>(mineRes, "your conversation settings")) {
    mine.set(m.conversation_id, m);
  }

  const otherByConv = new Map<string, ChatProfile>();
  const nameById = new Map<string, string>();
  for (const m of rows<{ conversation_id: string; profiles: unknown }>(
    membersRes,
    "conversation members",
  )) {
    const profile = one<ChatProfile>(m.profiles);
    if (profile) {
      const name = profile.display_name || profile.username;
      if (name) nameById.set(profile.id, name);
    }
    if (otherByConv.has(m.conversation_id)) continue;
    if (profile) otherByConv.set(m.conversation_id, profile);
  }

  const summaryByConv = new Map<
    string,
    {
      last_body: string | null;
      last_kind: string | null;
      last_created_at: string | null;
      last_sender_id: string | null;
      unread_count: number | null;
    }
  >();
  for (const s of rows<{
    conversation_id: string;
    last_body: string | null;
    last_kind: string | null;
    last_created_at: string | null;
    last_sender_id: string | null;
    unread_count: number | null;
  }>(summaryRes, "inbox summary")) {
    summaryByConv.set(s.conversation_id, s);
  }

  return convs.filter((c) => !mine.get(c.id)?.blocked_at).map((c) => {
    const s = summaryByConv.get(c.id);
    const me = mine.get(c.id);
    return {
      id: c.id,
      type: c.type,
      title: c.title,
      last_message_at: c.last_message_at,
      other: otherByConv.get(c.id) ?? null,
      lastBody: s?.last_body ?? null,
      lastKind: s?.last_kind ?? null,
      lastAt: s?.last_created_at ?? null,
      lastSenderId: s?.last_sender_id ?? null,
      lastMine: !!s?.last_sender_id && s.last_sender_id === userId,
      lastSenderName: s?.last_sender_id ? (nameById.get(s.last_sender_id) ?? null) : null,
      unread: s?.unread_count ?? 0,
      isRequest: c.type !== "group" && me?.request_accepted === false,
      muted: !!me?.muted_at,
      pinned: !!me?.pinned_at,
    };
  });
}

/**
 * What a row says it is about.
 *
 * A group uses its own title; a DM is the other person. A group with no
 * title falls back to that person rather than to "Conversation", because
 * a chat named after nobody tells you nothing.
 */
export function inboxTitle(r: InboxRow): string {
  if (r.title?.trim()) return r.title.trim();
  return r.other?.display_name || r.other?.username || "Conversation";
}

/**
 * The line under the name: the web's own words for it, from core
 * (inbox-preview), so "You: sent a photo" and "Say hi 👋" read the same on
 * both. The phone has no end-to-end keys and the web ships with them off
 * (NEXT_PUBLIC_E2EE), so no body here is ever an envelope to hide.
 */
export function previewOf(r: InboxRow): string {
  return inboxPreview(
    {
      isGroup: r.type === "group",
      lastBody: r.lastBody,
      lastKind: r.lastKind,
      lastAt: r.lastAt,
      lastMine: r.lastMine,
      lastSenderName: r.lastSenderName,
    },
    () => false,
  );
}

/**
 * One page of a thread's messages, newest last — the order a chat is read
 * in. The newest page, or with `before` the page older than that moment
 * (the web's loadOlder). Fewer than THREAD_PAGE means that was the start.
 */
export async function loadThread(
  supabase: Queryable,
  conversationId: string,
  before?: string,
): Promise<ChatMessage[]> {
  const mine = supabase.from("messages").select(MESSAGE_COLUMNS).eq("conversation_id", conversationId);
  const res = await (before ? mine.lt("created_at", before) : mine)
    .order("created_at", { ascending: false })
    .limit(THREAD_PAGE);

  /*
   * Asked newest-first so the LIMIT takes the newest fifty, then
   * reversed for reading. Asking oldest-first would take the fifty
   * oldest and show a chat frozen at its beginning.
   */
  return rows<ChatMessage>(res, "messages").slice().reverse();
}

/**
 * Every message from `since` on, oldest first: what a chat missed while the
 * phone slept or had no signal.
 *
 * "From", not "after": two messages can share a moment, and one of them may
 * be the last row of a page. The caller drops what it already holds.
 */
export async function loadNewer(supabase: Queryable, conversationId: string, since: string): Promise<ChatMessage[]> {
  const found = new Map<string, ChatMessage>();
  for (let from = since; ; ) {
    const page = rows<ChatMessage>(
      await supabase
        .from("messages")
        .select(MESSAGE_COLUMNS)
        .eq("conversation_id", conversationId)
        .gte("created_at", from)
        .order("created_at", { ascending: true })
        .limit(THREAD_PAGE),
      "newer messages",
    );
    const before = found.size;
    for (const m of page) found.set(m.id, m);
    if (page.length < THREAD_PAGE || found.size === before) return [...found.values()];
    from = page[page.length - 1].created_at;
  }
}

/**
 * Whose frame, face and glow a conversation row wears: the other person in
 * a one-to-one chat, nobody in a group (the web's load-rows does the same,
 * `cosmetics: isGroup ? null : …`), so a group's name is never drawn in
 * whichever member happened to come first.
 */
export function wearerOf(type: string | null | undefined, other: ChatProfile | null): ChatProfile | null {
  return type === "group" ? null : other;
}

export type ThreadHeader = {
  title: string;
  other: ChatProfile | null;
  wearer: ChatProfile | null;
  isGroup: boolean;
  memberCount: number;
  /** Everyone but you, by id: the face and name beside their messages. */
  members: Record<string, ChatMember>;
  /** Everyone but you: how far each has read. */
  readers: ChatReader[];
  /** The other person's last heartbeat, or null when they hide activity. */
  lastSeenAt: string | null;
  /** You muted this chat (your conversation_members.muted_at). */
  muted: boolean;
  /** The chat's theme id (conversations.theme), or null for the default look. */
  themeId: string | null;
  /** Everyone's own bubble style, yours included, as they can show it now (core chat-looks). */
  bubbleStyles: Record<string, string | null>;
};

/**
 * Who is in this chat, for the header, the faces and the receipts.
 *
 * The web's thread page reads every member's row with their profile and
 * last_read_at in one query (messages/[threadId]/page.tsx); this is that
 * read. Your own row is in it, which is where muted_at comes from.
 */
/**
 * The chat's theme alone, read again when a system notice lands: a theme
 * change is announced that way, and it is the cue to redraw for whoever did
 * not make it (web RealChatView). Undefined when the read fails, so the
 * look on screen stays rather than dropping to the default.
 */
export async function loadChatTheme(supabase: Queryable, conversationId: string): Promise<string | null | undefined> {
  const res = await supabase.from("conversations").select("theme").eq("id", conversationId).maybeSingle();
  if (res.error || !res.data) return undefined;
  const theme = (res.data as { theme?: unknown }).theme;
  return typeof theme === "string" && theme ? theme : null;
}

export async function loadThreadHeader(
  supabase: Queryable,
  conversationId: string,
  userId: string,
): Promise<ThreadHeader> {
  const [convRes, memberRes] = await Promise.all([
    supabase.from("conversations").select("type, title, theme").eq("id", conversationId).maybeSingle(),
    supabase
      .from("conversation_members")
      .select(
        "user_id, last_read_at, muted_at, profiles(id, display_name, username, avatar_hue, avatar_url, is_verified, is_premium, avatar_decoration, name_font, name_glow, bubble_style, last_seen_at, show_activity, hide_read_receipts, nameplate)",
      )
      .eq("conversation_id", conversationId),
  ]);

  const conv = row<{ type: string | null; title: string | null; theme: string | null }>(convRes, "conversation");
  const all = rows<{ user_id: string; last_read_at: string | null; muted_at: string | null; profiles: unknown }>(
    memberRes,
    "conversation members",
  );
  const mine = all.find((m) => m.user_id === userId);
  const others = all.filter((m) => m.user_id !== userId);
  type Seen = ChatProfile & { last_seen_at?: string | null; show_activity?: boolean | null; hide_read_receipts?: boolean | null };
  const profiles = others.map((m) => one<Seen>(m.profiles));
  const first = profiles.find((p): p is Seen => !!p) ?? null;
  const other: ChatProfile | null = first;
  const isGroup = conv?.type === "group";

  const members: Record<string, ChatMember> = {};
  for (const p of profiles) {
    if (!p) continue;
    members[p.id] = {
      name: p.display_name ?? p.username ?? "User",
      username: p.username ?? null,
      hue: p.avatar_hue ?? 280,
      avatarUrl: p.avatar_url ?? null,
      nameplate: p.nameplate ?? null,
    };
  }
  // As the web's thread page: everyone's, including yours.
  const bubbleStyles: Record<string, string | null> = {};
  for (const m of all) {
    const p = one<{ bubble_style?: string | null; is_premium?: boolean | null }>(m.profiles);
    if (p) bubbleStyles[m.user_id] = visibleBubbleStyle(p);
  }
  const readers: ChatReader[] = others.map((m, i) => ({
    userId: m.user_id,
    lastReadAt: m.last_read_at ?? null,
    hideReadReceipts: profiles[i]?.hide_read_receipts ?? false,
  }));

  // A group with no title is named for its first three, as on the web.
  const named = profiles.filter((p): p is Seen => !!p).map((p) => p.display_name ?? p.username ?? "User");
  const groupTitle = named.slice(0, 3).join(", ") + (named.length > 3 ? ` +${named.length - 3}` : "");
  const title =
    conv?.title?.trim() ||
    (isGroup ? groupTitle : other?.display_name || other?.username) ||
    "Conversation";

  return {
    title,
    other,
    wearer: wearerOf(conv?.type, other),
    isGroup,
    memberCount: all.length,
    members,
    readers,
    lastSeenAt: first && first.show_activity !== false ? (first.last_seen_at ?? null) : null,
    muted: !!mine?.muted_at,
    themeId: conv?.theme ?? null,
    bubbleStyles,
  };
}

/** The reactions on these messages. */
/** How many messages one reactions read asks about. */
export const REACTION_LOT = 100;

export async function loadReactions(supabase: Queryable, messageIds: string[]): Promise<ReactionRow[]> {
  if (messageIds.length === 0) return [];
  // The ids travel in the address, which has a length limit: a chat scrolled
  // far back is asked about in lots.
  const lots: string[][] = [];
  for (let i = 0; i < messageIds.length; i += REACTION_LOT) lots.push(messageIds.slice(i, i + REACTION_LOT));
  const got = await Promise.all(
    lots.map((ids) => supabase.from("message_reactions").select(REACTION_COLUMNS).in("message_id", ids)),
  );
  return got.flatMap((res) => rows<ReactionRow>(res, "reactions"));
}

function said(error: unknown, fallback: string): string {
  return error && typeof error === "object" && "message" in error
    ? String((error as { message: unknown }).message)
    : fallback;
}

/** Older messages put above the ones on screen, each message once (the web's loadOlder). */
export function withOlder(shown: readonly ChatMessage[], older: readonly ChatMessage[]): ChatMessage[] {
  const have = new Set(shown.map((m) => m.id));
  return [...older.filter((m) => !have.has(m.id)), ...shown];
}

/** Add, change or take back your reaction: toggle_reaction, as the web calls it. */
export async function toggleReaction(
  supabase: Queryable,
  messageId: string,
  emoji: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await supabase.rpc("toggle_reaction", { p_message_id: messageId, p_emoji: emoji });
  return error ? { ok: false, error: "Couldn't react to that." } : { ok: true };
}

/** Take a message back for everyone: unsend_message. */
export async function unsendMessage(supabase: Queryable, messageId: string): Promise<boolean> {
  const { error } = await supabase.rpc("unsend_message", { p_message_id: messageId });
  return !error;
}

/** Change what a message says, inside the edit window the server keeps. */
export async function editMessage(supabase: Queryable, messageId: string, body: string): Promise<boolean> {
  const { error } = await supabase.rpc("edit_message", { p_message_id: messageId, p_body: body });
  return !error;
}

/**
 * You have read this chat up to now. The inbox's unread count and the other
 * person's "Seen" both come from this; the phone never called it before, so
 * a chat read on the phone stayed unread everywhere.
 */
export async function markRead(supabase: Queryable, conversationId: string): Promise<boolean> {
  const { error } = await supabase.rpc("mark_conversation_read", { p_conversation_id: conversationId });
  return !error;
}

/** Mute or unmute this chat for you: your own conversation_members row. */
export async function setMuted(
  supabase: Queryable,
  conversationId: string,
  userId: string,
  muted: boolean,
  now: () => string = () => new Date().toISOString(),
): Promise<boolean> {
  // The row asked back, as the web's chat info does: an update RLS filters
  // out changes nothing and says nothing, and that is not a mute.
  const { data: changed, error } = await supabase
    .from("conversation_members")
    .update({ muted_at: muted ? now() : null })
    .eq("conversation_id", conversationId)
    .eq("user_id", userId)
    .select("conversation_id");
  return !error && Array.isArray(changed) && changed.length > 0;
}

/** Pin or unpin a chat to the top of your list. The row asked back, as setMuted says why. */
export async function setPinned(
  supabase: Queryable,
  conversationId: string,
  userId: string,
  pinned: boolean,
  now: () => string = () => new Date().toISOString(),
): Promise<boolean> {
  const { data: changed, error } = await supabase
    .from("conversation_members")
    .update({ pinned_at: pinned ? now() : null })
    .eq("conversation_id", conversationId)
    .eq("user_id", userId)
    .select("conversation_id");
  return !error && Array.isArray(changed) && changed.length > 0;
}

/** Block the other person from this chat: block_message_request, as the web's header menu. */
export async function blockChat(supabase: Queryable, conversationId: string): Promise<boolean> {
  const { error } = await supabase.rpc("block_message_request", { p_conversation_id: conversationId });
  return !error;
}

/** Delete the chat for you, or leave the group: leave_conversation. */
export async function leaveChat(supabase: Queryable, conversationId: string): Promise<boolean> {
  const { error } = await supabase.rpc("leave_conversation", { p_conversation_id: conversationId });
  return !error;
}

/**
 * Sends text, and hands back the row the server made of it.
 *
 * `send_message` is the RPC the web calls, and it owns the message row,
 * the conversation's `last_message_at` and the notification. An insert
 * into `messages` would write the row and leave the inbox showing the
 * previous message as the newest one.
 *
 * `row` is null when the server answered with something else; the message
 * went all the same. `refused` when the server said no, rather than was not
 * reached.
 */
export async function sendMessage(
  supabase: Queryable,
  conversationId: string,
  body: string,
  replyToId?: string | null,
  /** Gives up on it: the phone sets no time limit of its own on a request. */
  signal?: AbortSignal,
): Promise<{ ok: true; row: ChatMessage | null } | { error: string; refused?: true }> {
  const call = supabase.rpc("send_message", {
    p_conversation_id: conversationId,
    p_body: body,
    p_kind: "text",
    // The message this answers, as the web sends it.
    p_reply_to_id: replyToId ?? undefined,
  });
  const { data, error } = await (signal && call.abortSignal ? call.abortSignal(signal) : call);
  if (error) {
    // The web's words. The server's are for a log: "blocked", a constraint's
    // name, "TypeError: Network request failed".
    console.warn("[thread] message not sent", said(error, "no reason given"));
    return refusedBy(error) ? { error: NOT_SENT, refused: true } : { error: NOT_SENT };
  }
  const sent = data as Partial<ChatMessage> | null;
  return { ok: true, row: sent && typeof sent === "object" && sent.id && sent.created_at ? (sent as ChatMessage) : null };
}

/** Said no by the database, which gives a code; a lost connection gives none, or one of its own. */
function refusedBy(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && /^([0-9A-Z]{5}|PGRST\w+)$/.test(code);
}

/** What a message that did not go says, in the web's words. */
export const NOT_SENT = "Couldn't send. Try again.";
