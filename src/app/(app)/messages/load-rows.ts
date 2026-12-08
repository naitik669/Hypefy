import type { SupabaseClient } from "@supabase/supabase-js";
import type { InboxRow } from "@/components/messages/MessagesInbox";
import { pageText } from "@/lib/diary";
import type { ChatLevel } from "@/lib/chat-vault";
import { ownReadPositions, type ReadMarksResult } from "@/lib/read-marks";

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * The rows of a messages list, for one level: the ordinary inbox, the locked
 * chats, or the Vault's hidden ones.
 *
 * This was the body of the inbox page. It is here because three pages draw
 * the same rows now, and because which chats are fetched is the thing that
 * keeps a locked chat private: the inbox asks for "normal" and so never
 * receives a locked chat's name, face or last message.
 */
export async function loadInboxRows(
  supabase: SupabaseClient<any>,
  userId: string,
  level: ChatLevel,
): Promise<InboxRow[]> {
  // Which of my chats are at this level. Only their ids go on to the
  // queries below: a chat at another level has nothing fetched about it, so
  // nothing about it can reach the page.
  //
  // my_chat_levels, not the columns: nobody may read locked_at or hidden_at
  // directly (0116), so that the other person in a chat cannot see that you
  // locked it.
  // Scoped through the membership rather than left to the row rule.
  //
  // Selecting straight from conversations and trusting RLS looks
  // equivalent and is not: the policy is is_conv_member(id), a SECURITY
  // DEFINER function, so the planner can neither inline it nor use it as
  // an index qual. It walks conversations newest-first calling that
  // function — and a membership lookup inside it — once per row until it
  // has found fifty you can see. Someone in twenty chats paid for a walk
  // of nearly the whole table, growing with every conversation anyone
  // else creates.
  //
  // The inner join starts from conversation_members instead, where
  // conversation_members_user_idx makes your rows a direct lookup. RLS
  // still applies; it just is not what finds the rows any more.
  const newestFifty = () =>
    supabase
      .from("conversations")
      .select("id, last_message_at, type, title, conversation_members!inner(user_id)")
      .eq("conversation_members.user_id", userId)
      .order("last_message_at", { ascending: false })
      .limit(50);

  // The ordinary inbox is the newest fifty, and does not need to know the
  // levels to ask for them: both go out together, so opening Messages costs
  // no more round trips than it did before chats could be locked.
  const [{ data: levelRows }, newest] = await Promise.all([
    supabase.rpc("my_chat_levels"),
    level === "normal" ? newestFifty() : Promise.resolve({ data: null }),
  ]);
  const atLevel = new Set(
    ((levelRows ?? []) as { conversation_id: string; level: string }[])
      .filter((m) => m.level === level)
      .map((m) => m.conversation_id),
  );

  // A locked or hidden list is every chat at that level, however old: there
  // is nowhere else to find one. That does need the ids first.
  let allConvs: any[] = (newest.data as any[] | null) ?? [];
  if (level !== "normal" && atLevel.size > 0) {
    const { data } = await supabase
      .from("conversations")
      .select("id, last_message_at, type, title")
      .order("last_message_at", { ascending: false })
      .in("id", [...atLevel]);
    allConvs = data ?? [];
  }
  const convs = allConvs.filter((c: any) => atLevel.has(c.id));

  const convIds = convs.map((c: any) => c.id);

  let rows: InboxRow[] = [];
  if (convIds.length > 0) {
    const [membersRes, msgsRes, myMemberRes, reactionsRes, nicknamesRes, marksRes] = await Promise.all([
      // The other participant in each conversation
      supabase
        .from("conversation_members")
        .select("conversation_id, user_id, profiles(id, display_name, username, avatar_hue, avatar_url, last_seen_at, show_activity, is_verified, is_premium, name_font, name_glow, avatar_decoration, nameplate)")
        .in("conversation_id", convIds)
        .neq("user_id", userId),
      // Last message + unread count per conversation, aggregated in the DB.
      // This used to pull every message across all 50 conversations into the
      // app just to derive these two things.
      supabase.rpc("get_inbox_summary", { p_conversation_ids: convIds }),
      // My membership state per conversation (read + request + block)
      supabase
        .from("conversation_members")
        .select("conversation_id, last_read_at, request_accepted, blocked_at, muted_at, pinned_at")
        .in("conversation_id", convIds)
        .eq("user_id", userId),
      // Recent reactions — when newer than the last message, they become the preview
      supabase
        .from("message_reactions")
        .select("emoji, user_id, created_at, messages!inner(conversation_id, sender_id)")
        .in("messages.conversation_id", convIds)
        .order("created_at", { ascending: false })
        .limit(80),
      // What each chat calls its people (0176). A name everybody sees has
      // to be the name in the list as well as the name in the thread —
      // otherwise the inbox and the chat disagree about who you are
      // talking to, which reads as a bug rather than as a boundary.
      supabase
        .from("conversation_display_names")
        .select("conversation_id, subject_id, nickname")
        .in("conversation_id", convIds),
      // My true read position: last_read_at is what others see (0235).
      supabase.rpc("my_read_marks" as never, { p_conversation_ids: convIds } as never),
    ]);

    // Latest reaction per conversation
    const reactionByConv = new Map<string, { emoji: string; created_at: string; mine: boolean; onMine: boolean }>();
    (reactionsRes.data ?? []).forEach((r: any) => {
      const msg = Array.isArray(r.messages) ? r.messages[0] : r.messages;
      if (!msg || reactionByConv.has(msg.conversation_id)) return;
      reactionByConv.set(msg.conversation_id, {
        emoji: r.emoji,
        created_at: r.created_at,
        mine: r.user_id === userId,
        onMine: msg.sender_id === userId,
      });
    });

    // All other members per conversation (for groups we need everyone)
    const membersByConv = new Map<string, { id: string; name: string; username: string | null; hue: number; avatarUrl: string | null; online: boolean; lastSeenAt: string | null; showActivity: boolean; verified: boolean; cosmetics: InboxRow["cosmetics"] }[]>();
    (membersRes.data ?? []).forEach((m: any) => {
      const p = Array.isArray(m.profiles) ? m.profiles[0] : m.profiles;
      if (!p) return;
      const arr = membersByConv.get(m.conversation_id) ?? [];
      const showActivity = p.show_activity !== false;
      const online =
        showActivity &&
        !!p.last_seen_at &&
        Date.now() - new Date(p.last_seen_at).getTime() < 90_000;
      arr.push({ id: p.id, name: p.display_name ?? p.username ?? "User", username: p.username ?? null, hue: p.avatar_hue ?? 280, avatarUrl: p.avatar_url ?? null, online, lastSeenAt: showActivity ? (p.last_seen_at ?? null) : null, showActivity, verified: !!p.is_verified, cosmetics: { is_premium: p.is_premium ?? false, name_font: p.name_font ?? null, name_glow: p.name_glow ?? null, avatar_decoration: p.avatar_decoration ?? null, nameplate: p.nameplate ?? null } });
      membersByConv.set(m.conversation_id, arr);
    });

    // Applied to the members themselves rather than at each place a name
    // is written: the DM's title, a group's automatic title and the "who
    // sent the last one" line all read member.name, so one pass here is
    // three surfaces that cannot drift apart. Only shared names appear —
    // the private ones (0169) are loaded in the thread, where the viewer
    // is known; this runs once for the whole list.
    (nicknamesRes.data ?? []).forEach((n: any) => {
      const arr = membersByConv.get(n.conversation_id);
      const who = arr?.find((m) => m.id === n.subject_id);
      if (who) who.name = n.nickname;
    });

    // 24h status of each 1:1 peer — shown as a thought bubble on the inbox row
    // (block + audience gated by the RPC). Groups are skipped.
    const noteByUser = new Map<string, string>();
    const peerIds = (convs ?? [])
      .filter((c: any) => c.type !== "group")
      .map((c: any) => (membersByConv.get(c.id) ?? [])[0]?.id)
      .filter(Boolean) as string[];
    if (peerIds.length > 0) {
      const { data: peerNotes } = await supabase.rpc("get_notes_for", { p_user_ids: peerIds });
      (peerNotes ?? []).forEach((n: any) => noteByUser.set(n.user_id, pageText(n.text)));
    }

    // One row per conversation from get_inbox_summary — already the newest
    // message, so no client-side "first wins" pass is needed.
    const lastByConv = new Map<string, any>();
    const unreadCountByConv = new Map<string, number>();
    (msgsRes.data ?? []).forEach((s: any) => {
      if (s.last_created_at) {
        lastByConv.set(s.conversation_id, {
          conversation_id: s.conversation_id,
          body: s.last_body,
          kind: s.last_kind,
          created_at: s.last_created_at,
          sender_id: s.last_sender_id,
        });
      }
      unreadCountByConv.set(s.conversation_id, s.unread_count ?? 0);
    });

    const readByConv = ownReadPositions(
      marksRes as unknown as ReadMarksResult,
      (myMemberRes.data ?? []) as Array<{ conversation_id: string; last_read_at: string | null }>,
    );
    const requestByConv = new Map<string, boolean>();
    const blockedByConv = new Set<string>();
    const mutedByConv = new Set<string>();
    const pinnedByConv = new Set<string>();
    (myMemberRes.data ?? []).forEach((m: any) => {
      requestByConv.set(m.conversation_id, m.request_accepted !== false);
      if (m.blocked_at) blockedByConv.add(m.conversation_id);
      if (m.muted_at) mutedByConv.add(m.conversation_id);
      if (m.pinned_at) pinnedByConv.add(m.conversation_id);
    });

    rows = (convs ?? [])
      .filter((c: any) => !blockedByConv.has(c.id)) // hide conversations I've blocked
      .map((c: any) => {
        const members = membersByConv.get(c.id) ?? [];
        if (members.length === 0) return null;
        const isGroup = c.type === "group";
        const last = lastByConv.get(c.id);
        const lastRead = readByConv.get(c.id) ?? null;
        const unread =
          !!last &&
          last.sender_id !== userId &&
          (!lastRead || new Date(last.created_at) > new Date(lastRead));

        const groupName =
          c.title ||
          members.slice(0, 3).map((m) => m.name).join(", ") +
            (members.length > 3 ? ` +${members.length - 3}` : "");
        const lastSenderName =
          isGroup && last && last.sender_id !== userId
            ? members.find((m) => m.id === last.sender_id)?.name ?? null
            : null;

        return {
          id: c.id,
          name: isGroup ? groupName : members[0].name,
          username: isGroup ? null : members[0].username,
          hue: isGroup ? 210 : members[0].hue,
          avatarUrl: isGroup ? null : members[0].avatarUrl,
          verified: !isGroup && members[0].verified,
          cosmetics: isGroup ? null : members[0].cosmetics,
          isGroup,
          // Needed client-side to open an encrypted preview.
          peerId: isGroup ? null : members[0].id,
          memberCount: members.length + 1,
          lastBody: last?.body ?? null,
          lastKind: last?.kind ?? null,
          lastAt: last?.created_at ?? null,
          lastMine: last?.sender_id === userId,
          lastSenderName,
          unread,
          unreadCount: unreadCountByConv.get(c.id) ?? 0,
          online: !isGroup && (members[0]?.online ?? false),
          lastSeenAt: !isGroup ? (members[0]?.lastSeenAt ?? null) : null,
          note: !isGroup ? (noteByUser.get(members[0].id) ?? null) : null,
          muted: mutedByConv.has(c.id),
          pinned: pinnedByConv.has(c.id),
          isRequest: !isGroup && requestByConv.get(c.id) === false,
          // A reaction newer than the last message becomes the preview line
          lastReaction: (() => {
            const rx = reactionByConv.get(c.id);
            if (!rx) return null;
            if (last && new Date(rx.created_at) <= new Date(last.created_at)) return null;
            return { emoji: rx.emoji, mine: rx.mine, onMine: rx.onMine };
          })(),
        } as InboxRow;
      })
      .filter(Boolean) as InboxRow[];
  }

  return rows;
}
