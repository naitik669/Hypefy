"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Search,
  Users,
  Check,
  SlidersHorizontal,
  Ban,
  Loader2,
  BellOff,
  Bell,
  Pin,
  PinOff,
  Trash2,
  X,
  Lock,
  LockOpen,
  Eye,
  EyeOff,
} from "lucide-react";
import { NO_VAULT, looksLikePin, markVaultOpen, type ChatLevel, type VaultOverview } from "@/lib/chat-vault";
import { LockedChatsRow } from "@/components/vault/LockedChatsRow";
import { useChatDrafts } from "@/lib/chat-drafts";
import {
  useMembershipUpdate,
  useMessageInsert,
  useReactionChange,
} from "@/components/messages/MessageStream";
import { ChatPinSetup } from "@/components/vault/ChatPinSetup";
import { createClient } from "@/lib/supabase/client";
import { isEncrypted, openEnvelope, useEnvelopeReader } from "@/lib/e2ee/chat";
import { STATUS_ENABLED } from "@/lib/status-feature";
import { FloatingPages } from "@/components/diary/FloatingPages";
import { PagesStrip, PagesTrigger, readPagesOpen, writePagesOpen } from "@/components/diary/PagesStrip";
import type { DiaryEntry } from "@/lib/diary";
import { isEmojiReply } from "@/components/diary/PageReplyEmbed";
import { Avatar } from "@/components/ui/Avatar";
import { AvatarFrame } from "@/components/ui/AvatarFrame";
import { DisplayName } from "@/components/ui/DisplayName";
import { VerifiedBadge } from "@/components/ui/VerifiedBadge";
import { visibleNameplate } from "@/lib/nameplates";
import { Nameplate, PLATE_FADE_PX } from "@/components/ui/Nameplate";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { FloatingMenu } from "@/components/ui/FloatingMenu";
import { EmptyInbox } from "@/components/messages/EmptyInbox";
import { EmptyScene } from "@/components/empty/EmptyScene";
import { EnvelopeArt, KnockArt } from "@/components/empty/scenes";
import { PresenceDot } from "@/components/presence/PresenceDot";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { removeChat, useRemovedChats } from "@/lib/chat-removal";
import { useToast } from "@/components/ui/ToastProvider";

/** Narrowings offered beside the tabs. Each ANDs with the others. */
type RowFilter = "groups" | "pinned" | "muted";
const ROW_FILTERS: Record<RowFilter, { label: string; keep: (r: InboxRow) => boolean }> = {
  groups: { label: "Groups only", keep: (r) => r.isGroup },
  pinned: { label: "Pinned", keep: (r) => r.pinned },
  muted: { label: "Muted", keep: (r) => r.muted },
};

export type InboxRow = {
  id: string;
  name: string;
  username: string | null;
  hue: number;
  avatarUrl?: string | null;
  /** 1:1 only: the other person's badge and Premium styling. */
  verified?: boolean;
  cosmetics?: { is_premium: boolean; name_font: string | null; name_glow: string | null; avatar_decoration: string | null; nameplate?: string | null } | null;
  isGroup: boolean;
  /** 1:1 only: the other person's user id, needed to read their envelopes. */
  peerId?: string | null;
  memberCount: number;
  lastBody: string | null;
  lastKind: string | null;
  lastAt: string | null;
  lastMine: boolean;
  lastSenderName: string | null;
  unread: boolean;
  unreadCount: number;
  online: boolean;
  lastSeenAt: string | null;
  muted: boolean;
  pinned: boolean;
  isRequest: boolean;
  /** Set when a reaction is newer than the last message — becomes the preview */
  lastReaction?: { emoji: string; mine: boolean; onMine: boolean } | null;
  /** The peer's active 24h status (1:1 only) — shown as a thought bubble */
  note?: string | null;
};

/** A message-body snippet windowed around the query, with the match marked. */
function highlightSnippet(body: string, query: string) {
  const idx = body.toLowerCase().indexOf(query.toLowerCase());
  if (idx === -1) return body;
  const start = Math.max(0, idx - 24);
  const pre = (start > 0 ? "…" : "") + body.slice(start, idx);
  const match = body.slice(idx, idx + query.length);
  const post = body.slice(idx + query.length);
  return (
    <>
      {pre}
      <mark className="rounded bg-accent/25 px-0.5 text-foreground">
        {match}
      </mark>
      {post}
    </>
  );
}

function GroupAvatar() {
  return (
    <div
      className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-[30%]"
      style={{
        background:
          "linear-gradient(140deg, hsl(210 70% 52%), hsl(260 65% 42%))",
      }}
    >
      <Users size={24} className="text-white/95" />
    </div>
  );
}

/** Shows "1"–"9" or "9+" for counts > 9 */
function UnreadBadge({ count }: { count: number }) {
  const label = count > 9 ? "9+" : String(count);
  return (
    <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-accent px-1 text-[10px] font-black leading-none text-accent-ink">
      {label}
    </span>
  );
}

type Tab = "all" | "unread" | "requests";

function timeAgo(iso: string) {
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

/** Human verbs for non-text message kinds — never show raw URLs. */
const KIND_VERB: Record<string, string> = {
  post: "shared a post",
  shot: "shared a Shot",
  gif: "sent a GIF",
  sticker: "sent a sticker",
  sticker_pack: "sent a sticker pack",
  image: "sent a photo",
  video: "sent a video",
  voice: "sent a voice note",
  music: "sent a song",
  oneshot: "sent a view once photo",
  document: "sent a document",
  album: "sent photos",
  poll: "sent a poll",
  quiz: "sent a quiz",
  slider: "sent a hype slider",
  question: "asked a question",
  countdown: "started a countdown",
};

function cap(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function preview(r: InboxRow) {
  // 1. Fresh reaction beats the last message
  if (r.lastReaction) {
    const { emoji, mine, onMine } = r.lastReaction;
    const target = onMine
      ? mine
        ? "their message"
        : "your message"
      : "a message";
    const verb =
      emoji === "⭐" ? `hyped ${target}` : `reacted ${emoji} to ${target}`;
    return mine
      ? `You ${
          emoji === "⭐" ? "hyped a message" : `reacted ${emoji} to a message`
        }`
      : cap(verb);
  }

  if (!r.lastAt) return r.isGroup ? "New group" : "Say hi 👋";

  // Still in its envelope: encrypted, and this device could not open it.
  // Another device holding the key still reads it — the words are not lost.
  if (isEncrypted(r.lastBody)) return "Message is locked";

  // System notices (screenshot alert / vanish mode / auto-delete) are thread
  // events, not something anyone said — so no "You: " prefix and no sender
  // name. The body already reads as a full sentence naming who did it.
  // A locked chat's last message is never sent to this list, unlocked or not.
  if (r.lastKind === "locked") return "Open to read";
  if (r.lastKind === "system") return r.lastBody ?? "Chat settings updated";

  // A reply to a page: an emoji reads as a reaction, words as a reply.
  if (r.lastKind === "page_reply") {
    const b = r.lastBody ?? "";
    if (isEmojiReply(b)) return r.lastMine ? `You reacted ${b} to their page` : `Reacted ${b} to your page`;
    return r.lastMine ? `You: ${b}` : `Replied to your page: ${b}`;
  }

  const verb = r.lastKind ? KIND_VERB[r.lastKind] : undefined;

  if (verb) {
    // "You: sent a photo" / "Dev: sent a voice note", matching the reference.
    // The colon is doing work: it separates WHO from WHAT, so the eye can
    // find the sender without reading the whole line, and it keeps media
    // previews in the same shape as text ones ("Dev: see you at 8").
    if (r.lastMine) return `You: ${verb}`;
    if (r.isGroup && r.lastSenderName) return `${r.lastSenderName}: ${verb}`;
    return cap(verb);
  }

  const body = r.lastBody ?? "Sent a message";
  if (r.isGroup) {
    const who = r.lastMine ? "You" : r.lastSenderName;
    return who ? `${who}: ${body}` : body;
  }
  return (r.lastMine ? "You: " : "") + body;
}

export function MessagesInbox({
  rows: encryptedRows,
  currentUserId,
  children,
  pages = [],
  me,
  renderedAt,
  level = "normal",
  vault = NO_VAULT,
  floatingPages = true,
}: {
  rows: InboxRow[];
  currentUserId: string;
  /** When the server drew this inbox (ms). */
  renderedAt?: number;
  children?: React.ReactNode;
  /** Today's pages you can see, yours included — for the card floating over the inbox. */
  pages?: DiaryEntry[];
  /** You, for the pages strip's slot when you have not written one. */
  me?: { name: string; hue: number; avatarUrl: string | null };
  /** Which list this is: the inbox, the locked chats, or the Vault's hidden ones. */
  level?: ChatLevel;
  /** How many chats are behind the PIN, and whether any is unread. Never who. */
  vault?: VaultOverview;
  /**
   * The Spotlight card floating at the bottom right. Off in the desktop pane
   * (DesktopInboxPane): it is placed against the phone column, which on a
   * desktop is the open chat, so it would float over someone's messages.
   */
  floatingPages?: boolean;
}) {
  const supabase = createClient();
  const router = useRouter();

  /**
   * Open the previews of encrypted threads.
   *
   * The server renders this list, so what arrives for an encrypted thread
   * is the envelope. Only threads that actually carry one cost a key
   * lookup; everything older stays exactly as it was.
   */
  const peerIds = useMemo(
    () =>
      encryptedRows
        .filter((r) => !r.isGroup && r.peerId && isEncrypted(r.lastBody))
        .map((r) => r.peerId as string),
    [encryptedRows],
  );
  const reader = useEnvelopeReader(currentUserId, peerIds, peerIds.length > 0);
  const rows = useMemo(() => {
    if (peerIds.length === 0 || reader.loading) return encryptedRows;
    return encryptedRows.map((r) => {
      if (!r.peerId || !isEncrypted(r.lastBody)) return r;
      const opened = openEnvelope(reader, {
        body: r.lastBody,
        senderId: r.lastMine ? currentUserId : r.peerId,
        myId: currentUserId,
        peerId: r.peerId,
      });
      // A locked one keeps its envelope, which is how preview() knows.
      return opened.state === "open" ? { ...r, lastBody: opened.text } : r;
    });
  }, [encryptedRows, peerIds, reader, currentUserId]);
  const [tab, setTab] = useState<Tab>("all");
  const [q, setQ] = useState("");
  /**
   * Narrowing the list beyond the three tabs. Each one ANDs with the rest,
   * so the result is only ever smaller and there is no combination that
   * means something surprising.
   */
  const [filters, setFilters] = useState<Set<RowFilter>>(() => new Set());
  const [filtersOpen, setFiltersOpen] = useState(false);
  /**
   * Whether today's UpDates are showing.
   *
   * Open to begin with, because it was always open before this and a
   * collapse that starts collapsed hides something nobody asked to hide.
   * Shut it and it stays shut — a toggle that forgets is a toggle you have
   * to use every time you come back.
   */
  const [pagesOpen, setPagesOpen] = useState(true);
  useEffect(() => {
    // Read after mount: the server has no idea what this device decided,
    // and a strip that started shut on the server would flicker open.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a one-time read of browser-only storage
    setPagesOpen(readPagesOpen());
  }, []);
  const togglePages = useCallback(() => {
    setPagesOpen((v) => {
      writePagesOpen(!v);
      return !v;
    });
  }, []);
  const toggleFilter = (f: RowFilter) =>
    setFilters((prev) => {
      const next = new Set(prev);
      if (next.has(f)) next.delete(f);
      else next.add(f);
      return next;
    });
  /** What you typed in each chat and did not send, shown as its preview. */
  const drafts = useChatDrafts(currentUserId);
  /** Locking a first chat: the PIN is chosen, then the chat is locked. */
  const [pinFor, setPinFor] = useState<{ row: InboxRow; next: ChatLevel } | null>(null);
  // conversation_id → a matching message body, for content search (2b).
  const [contentMatches, setContentMatches] = useState<Map<string, string>>(
    new Map()
  );
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Conversations the user has opened — optimistically clear their unread state.
  const [readIds, setReadIds] = useState<Set<string>>(new Set());
  const [approvedIds, setApprovedIds] = useState<Set<string>>(new Set());
  const [declinedIds, setRemovedIds] = useState<Set<string>>(new Set());
  // Chats deleted here or from inside the thread, including any still in
  // their five seconds of Undo.
  const deletedIds = useRemovedChats();
  const removedIds = useMemo(() => new Set([...declinedIds, ...deletedIds]), [declinedIds, deletedIds]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const showToast = useToast();
  /** Conversation awaiting a block confirmation. */
  const [confirmBlockId, setConfirmBlockId] = useState<string | null>(null);
  /** Conversation awaiting a delete/leave confirmation. */
  // Long-press action menu (pin / mute / delete) for a conversation row.
  const [menuRow, setMenuRow] = useState<InboxRow | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressClick = useRef(false);

  function openMenu(r: InboxRow) {
    if (r.isRequest) return; // requests have their own actions
    suppressClick.current = true;
    setMenuRow(r);
    if (typeof navigator !== "undefined" && navigator.vibrate)
      navigator.vibrate(8);
  }
  function onPressStart(r: InboxRow) {
    pressTimer.current = setTimeout(() => {
      pressTimer.current = null;
      openMenu(r);
    }, 420);
  }
  function onPressEnd() {
    if (pressTimer.current) {
      clearTimeout(pressTimer.current);
      pressTimer.current = null;
    }
  }

  /**
   * Pin and mute.
   *
   * Both discarded their result entirely — no error captured, then
   * router.refresh() re-rendered from the server, so a failure looked exactly
   * like a dead button: the state visibly snapped back with no explanation.
   *
   * .select() is not decoration here. These are RLS-scoped updates, and a
   * policy mismatch returns ZERO ROWS AND NO ERROR — which reads as success.
   * Asking for the row back is the only way to tell "it worked" from "it was
   * refused". The same guard is used for comment deletion for the same reason.
   */
  async function setMembership(
    r: InboxRow,
    patch: { pinned_at?: string | null; muted_at?: string | null },
    okMessage: string,
    failMessage: string
  ) {
    setActionBusy(true);
    const { data, error } = await supabase
      .from("conversation_members")
      .update(patch)
      .eq("conversation_id", r.id)
      .eq("user_id", currentUserId)
      .select("conversation_id");
    setActionBusy(false);
    setMenuRow(null);

    if (error || !data || data.length === 0) {
      showToast(error?.message ?? failMessage);
      return;
    }
    showToast(okMessage);
    router.refresh();
  }

  /**
   * Lock, hide, unhide or unlock a chat. The database decides whether it is
   * allowed (0115): raising a chat needs a PIN to exist, and anything done to
   * a chat that is already locked needs the PIN to have been entered.
   */
  async function setLevel(r: InboxRow, next: ChatLevel) {
    setActionBusy(true);
    const { error } = await supabase.rpc("set_chat_level", { p_conversation_id: r.id, p_level: next });
    setActionBusy(false);
    setMenuRow(null);
    if (error) {
      // No PIN yet: choose one, then do what was asked.
      if (/set a pin first/i.test(error.message)) {
        setPinFor({ row: r, next });
        return;
      }
      showToast(error.message || "Couldn't change that chat.");
      return;
    }
    showToast(
      next === "hidden"
        ? "Hidden in your Vault"
        : next === "locked"
          ? level === "hidden" ? "Back in Locked chats" : "Chat locked"
          : "Chat unlocked",
    );
    router.refresh();
  }

  /**
   * The Vault has no button. Its PIN typed into this search, then Enter,
   * opens it; this is the way in without a touchscreen. A wrong guess is
   * simply a search for some digits: nothing on screen says a door was tried.
   */
  async function tryVaultPin() {
    if (level !== "normal" || vault.hidden === 0 || !looksLikePin(q)) return;
    const { data } = await supabase.rpc("unlock_vault", { p_pin: q.trim() });
    if (!data) return;
    markVaultOpen();
    setQ("");
    router.push("/messages/vault");
  }

  function togglePin(r: InboxRow) {
    return setMembership(
      r,
      { pinned_at: r.pinned ? null : new Date().toISOString() },
      r.pinned ? "Unpinned" : "Pinned to top",
      "Couldn't update that chat."
    );
  }
  function toggleMute(r: InboxRow) {
    return setMembership(
      r,
      { muted_at: r.muted ? null : new Date().toISOString() },
      r.muted ? "Unmuted" : "Muted",
      "Couldn't update that chat."
    );
  }
  function deleteChat(r: InboxRow) {
    setMenuRow(null);
    removeChat({
      id: r.id,
      isGroup: r.isGroup,
      name: r.name,
      thumb: { src: r.avatarUrl ?? null, name: r.name, hue: r.hue },
      leave: () => supabase.rpc("leave_conversation", { p_conversation_id: r.id }),
      toast: showToast,
      onDone: () => router.refresh(),
    });
  }

  // Seed readIds from sessionStorage so navigating to a thread and back doesn't
  // re-show the unread badge for conversations we already opened this session.
  useEffect(() => {
    try {
      const stored = JSON.parse(
        sessionStorage.getItem("hypefy:inbox:read") ?? "[]"
      ) as string[];
      if (stored.length) setReadIds(new Set(stored));
    } catch {
      /* ignore */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Shown from memory (you came back to it within 30s): what arrived while you
  // were elsewhere was missed by the live updates, which only listen while the
  // inbox is on screen. Draw what we have at once, and fetch the latest behind it.
  useEffect(() => {
    if (renderedAt && Date.now() - renderedAt > 4000) router.refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as it appears
  }, []);

  // Back from another app: the live updates were asleep, so fetch the list
  // again. The rows update in place; nothing on screen is thrown away.
  useEffect(() => {
    let hiddenAt: number | null = null;
    function onVisibility() {
      if (document.visibilityState === "hidden") {
        hiddenAt = Date.now();
        return;
      }
      if (hiddenAt !== null && Date.now() - hiddenAt > 5000) router.refresh();
      hiddenAt = null;
    }
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [router]);

  /**
   * Realtime: keep the inbox live without a manual refresh.
   *
   * The rows come from the shell's one channel (MessageStream). This used to
   * open a third unfiltered `messages` subscription of its own, on top of
   * BottomNav's and InAppNotifier's, so every message sent anywhere in the
   * app was matched and RLS-checked three times over for this one reader.
   */
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refresh = useCallback(() => {
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(() => router.refresh(), 150);
  }, [router]);

  useEffect(
    () => () => {
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
    },
    [],
  );

  /** Remember, and persist, which conversations look read on this device. */
  const rememberRead = useCallback((id: string, read: boolean) => {
    setReadIds((prev) => {
      if (read === prev.has(id)) return prev;
      const next = new Set(prev);
      if (read) next.add(id);
      else next.delete(id);
      try {
        sessionStorage.setItem("hypefy:inbox:read", JSON.stringify([...next]));
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  useMessageInsert((row) => {
    const m = row as { sender_id?: string; conversation_id?: string };
    if (m.sender_id === currentUserId) return;
    // New incoming message: revoke the "already read" flag so the unread
    // badge reappears.
    if (m.conversation_id) rememberRead(m.conversation_id, false);
    refresh();
  });

  useReactionChange(() => refresh());

  // When my last_read_at updates — I opened the thread on another device or
  // tab — mark that conversation read locally so the badge clears at once.
  // Never fired before 0155 published conversation_members.
  useMembershipUpdate((row) => {
    const m = row as { conversation_id?: string; last_read_at?: string };
    if (m.conversation_id && m.last_read_at) rememberRead(m.conversation_id, true);
    refresh();
  });
  // Muted conversations never surface as unread (no badge, no Unread section)
  const isUnread = (r: InboxRow) => r.unread && !r.muted && !readIds.has(r.id);
  const isPendingRequest = (r: InboxRow) =>
    r.isRequest && !approvedIds.has(r.id) && !removedIds.has(r.id);

  async function approveRequest(id: string) {
    setBusyId(id);
    const { error } = await supabase.rpc("approve_message_request", {
      p_conversation_id: id,
    });
    setBusyId(null);
    if (error) {
      showToast(error.message ?? "Couldn't approve that request.");
      return;
    }
    setApprovedIds((p) => new Set(p).add(id));
  }

  /**
   * Say no without punishing anyone.
   *
   * There was no way to decline: the only alternative to Approve was Block —
   * permanent, unconfirmed, and sitting right beside it. So the honest choice
   * for "I don't want this" was to do nothing, which is why five conversations
   * are sitting unanswered, two of them over a month old.
   *
   * leave_conversation already has exactly the right semantics: it deletes
   * your membership row, so the thread leaves your inbox and the other person
   * is neither blocked nor told.
   */
  async function declineRequest(id: string) {
    setBusyId(id);
    const { error } = await supabase.rpc("leave_conversation", {
      p_conversation_id: id,
    });
    setBusyId(null);
    if (error) {
      showToast(error.message ?? "Couldn't decline that request.");
      return;
    }
    setRemovedIds((p) => new Set(p).add(id));
    showToast("Request declined");
  }

  async function blockRequest(id: string) {
    setBusyId(id);
    const { error } = await supabase.rpc("block_message_request", {
      p_conversation_id: id,
    });
    setBusyId(null);
    if (error) {
      showToast(error.message ?? "Couldn't block that account.");
      return;
    }
    setRemovedIds((p) => new Set(p).add(id));
    showToast("Blocked");
  }

  const unreadCount = rows.filter(
    (r) => isUnread(r) && !isPendingRequest(r) && !removedIds.has(r.id)
  ).length;
  const requestCount = rows.filter((r) => isPendingRequest(r)).length;

  // Content search: match recent message bodies for the typed query, keeping
  // the first (newest) hit per conversation as the preview snippet.
  useEffect(() => {
    const query = q.trim();
    if (searchTimer.current) clearTimeout(searchTimer.current);
    if (query.length < 2) {
      setContentMatches(new Map());
      return;
    }
    searchTimer.current = setTimeout(async () => {
      const ids = rows.map((r) => r.id);
      if (ids.length === 0) return;
      const { data } = await supabase
        .from("messages")
        .select("conversation_id, body, created_at")
        .in("conversation_id", ids)
        .eq("is_unsent", false)
        .ilike("body", `%${query}%`)
        .order("created_at", { ascending: false })
        .limit(100);
      const map = new Map<string, string>();
      (data ?? []).forEach((m: any) => {
        if (m.body && !map.has(m.conversation_id))
          map.set(m.conversation_id, m.body);
      });
      setContentMatches(map);
    }, 300);
    return () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, rows]);

  const filtered = useMemo(() => {
    let list =
      tab === "unread"
        ? rows.filter(
            (r) => isUnread(r) && !isPendingRequest(r) && !removedIds.has(r.id)
          )
        : tab === "requests"
        ? rows.filter((r) => isPendingRequest(r))
        : rows.filter((r) => !isPendingRequest(r) && !removedIds.has(r.id));
    for (const f of filters) list = list.filter(ROW_FILTERS[f].keep);
    const query = q.trim().toLowerCase();
    if (query) {
      list = list.filter(
        (r) =>
          r.name.toLowerCase().includes(query) ||
          (r.username ?? "").toLowerCase().includes(query) ||
          contentMatches.has(r.id)
      );
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, tab, q, readIds, approvedIds, removedIds, contentMatches, filters]);

  // Split "All" tab into Pinned + Unread + rest
  const pinnedRows = tab === "all" ? filtered.filter((r) => r.pinned) : [];
  const unreadRows =
    tab === "all" ? filtered.filter((r) => isUnread(r) && !r.pinned) : [];
  const otherRows =
    tab === "all"
      ? filtered.filter((r) => !isUnread(r) && !r.pinned)
      : filtered;

  if (rows.length === 0) {
    return (
      <>
        {/* Spotlight floats here even with no conversations, so a new account
            whose mutuals have written a page can still read it. */}
        {floatingPages && <FloatingPages pages={pages} />}
        <EmptyInbox currentUserId={currentUserId} />
      </>
    );
  }

  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: "all", label: "All", count: 0 },
    { key: "unread", label: "Unread", count: unreadCount },
    { key: "requests", label: "Requests", count: requestCount },
  ];

  function RowItem({ r }: { r: InboxRow }) {
    const unread = isUnread(r);
    const pending = isPendingRequest(r);
    const effectiveCount = unread ? r.unreadCount : 0;

    // When the match came from message content (not the name), show that
    // message as the preview with the query highlighted.
    const query = q.trim();
    const nameHit =
      !!query &&
      (r.name.toLowerCase().includes(query.toLowerCase()) ||
        (r.username ?? "").toLowerCase().includes(query.toLowerCase()));
    const matchBody = query && !nameHit ? contentMatches.get(r.id) : undefined;

    return (
      <div
        key={r.id}
        className={`[content-visibility:auto] [contain-intrinsic-size:auto_76px] ${
          pending ? "px-4 py-3" : ""
        }`}
      >
        <Link
          href={`/messages/${r.id}`}
          // Tells the slide which way it is going: into a chat.
          transitionTypes={["dm-open"]}
          onClick={(e) => {
            if (suppressClick.current) {
              e.preventDefault();
              suppressClick.current = false;
              return;
            }
            setReadIds((prev) => {
              const next = new Set(prev).add(r.id);
              try {
                sessionStorage.setItem(
                  "hypefy:inbox:read",
                  JSON.stringify([...next])
                );
              } catch {
                /* ignore */
              }
              return next;
            });
          }}
          onPointerDown={() => onPressStart(r)}
          onPointerUp={onPressEnd}
          onPointerLeave={onPressEnd}
          onPointerMove={onPressEnd}
          onContextMenu={(e) => {
            e.preventDefault();
            openMenu(r);
          }}
          className={`relative flex items-center gap-3 transition-colors hover:bg-white/[0.03] ${
            pending ? "" : "px-4 py-3"
          }`}
        >
          {/* Their nameplate, behind the row */}
          {!r.isGroup && r.cosmetics && (
            <Nameplate
              id={visibleNameplate(r.cosmetics)}
              className="inset-x-2 inset-y-1 rounded-2xl"
              fadeRight={PLATE_FADE_PX}
            />
          )}
          <div className="relative shrink-0">
            {r.isGroup ? (
              <GroupAvatar />
            ) : (
              <AvatarFrame wearer={r.cosmetics} size={52}>
              <Avatar
                name={r.name}
                hue={r.hue}
                size={52}
                src={r.avatarUrl ?? undefined}
                /* Rounded square, per the reference. A column of circles and a
                   column of squircles read as different products; the rest of
                   the app (nav avatar, create button) is already squircled. */
                className="rounded-2xl"
              />
              </AvatarFrame>
            )}
            {!r.isGroup && <PresenceDot lastSeenAt={r.lastSeenAt} size="md" />}
          </div>
          <div className="relative min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-1.5">
              <p
                className={`flex min-w-0 items-center text-sm ${
                  unread ? "font-bold text-foreground" : "font-semibold"
                }`}
              >
                <DisplayName name={r.name} profile={r.cosmetics} className="min-w-0 truncate" />
                {r.verified && <VerifiedBadge className="ml-1 h-3.5 w-3.5 shrink-0" />}
                {r.isGroup && (
                  <span className="ml-1.5 shrink-0 whitespace-nowrap text-xs font-normal text-faint">
                    · {r.memberCount}
                  </span>
                )}
              </p>
              {STATUS_ENABLED && !r.isGroup && r.note && (
                <span
                  title={r.note}
                  className="inline-block max-w-[120px] shrink-0 truncate rounded-full rounded-bl-sm border border-white/[0.08] bg-surface px-1.5 py-0.5 text-[11px] font-medium leading-tight text-muted"
                >
                  {r.note}
                </span>
              )}
            </div>
            <p
              className={`truncate text-sm ${
                unread ? "font-semibold text-foreground" : "text-muted"
              }`}
            >
              {matchBody ? (
                highlightSnippet(matchBody, query)
              ) : drafts[r.id] ? (
                // Yours, unsent, and waiting in the box: it stands in for the
                // last message until it is sent or cleared.
                <span data-draft>
                  <span className="font-semibold text-accent">Draft:</span> {drafts[r.id]}
                </span>
              ) : (
                preview(r)
              )}
            </p>
          </div>
          <div className="relative flex shrink-0 flex-col items-end gap-1.5">
            <span className="flex items-center gap-1.5">
              {r.pinned && (
                <Pin size={12} className="rotate-45 fill-faint text-faint" />
              )}
              {r.muted && <BellOff size={12} className="text-faint" />}
              {r.lastAt && (
                <span className="text-xs text-faint">{timeAgo(r.lastAt)}</span>
              )}
            </span>
            {effectiveCount > 0 && !pending && (
              <UnreadBadge count={effectiveCount} />
            )}
          </div>
        </Link>

        {/* Request actions */}
        {pending && (
          <div className="mt-2.5 flex gap-2 pl-[64px]">
            <button
              type="button"
              onClick={() => approveRequest(r.id)}
              disabled={busyId === r.id}
              className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-accent text-sm font-bold text-accent-ink transition-transform active:scale-[0.98] disabled:opacity-60"
            >
              {busyId === r.id ? (
                <Loader2 size={15} className="animate-spin" />
              ) : (
                <Check size={15} />
              )}{" "}
              Approve
            </button>
            {/* Decline is the middle ground that did not exist. It gets equal
                billing with Approve; Block is demoted to an icon and gated by
                a confirm, because it is permanent and was previously one
                mistap away from the button next to it. */}
            <button
              type="button"
              onClick={() => declineRequest(r.id)}
              disabled={busyId === r.id}
              className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl border border-border bg-surface text-sm font-semibold text-muted transition-colors hover:bg-white/5 disabled:opacity-60"
            >
              <X size={15} /> Decline
            </button>
            <button
              type="button"
              onClick={() => setConfirmBlockId(r.id)}
              disabled={busyId === r.id}
              aria-label="Block this account"
              className="flex h-9 w-11 shrink-0 items-center justify-center rounded-xl border border-border bg-surface text-red-400 transition-colors hover:bg-white/5 disabled:opacity-60"
            >
              <Ban size={15} />
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      {/* The large "Messages" title used to sit here, under a sticky bar that
          already says @username. Two headers stacked on one screen, and the
          big one pushed the actual conversations below the fold. The unread
          count went with it — the bottom nav badges it, so nothing is lost. */}

      {/* Search */}
      <div className="px-4 pt-3">
        <div className="flex items-center gap-2">
        <div className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-2xl border border-border bg-surface px-3.5 focus-within:border-white/25">
          <Search size={17} className="shrink-0 text-faint" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void tryVaultPin();
            }}
            placeholder="Search messages"
            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-faint"
          />
        </div>
          <div className="relative shrink-0">
          <button
            type="button"
            onClick={() => setFiltersOpen((v) => !v)}
            aria-haspopup="menu"
            aria-expanded={filtersOpen}
            data-filters
            aria-label={filters.size > 0 ? `Filters, ${filters.size} on` : "Filters"}
            className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border bg-surface transition-colors ${
              filtersOpen || filters.size > 0
                ? "border-white/25 text-foreground"
                : "border-border text-muted"
            }`}
          >
            <SlidersHorizontal size={19} strokeWidth={2} />
            {filters.size > 0 && (
              // Ringed in the bar's own colour so it sits on the corner
              // rather than floating over the border — the same dot
              // Discover's filter wears.
              <span
                aria-hidden
                className="absolute right-[7px] top-[7px] h-2 w-2 rounded-full bg-accent ring-2 ring-surface"
              />
            )}
          </button>

          <FloatingMenu
            open={filtersOpen}
            onClose={() => setFiltersOpen(false)}
            origin="top-right"
            className="absolute right-0 top-12 min-w-[190px]"
          >
            {(Object.keys(ROW_FILTERS) as RowFilter[]).map((f) => {
              const on = filters.has(f);
              return (
                <button
                  key={f}
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={on}
                  onClick={() => toggleFilter(f)}
                  className="flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm font-semibold transition-colors hover:bg-white/[0.04]"
                >
                  <span
                    aria-hidden
                    className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[6px] border-[1.5px] ${
                      on ? "border-accent bg-accent text-accent-ink" : "border-border text-transparent"
                    }`}
                  >
                    <Check size={12} strokeWidth={3.2} />
                  </span>
                  {ROW_FILTERS[f].label}
                </button>
              );
            })}
            {filters.size > 0 && (
              <button
                type="button"
                onClick={() => {
                  setFilters(new Set());
                  setFiltersOpen(false);
                }}
                className="mt-1 flex w-full items-center gap-3 border-t border-border px-3 py-2.5 text-left text-sm font-semibold text-muted transition-colors hover:bg-white/[0.04]"
              >
                Clear filters
              </button>
            )}
          </FloatingMenu>
        </div>
        </div>
      </div>

      {/* Filter tabs, with the Pages arrow riding the end of the row.
          Not overflow-x-auto any more: the arrow is pushed to the right by
          ml-auto, which needs a row that is exactly as wide as the screen.
          Three pills and an arrow fit, so nothing was being scrolled to. */}
      <div className="flex gap-2 px-4 pb-1 pt-3">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`flex shrink-0 items-center gap-1.5 rounded-[14px] px-4 py-1.5 text-sm font-semibold transition-colors ${
              tab === t.key
                ? "bg-accent text-accent-ink"
                : "bg-surface text-muted"
            }`}
          >
            {t.label}
            {t.count > 0 && (
              <span
                className={`flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold ${
                  tab === t.key
                    ? "bg-accent-ink/15 text-accent-ink"
                    : "bg-accent text-accent-ink"
                }`}
              >
                {t.count}
              </span>
            )}
          </button>
        ))}

        {/* The arrow that opens today's UpDates, back where it used to
            be. The filter moved to the search bar, which is where every
            other list in the app keeps its filter. */}
        {/* Shown whether or not anybody has posted today. Gated on there
            being updates, it vanished exactly when it was needed: shut the
            strip, wait for every update to expire, and the arrow that would
            open it again had gone too — so the collapse could not be undone
            and the "add yours…" slot, the only way to write one from
            Messages, was unreachable until somebody else posted. */}
        {level === "normal" && (
          <PagesTrigger open={pagesOpen} pages={pages} me={me} onToggle={togglePages} />
        )}
      </div>

      {/* Locked chats: there when Messages opens, gone at the first scroll
          or touch, back on a pull. Only on the plain inbox, and only when
          there is something behind it. */}
      {level === "normal" && vault.locked > 0 && tab === "all" && !q.trim() && (
        <LockedChatsRow count={vault.locked} unread={vault.unread} />
      )}

      {/* The inbox only. The Vault and the locked list are not the chat
          list, and with no pages passed to either of them the strip was
          drawing a bare "add yours…" row on both. */}
      {level === "normal" && pagesOpen && <PagesStrip pages={pages} me={me} />}

      {/* Spotlight: a small deck of today's pages floating at the bottom
          right, shuffling itself; tap to open Spotlight on the one showing. */}
      {floatingPages && <FloatingPages pages={pages} />}

      {/* List */}
      {filtered.length === 0 ? (
        // An empty tab gets its scene; an empty search, on any tab, just says so.
        !q.trim() && tab === "unread" ? (
          <EmptyScene art={<EnvelopeArt />} title="Inbox zero" text="Every chat's read. Go outside, or start something." />
        ) : !q.trim() && tab === "requests" ? (
          <EmptyScene art={<KnockArt />} title="Door's clear" text="No requests. When someone new knocks, they wait here." />
        ) : !q.trim() && tab === "all" && level !== "normal" ? (
          <p className="px-8 py-16 text-center text-sm text-muted">
            {level === "locked"
              ? "No locked chats. Hold a chat in Messages and choose Lock chat."
              : "Your Vault is empty. Hold a locked chat and choose Hide in Vault."}
          </p>
        ) : (
          <p className="px-4 py-12 text-center text-sm text-faint">Nobody by that name.</p>
        )
      ) : (
        // Room at the foot, so the last chats can scroll up clear of the
        // floating Spotlight card rather than ending underneath it.
        <div className="flex flex-col pb-36 pt-1">
          {/* Requests explainer — what this tab is and what accepting does */}
          {tab === "requests" && (
            <div className="mx-4 mb-2 mt-2 rounded-2xl border border-border bg-surface px-4 py-3">
              <p className="text-sm font-semibold">Message requests</p>
              <p className="mt-0.5 text-xs leading-snug text-muted">
                People you don&apos;t follow land here first. They can&apos;t
                see when you&apos;ve read it until you approve, blocking is
                silent.
              </p>
            </div>
          )}

          {/* Pinned section — top of the "All" tab */}
          {pinnedRows.length > 0 && (
            <>
              <p className="flex items-center gap-1 px-4 pb-1 pt-2 text-[11px] font-bold uppercase tracking-widest text-faint">
                <Pin size={11} className="rotate-45 fill-faint" /> Pinned
              </p>
              {pinnedRows.map((r) => (
                <RowItem key={r.id} r={r} />
              ))}
              <div className="mx-4 my-1 h-px bg-border/50" />
            </>
          )}

          {/* Everything else, flat.
              The reference has PINNED and then one uncategorised list, so the
              "Unread" and "Earlier" headings are gone. The ORDER they produced
              is kept — unread first, then the rest — because that is what puts
              the conversations you care about at the top; only the two labels
              went. Unread rows are still obvious from the bold text and the
              count pill, which is how the reference distinguishes them too. */}
          {unreadRows.map((r) => (
            <RowItem key={r.id} r={r} />
          ))}
          {otherRows.map((r) => (
            <RowItem key={r.id} r={r} />
          ))}
        </div>
      )}

      {/* Long-press action menu */}
      {menuRow && (
        <BottomSheet open onClose={() => setMenuRow(null)} title={menuRow.name}>
          <div className="flex flex-col pb-3">
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => togglePin(menuRow)}
              className="flex items-center gap-3 rounded-xl px-3 py-3 text-left text-sm hover:bg-white/5 disabled:opacity-60"
            >
              {menuRow.pinned ? (
                <PinOff size={18} className="text-muted" />
              ) : (
                <Pin size={18} className="text-muted" />
              )}
              {menuRow.pinned ? "Unpin" : "Pin to top"}
            </button>
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => toggleMute(menuRow)}
              className="flex items-center gap-3 rounded-xl px-3 py-3 text-left text-sm hover:bg-white/5 disabled:opacity-60"
            >
              {menuRow.muted ? (
                <Bell size={18} className="text-muted" />
              ) : (
                <BellOff size={18} className="text-muted" />
              )}
              {menuRow.muted ? "Unmute" : "Mute"}
            </button>
            {/* The chat's level. What is offered depends on which list this
                is: a chat is locked from the inbox, hidden from the locked
                list, and brought back out from wherever it sits. */}
            {level === "normal" && (
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => setLevel(menuRow, "locked")}
                className="flex items-center gap-3 rounded-xl px-3 py-3 text-left text-sm hover:bg-white/5 disabled:opacity-60"
              >
                <Lock size={18} className="text-muted" />
                Lock chat
              </button>
            )}
            {level === "locked" && (
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => setLevel(menuRow, "hidden")}
                className="flex items-center gap-3 rounded-xl px-3 py-3 text-left text-sm hover:bg-white/5 disabled:opacity-60"
              >
                <EyeOff size={18} className="text-muted" />
                Hide in Vault
              </button>
            )}
            {level === "hidden" && (
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => setLevel(menuRow, "locked")}
                className="flex items-center gap-3 rounded-xl px-3 py-3 text-left text-sm hover:bg-white/5 disabled:opacity-60"
              >
                <Eye size={18} className="text-muted" />
                Unhide
              </button>
            )}
            {level !== "normal" && (
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => setLevel(menuRow, "normal")}
                className="flex items-center gap-3 rounded-xl px-3 py-3 text-left text-sm hover:bg-white/5 disabled:opacity-60"
              >
                <LockOpen size={18} className="text-muted" />
                Unlock chat
              </button>
            )}
            {/* One tap, with five seconds of Undo instead of a dialog: an
                accidental hold plus a mistap is now one tap to put back. */}
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => deleteChat(menuRow)}
              className="flex items-center gap-3 rounded-xl px-3 py-3 text-left text-sm text-red-400 hover:bg-white/5 disabled:opacity-60"
            >
              {actionBusy ? (
                <Loader2 size={18} className="animate-spin" />
              ) : (
                <Trash2 size={18} />
              )}
              {menuRow.isGroup ? "Leave group" : "Delete chat"}
            </button>
          </div>
        </BottomSheet>
      )}

      {pinFor && (
        <ChatPinSetup
          reason="first"
          onClose={() => setPinFor(null)}
          onDone={() => {
            const { row, next } = pinFor;
            setPinFor(null);
            void setLevel(row, next);
          }}
        />
      )}

      <ConfirmDialog
        open={confirmBlockId !== null}
        onClose={() => setConfirmBlockId(null)}
        onConfirm={() => {
          if (confirmBlockId) void blockRequest(confirmBlockId);
          setConfirmBlockId(null);
        }}
        icon={Ban}
        title="Block this account"
        body="They can't message or call you, and you stop seeing each other. Declining instead just removes the request."
        confirmLabel="Block"
      />
    </>
  );
}
