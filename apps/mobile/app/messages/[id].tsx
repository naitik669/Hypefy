import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  AppState,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import {
  ArrowUp,
  Ban,
  BellOff,
  Check,
  ChevronLeft,
  Copy,
  Flag,
  LogOut,
  MoreVertical,
  Image as ImageIcon,
  Mail,
  Paperclip,
  Pencil,
  Pin as PinIcon,
  Reply,
  Sticker as StickerIcon,
  Trash2,
  UserCircle,
  Users,
  X,
  type LucideIcon,
} from "lucide-react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import * as ImagePicker from "expo-image-picker";
import * as Clipboard from "expo-clipboard";
import { Image as ExpoImage } from "expo-image";
import { uuid } from "expo";
import type { Sticker } from "@hypefy/core/stickers";
import { ALBUM_MAX_ITEMS } from "@hypefy/core/chat-album";
import { dayLabel, faceLift, QUICK, sameDay, showsFace, TIME_BELOW, timeLabel } from "@hypefy/core/chat-rows";
import { FACES_SHOWN, lastMine, readMarkers, receiptFor } from "@hypefy/core/chat-receipts";
import { canEdit } from "@hypefy/core/chat-gestures";
import { isForwarded, forwardedBody } from "@hypefy/core/chat-forward";
import { unsendPrompt } from "@hypefy/core/chat-unsend";
import { frameIdOf } from "@hypefy/core/chat-reactions";
import { presenceLabel } from "@hypefy/core/presence";
import { readPoll, type Poll } from "@hypefy/core/chat-poll";
import { readLetterCard, type LetterCard, type OpenedLetter } from "@hypefy/core/dm-letter";
import { LetterBubble } from "@/letters/LetterBubble";
import { LetterComposer } from "@/letters/LetterComposer";
import { LetterReader } from "@/letters/LetterReader";
import { readChatSticker, type ChatSticker } from "@hypefy/core/chat-stickers";
import { PollCard, StickerCard } from "@/messages/StickerCards";
import { supabase } from "@/supabase";
import { signedIn } from "@/auth/who";
import {
  blockChat,
  editMessage,
  leaveChat,
  loadChatTheme,
  loadReactions,
  THREAD_PAGE,
  loadNewer,
  loadThread,
  withOlder,
  loadThreadHeader,
  markRead,
  sendMessage,
  setMuted,
  toggleReaction,
  unsendMessage,
  type ChatMessage,
  type ReactionRow,
  type ThreadHeader,
} from "@/messages/load";
import {
  groupReactions,
  heldActions,
  mergeUpdate,
  PRESENCE_COLOUR,
  quoteSnippet,
  toggleReactionRows,
  type HeldAction,
  type ReactionChip,
} from "@/messages/thread";
import { drafts } from "@/messages/saved-drafts";
import {
  isStandIn,
  markStandIn,
  newestAt,
  oneAtATime,
  orElse,
  rowKey,
  SEND_LIMIT_MS,
  settleRows,
  settleSent,
  standIn,
  withUnsent,
  wordsToKeep,
} from "@/messages/outgoing";
import { SafetyMenu } from "@/safety/SafetyMenu";
import { canReportMessage, type SafetyTarget } from "@/safety/menu";
import { Avatar } from "@/avatar";
import { AvatarFrame } from "@/cosmetics/AvatarFrame";
import { DisplayName } from "@/cosmetics/DisplayName";
import { Nameplate } from "@/cosmetics/Nameplate";
import { VerifiedStar } from "@/glyphs";
import { drawnAs } from "@/messages/media";
import { VaultGate } from "@/vault/VaultGate";
import { askDoor, vaultLock } from "@/vault/session";
import { cardOf, cardRoute, withCard } from "@/messages/cards";
import { PageReplyCard, SharedPostCard, SharedShotCard } from "@/messages/SharedCards";
import { albumOf, voiceOf } from "@/messages/bubbles";
import { LinkedText } from "@/messages/LinkedText";
import { VoiceBubble } from "@/messages/VoiceBubble";
import { AlbumFolder } from "@/messages/AlbumFolder";
import { StickerDrawer } from "@/stickers/StickerDrawer";
import { addPicks, pickUri, sendPicks, type ChatPick } from "@/messages/send-media";
import { ClipThumb, DocumentBubble, VideoBubble } from "@/messages/FileBubbles";
import { uploadVideo } from "@/create/upload-video";
import { renderWithManipulator } from "@/create/render";
import { listMyPacks, loadShelves, savePack, sendStickerTo, type Shelves } from "@/stickers/store";
import { packCardState, readPackCard, type PackCardState, type StickerPack } from "@hypefy/core/sticker-packs";
import { cardAddError, packMaker, railWith } from "@/stickers/packs";
import { PackCardBubble } from "@/stickers/PackCard";
import { searchGifs, sendGifTo, type GifFetch, type PhoneGif } from "@/stickers/gifs";
import { siteOrigin } from "@/site";
import { tolerate } from "@hypefy/core/query";
import type { Session } from "@supabase/supabase-js";
import { GiphyStickerPicture, MediaPicture, StickerPicture } from "@/messages/MessageMedia";
import { NoticeStrip } from "@/settings/controls";
import { useNotice } from "@/settings/notice";
import { Appear } from "@/motion/Appear";
import { SheetModal, useSheet } from "@/motion/SheetModal";
import { base, palette, family, type } from "@/theme";
import { findChatTheme, resolveBubble, type BubbleStyle, type ChatTheme } from "@hypefy/core/chat-looks";
import { readBorder, readHardShadow } from "@hypefy/core/css-paint";
import { Paint } from "@/ui/Paint";
import { ChatAmbient, ChatDecor } from "@/messages/ChatDecor";

/** The door was asked, and the reactions read, this recently: a catch-up need not ask again. */
const JUST_OPENED_MS = 10_000;

/**
 * One chat, drawn as the web's RealChatView draws it.
 *
 * **Realtime, which is the first subscription the phone makes.**
 * supabase-js's realtime works unchanged here. The channel is per
 * conversation and filtered server-side, so a phone in twenty chats
 * receives only the one it is looking at. Inserts add a row; updates
 * (unsent, edited, pinned) are merged into the row they change, as on the
 * web; reactions are read again when any changes; members' read positions
 * move "Seen" along.
 *
 * A channel says nothing about what happened while it was down, so each time
 * it joins again, and each time the app comes back to the front, the chat
 * reads everything from the last message it is sure of (`catchUp`).
 *
 * **A text you send** is drawn at once and settled by whichever brings the
 * server's row first (messages/outgoing.ts). One that did not go stays, and
 * is sent again only when tapped.
 *
 * The list is inverted rather than scrolled to the end: an inverted
 * FlatList starts at the newest message with no scroll call, so a chat
 * never opens at the top and jumps. This is the web's column-reverse
 * scroller, for the same reason.
 *
 * **The rows** follow the web: a day pill where the day changes, the other
 * person's face at the foot of each run of theirs (core chat-rows
 * showsFace, raised by faceLift past what hangs under the bubble), names
 * over their runs in a group, the quote of what a message answers, the
 * bubble with its time inside, reaction chips biting into its bottom edge,
 * and the words under your newest message ("Sent", "Seen 4m ago") or, in a
 * group, the faces of who has read to where.
 *
 * **Holding a message** opens the web's hold menu: the six quick reactions
 * over Reply, Copy, Edit, then Unsend on yours or Report on theirs. Report
 * goes to the same sheet as everywhere else, through report_message — see
 * sendSafetyReport. /child-safety tells people they can do this, and Play
 * requires that a chat can be reported from inside the app.
 *
 * **Where this differs from the web, and why**
 *  - No call button in the header: calls run on the browser's WebRTC, and
 *    this build carries no native WebRTC module. A button that cannot ring
 *    is worse than no button.
 *  - No microphone in the empty composer: the web shows one for voice notes,
 *    and the phone cannot record or play one yet. The send key appears as
 *    soon as there is something to send, as on the web.
 *  - The clip opens the gallery. The web's opens a sheet of camera, this
 *    chat's photos and the gallery; the phone picks up to ten from the gallery.
 *  - No sending a document: picking a file needs a native document picker
 *    this build does not carry. A document sent to you opens.
 *  - The box is one line, the web's input, and Enter sends.
 *  - Bubble styles and chat themes (premium) are drawn in the web's default
 *    colours, and a frame reaction is drawn as a plain sparkle.
 *
 *  - **A letter is written and read here, but not saved as a picture.**
 *    Saving needs a native screenshot module that is not in the installed
 *    build; see src/letters/LetterComposer.tsx. The attach menu lists only
 *    what this build can send.
 *
 * **What a chat on the web does and this does not:** voice notes, Select,
 * Forward, Pin and the pin board, Find a message, sticker favourites from a
 * message, swipe to reply, double-tap, typing indicators, the unread
 * divider, sending a poll, an album or a document, OneShots,
 * scheduled messages, nicknames, and E2EE, which is off and parked on both
 * clients. A message of a kind this
 * cannot draw says what kind it is rather than rendering blank.
 */
export default function Thread() {
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [messages, drawMessages] = useState<ChatMessage[] | null>(null);
  /** The list as it stands now, for what outlives a render: a catch-up, a send, the channel. */
  const shown = useRef<ChatMessage[] | null>(null);
  const setMessages = useCallback(
    (next: ChatMessage[] | null | ((prev: ChatMessage[] | null) => ChatMessage[] | null)) => {
      shown.current = typeof next === "function" ? next(shown.current) : next;
      drawMessages(shown.current);
    },
    [],
  );
  /** Messages not sent yet when the chat was shut, for when the PIN opens it again. Never drawn from here. */
  const heldBack = useRef<ChatMessage[]>([]);
  /** Changes the list, or what is held back from it while the chat is shut. */
  const change = useCallback(
    (next: (prev: ChatMessage[]) => ChatMessage[]) => {
      if (shown.current) setMessages(next(shown.current));
      else heldBack.current = next(heldBack.current);
    },
    [setMessages],
  );
  const [reactions, setReactions] = useState<ReactionRow[]>([]);
  /** The newest message when the chat was read: later ones arrived while it was open, and move in. */
  const [newestAtLoad, setNewestAtLoad] = useState("");
  const [header, setHeader] = useState<ThreadHeader | null>(null);
  /** The chat's theme (conversations.theme), drawn behind the list and on text bubbles. */
  const theme = findChatTheme(header?.themeId);
  const [me, setMe] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** A locked or hidden chat, and the PIN has not been entered: nothing of it is drawn. */
  const [shut, setShut] = useState(false);
  const [draft, setDraft] = useState("");
  /** What was in the box before an edit took it over: put back when the edit ends. */
  const aside = useRef("");
  /** The saved draft has been read, so the box is now what to save. */
  const [draftRead, setDraftRead] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  /** Photos and videos to go with the next Send, the draft as their caption. */
  const [picks, setPicks] = useState<ChatPick[]>([]);
  const attached = picks.length > 0;
  const [shelves, setShelves] = useState<Shelves | null>(null);
  /*
   * Your packs, for whether a pack card says Add pack, In your stickers or
   * Yours already (core packCardState). Read only once the thread holds a
   * pack card, as the web does (hasPackCards).
   */
  const [packRail, setPackRail] = useState<StickerPack[]>([]);
  const [packAdding, setPackAdding] = useState<string | null>(null);
  const [packErrors, setPackErrors] = useState<Record<string, string>>({});
  const hasPackCards = (messages ?? []).some((m) => m.kind === "sticker_pack");
  useEffect(() => {
    if (!hasPackCards) return;
    let live = true;
    void listMyPacks(supabase as never).then((r) => {
      if (!live) return;
      if (r.ok) setPackRail(r.value);
      else console.warn("[thread] packs not read", r.error);
    });
    return () => {
      live = false;
    };
  }, [hasPackCards]);

  /** The web's addPackFromCard: add without leaving the chat, the error on the card. */
  async function addPackFromCard(msgId: string, code: string) {
    if (packAdding) return;
    setPackAdding(msgId);
    setPackErrors(({ [msgId]: _gone, ...rest }) => rest);
    const res = await savePack(supabase as never, code);
    setPackAdding(null);
    if (!res.ok) {
      setPackErrors((e) => ({ ...e, [msgId]: cardAddError(res.error) }));
      return;
    }
    setPackRail((rail) => railWith(rail, res.value));
  }
  const [shelvesError, setShelvesError] = useState<string | null>(null);
  const [reporting, setReporting] = useState<SafetyTarget | null>(null);
  /** The held message, and when it was held: the edit window is judged then, as the web's menu.at. */
  const [held, setHeld] = useState<{ message: ChatMessage; at: number } | null>(null);
  /** A letter out of its envelope and open, from the bubble that fetched it. */
  const [reading, setReading] = useState<{ letter: OpenedLetter; from: string | null; to: string | null } | null>(null);
  // The web's attach menu. It lists what this build can actually send:
  // camera, view once, documents and polls are not on the phone yet, so a
  // row for them would be a dead row.
  const [attachOpen, setAttachOpen] = useState(false);
  const [letterOpen, setLetterOpen] = useState(false);
  /** The clock "Seen 4m ago" is read against, moved on twice a minute as on the web. */
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [reactionSheet, setReactionSheet] = useState<string | null>(null);
  const [notice, say] = useNotice();
  /** Read inside the realtime handler and the reaction toggle, which outlive a render. */
  const meRef = useRef<string | null>(null);
  const reactionsRef = useRef<ReactionRow[]>([]);
  useEffect(() => {
    meRef.current = me;
    reactionsRef.current = reactions;
  }, [me, reactions]);

  const fetchAll = useCallback(async () => {
    try {
      const user = signedIn(await supabase.auth.getUser());
      if (!user) return { kind: "signed-out" as const };
      // Whether the chat is locked is asked beside the rest, as the web's
      // page does, so opening a chat waits no longer for it. Shut, what was
      // read goes no further than this function.
      const [door, thread, head] = await Promise.all([
        askDoor(id),
        loadThread(supabase as never, id),
        loadThreadHeader(supabase as never, id, user.id),
      ]);
      if (door.shut) return { kind: "shut" as const };
      // Reactions on what is shown. Missing reactions are not a reason to
      // refuse the chat, so a failed read draws none.
      const reacts = await loadReactions(supabase as never, thread.map((m) => m.id)).catch(() => []);
      return { kind: "ok" as const, level: door.level, messages: thread, reactions: reacts, header: head, me: user.id };
    } catch (e) {
      return {
        kind: "failed" as const,
        message: e instanceof Error ? e.message : "Could not open this chat.",
      };
    }
  }, [id]);

  /** Whether there is more above, and the read in flight for it. */
  const [hasOlder, setHasOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const olderBusy = useRef(false);
  /** Every message up to here has been read. Moved on by reading, never by the channel, which can miss some. */
  const upTo = useRef("");
  const loadedAt = useRef(0);
  /** Something arrived while there was no list to put it in: read again once there is. */
  const missed = useRef(false);
  /** Bumped whenever the chat is read afresh or shut, so a page asked for before then is dropped. */
  const visit = useRef(0);

  const apply = useCallback((result: Awaited<ReturnType<typeof fetchAll>>) => {
    visit.current += 1;
    if (result.kind === "signed-out") {
      router.replace("/");
      return;
    }
    if (result.kind === "failed") {
      setError(result.message);
      return;
    }
    setError(null);
    if (result.kind === "shut") {
      setShut(true);
      heldBack.current = [...heldBack.current, ...(shown.current ?? []).filter(isStandIn)];
      setMessages(null);
      setHeader(null);
      setMe(null);
      return;
    }
    setShut(false);
    setMessages(withUnsent(result.messages, [...heldBack.current, ...(shown.current ?? []).filter(isStandIn)], result.me));
    heldBack.current = [];
    upTo.current = newestAt(result.messages);
    loadedAt.current = Date.now();
    meRef.current = result.me;
    setHasOlder(result.messages.length === THREAD_PAGE);
    setNewestAtLoad(result.messages.reduce((at, m) => (m.created_at > at ? m.created_at : at), ""));
    setReactions(result.reactions);
    setHeader(result.header);
    setMe(result.me);
  }, [setMessages]);

  /**
   * The page above, as you near the top (the web's loadOlder). `messages` is
   * null while the chat is shut, so nothing is asked for behind the PIN.
   */
  const loadOlder = useCallback(async () => {
    const oldest = messages?.[0];
    if (!oldest || !hasOlder || olderBusy.current) return;
    olderBusy.current = true;
    setLoadingOlder(true);
    const asked = visit.current;
    try {
      const older = await loadThread(supabase as never, id, oldest.created_at);
      const reacts = await loadReactions(supabase as never, older.map((m) => m.id)).catch(() => []);
      if (visit.current !== asked) return;
      setMessages((prev) => (prev ? withOlder(prev, older) : prev));
      setReactions((prev) => [...prev, ...reacts]);
      setHasOlder(older.length === THREAD_PAGE);
    } catch {
      if (visit.current === asked) say("Couldn't load older messages.", "error");
    } finally {
      olderBusy.current = false;
      setLoadingOlder(false);
    }
  }, [messages, hasOlder, id, say, setMessages]);

  /*
   * Locked while this screen is still here (away too long, or under another
   * screen): shut at once, without asking anyone.
   */
  const kept = useRef(false);
  useEffect(
    () =>
      vaultLock.subscribe(() => {
        if (kept.current) apply({ kind: "shut" });
      }),
    [apply],
  );

  /** Reads the reactions on what is shown now. Held in a ref so a new message does not make a new channel. */
  const readReactions = useRef(async () => {
    const asked = visit.current;
    const ids = (shown.current ?? []).filter((m) => !isStandIn(m)).map((m) => m.id);
    const rows = await loadReactions(supabase as never, ids).catch(() => null);
    if (rows && visit.current === asked) setReactions(rows);
  });

  /**
   * Reads what arrived while the channel was down or the phone slept. "ok"
   * only when everything up to now has been read.
   *
   * The door is asked again too: the chat may have been locked on another
   * device meanwhile. Not in the moments after opening, when it has just
   * been asked and this only closes the gap before the channel joined.
   */
  const readNewer = useCallback(async (): Promise<"ok" | "failed" | "shut"> => {
    const asked = visit.current;
    const from = upTo.current;
    if (!shown.current) return "shut";
    const justOpened = Date.now() - loadedAt.current < JUST_OPENED_MS;
    try {
      const [door, newer] = await Promise.all([justOpened ? null : askDoor(id), loadNewer(supabase as never, id, from)]);
      if (visit.current !== asked) return "shut";
      if (door) kept.current = door.level !== "normal";
      if (door?.shut) {
        apply({ kind: "shut" });
        return "shut";
      }
      const had = new Set(shown.current.map((m) => m.id));
      const mine = meRef.current ?? "";
      setMessages((prev) => (prev ? settleRows(prev, newer, mine) : prev));
      if (upTo.current === from) upTo.current = newestAt(newer, from);
      const theirs = newer.some((m) => m.sender_id !== mine);
      if (theirs && AppState.currentState === "active") void markRead(supabase as never, id);
      // Reactions say nothing of when they were made, so all are read again.
      if (!justOpened || newer.some((m) => !had.has(m.id))) void readReactions.current();
      return "ok";
    } catch {
      return "failed";
    }
  }, [id, apply, setMessages]);
  const [inTurn] = useState(() => oneAtATime<"ok" | "failed" | "shut">());
  const catchUp = useCallback(() => inTurn(() => orElse(readNewer(), SEND_LIMIT_MS, "failed" as const)), [inTurn, readNewer]);

  /** Bumped when the PIN opens the door, to read the chat again. */
  const [opened, setOpened] = useState(0);
  /*
   * Your draft: back in the box when the chat opens, saved as it changes, and
   * gone the moment the box is empty (the web's MessageInput). An edit
   * borrows the box, and its words are never a draft. A locked chat has none:
   * the drafts file is not behind the PIN.
   */
  useEffect(() => {
    if (!me || kept.current) return;
    let live = true;
    void drafts.read(me, id).then((was) => {
      if (!live) return;
      if (was) setDraft((now) => now || was);
      setDraftRead(true);
    });
    return () => {
      live = false;
    };
  }, [me, id]);
  /** Your own words in the box, and what was last saved for this chat. Read by a send that fails after you left. */
  const typed = useRef({ box: "", saved: "" });
  useEffect(() => {
    if (!me || !draftRead || kept.current) return;
    const box = editing ? aside.current : draft;
    // A message that did not go keeps its words here too, while the box is
    // empty: its bubble goes with the screen.
    typed.current = { box, saved: wordsToKeep(box, messages) };
    void drafts.write(me, id, typed.current.saved);
  }, [me, id, draft, draftRead, editing, messages]);
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      void drafts.flush();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      missed.current = false;
      const result = await fetchAll();
      if (cancelled) return;
      kept.current = result.kind === "ok" && result.level !== "normal";
      apply(result);
      // Read up to here, as the web does on opening a chat: the inbox's
      // unread count and the other person's "Seen" both come from this.
      if (result.kind === "ok") await markRead(supabase as never, id);
      if (result.kind === "ok" && missed.current) void catchUp();
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchAll, apply, id, opened, catchUp]);

  useEffect(() => {
    // The socket may not have noticed yet that it was dropped, so this asks
    // without waiting for the channel to join again.
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void catchUp();
    });
    return () => sub.remove();
  }, [catchUp]);

  useEffect(() => {
    /*
     * Filtered server-side on conversation_id. Without the filter every
     * message on Hypefy that this account may read arrives here and is
     * thrown away on the device — which is both the battery and the
     * bandwidth of a chat nobody has open.
     */
    const channel = supabase
      .channel(`messages:${id}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${id}`,
        },
        (payload) => {
          const next = payload.new as ChatMessage;
          if (!shown.current) missed.current = true;
          // The sender gets their own insert back through the channel as
          // well: settleRows keeps it to one bubble.
          setMessages((prev) => (prev ? settleRows(prev, [next], meRef.current ?? "") : prev));
          // A realtime row carries no joined post or Shot: read the card
          // (the web's hydratePost / hydrateShot), and draw it once it is in.
          if ((next.kind === "post" && next.post_id) || (next.kind === "shot" && next.shot_id)) {
            void withCard(supabase as never, next).then((full) => {
              if (full !== next) setMessages((prev) => (prev ? prev.map((m) => (m.id === full.id ? { ...m, post: full.post, shot: full.shot } : m)) : prev));
            });
          }
          // A theme change is announced as a system notice: read the theme again.
          if (next.kind === "system") {
            void loadChatTheme(supabase as never, id).then((themeId) => {
              if (themeId !== undefined) setHeader((h) => (h ? { ...h, themeId } : h));
            });
          }
          // Somebody else's, arriving while the chat is open: read.
          if (meRef.current && next.sender_id !== meRef.current) void markRead(supabase as never, id);
        },
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "messages", filter: `conversation_id=eq.${id}` },
        (payload) => {
          const next = payload.new as ChatMessage;
          setMessages((prev) => (prev ? mergeUpdate(prev, next) : prev));
        },
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "conversation_members", filter: `conversation_id=eq.${id}` },
        (payload) => {
          const r = payload.new as { user_id: string; last_read_at: string | null };
          setHeader((h) =>
            h
              ? {
                  ...h,
                  readers: h.readers.map((x) => (x.userId === r.user_id ? { ...x, lastReadAt: r.last_read_at ?? null } : x)),
                }
              : h,
          );
        },
      )
      .subscribe((status) => {
        if (status !== "SUBSCRIBED") return;
        if (shown.current) void catchUp();
        else missed.current = true;
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [id, catchUp, setMessages]);

  useEffect(() => {
    // The web refetches the affected set on any reaction change; so does this.
    const channel = supabase
      .channel(`reacts:${id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "message_reactions" }, () => void readReactions.current())
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [id]);

  /** Pick photos and videos from the gallery; Send sends them, the draft as their caption. */
  const pickMedia = useCallback(async () => {
    const chosen = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images", "videos"],
      allowsMultipleSelection: true,
      orderedSelection: true,
      selectionLimit: ALBUM_MAX_ITEMS,
      quality: 1,
    });
    if (chosen.canceled) return;
    const added = chosen.assets.map((a): ChatPick => {
      const { uri, width, height } = a;
      return a.type === "video"
        ? { type: "video", clip: { uri, width, height, mime: a.mimeType ?? null, size: a.fileSize ?? null } }
        : { type: "image", photo: { uri, width, height } };
    });
    const next = addPicks(picks, added);
    setSendError(next.problem);
    setPicks(next.picks);
  }, [picks]);

  const saveEdit = useCallback(async () => {
    if (!editing) return;
    const newBody = draft.trim();
    if (!newBody) return;
    const before = editing;
    setMessages((p) =>
      p ? p.map((x) => (x.id === before.id ? { ...x, body: newBody, edited_at: new Date().toISOString() } : x)) : p,
    );
    setEditing(null);
    setDraft(aside.current);
    if (!(await editMessage(supabase as never, before.id, newBody))) {
      setMessages((p) => (p ? p.map((x) => (x.id === before.id ? before : x)) : p));
      say("Couldn't edit message", "error");
    }
  }, [editing, draft, say, setMessages]);

  /** Sends wait for each other, so two in a row arrive in the order they were written. */
  const line = useRef<Promise<void>>(Promise.resolve());
  const deliver = useCallback(
    (mine: string, m: ChatMessage, again: boolean) => {
      line.current = line.current.then(async () => {
        if (again) {
          // The try that failed may have arrived all the same, its answer
          // lost. Only a chat read up to now can say that it did not.
          const read = await catchUp();
          const waiting = (shown.current ?? heldBack.current).some((x) => x.id === m.id);
          if (!waiting) return;
          if (read !== "ok") {
            change((p) => markStandIn(p, m.id, "failed"));
            return;
          }
        }
        const limit = new AbortController();
        const timer = setTimeout(() => limit.abort(), SEND_LIMIT_MS);
        const result = await sendMessage(supabase as never, id, m.body ?? "", m.reply_to_id, limit.signal);
        clearTimeout(timer);
        if ("error" in result) {
          change((p) => markStandIn(p, m.id, "failed"));
          if (result.refused) setSendError(result.error);
          if (gone.current && !kept.current) {
            const words = wordsToKeep(typed.current.box, shown.current);
            void drafts.swap(mine, id, typed.current.saved, words).then(drafts.flush);
            typed.current.saved = words;
          }
          return;
        }
        const row = result.row;
        if (row) change((p) => settleSent(p, m.id, row, mine));
        else void catchUp();
      });
    },
    [id, catchUp, change],
  );

  /** Draws the message at once, then sends it. */
  const sendText = useCallback(
    (mine: string, body: string, replyToId: string | null) => {
      const m = standIn({
        key: `temp-${uuid.v4()}`,
        conversationId: id,
        me: mine,
        body,
        replyToId,
        now: new Date().toISOString(),
        shown: shown.current ?? [],
        after: upTo.current,
      });
      change((p) => [...p, m]);
      deliver(mine, m, false);
    },
    [id, change, deliver],
  );

  /** Only ever by a tap: send_message cannot tell a second try from a second message. */
  const retry = useCallback(
    (m: ChatMessage) => {
      if (!me || !shown.current?.some((x) => x.id === m.id && x._status === "failed")) return;
      setSendError(null);
      change((p) => markStandIn(p, m.id, "pending"));
      deliver(me, m, true);
    },
    [me, change, deliver],
  );

  const send = useCallback(async () => {
    if (editing) {
      await saveEdit();
      return;
    }
    if (picks.length > 0) {
      if (sending || !me) return;
      setSending(true);
      setSendError(null);
      const result = await sendPicks({
        client: supabase as never,
        bucket: supabase.storage.from("chat-media") as never,
        render: renderWithManipulator,
        upload: uploadVideo,
        newId: () => uuid.v4(),
        userId: me,
        conversationId: id,
        picks,
        caption: draft,
        replyToId: replyTo?.id ?? null,
      });
      setSending(false);
      setSendError(result.error);
      // The picks and the words both stay, to send again.
      if (!result.ok) return;
      setPicks([]);
      setReplyTo(null);
      // Words that did not go stay in the box.
      if (!result.error) setDraft("");
      return;
    }
    const body = draft.trim();
    if (!body || sending || !me) return;
    // The bubble has the words from here, so the box is free for the next.
    setSendError(null);
    setDraft("");
    setReplyTo(null);
    sendText(me, body, replyTo?.id ?? null);
  }, [draft, sending, id, picks, me, replyTo, editing, saveEdit, sendText]);

  /** The empty chat's Hey, which has nothing typed to read. */
  const sayHey = useCallback(() => {
    if (me) sendText(me, "Hey", null);
  }, [me, sendText]);

  /** Opens the drawer, reading the shelves afresh so a sticker sent or made on the web is there. */
  const openDrawer = useCallback(async () => {
    setDrawerOpen(true);
    setShelvesError(null);
    if (!me) return;
    const read = await loadShelves(supabase as never, me);
    if (read.ok) setShelves(read.value);
    else setShelvesError("Your stickers didn't load. Close this and try again.");
  }, [me]);

  /**
   * Send a letter, the web's sendLetter in RealChatView: the words go
   * nowhere but into send_letter, which writes a message with an empty
   * body. Nothing is drawn locally from them.
   */
  const sendLetter = useCallback(
    async (letter: {
      body: string;
      paper: string;
      envelope: string;
      wax: string;
      font: string;
      ink: string | null;
      items: unknown[];
      stamp: unknown;
      allowSave: boolean;
    }) => {
      const sent = tolerate<unknown>(
        await supabase.rpc("send_letter", {
          p_conversation_id: id,
          p_body: letter.body,
          p_paper: letter.paper,
          p_envelope: letter.envelope,
          p_wax: letter.wax,
          p_font: letter.font,
          p_ink: letter.ink,
          p_items: letter.items,
          p_stamp: letter.stamp,
          p_allow_save: letter.allowSave,
          p_reply_to_id: replyTo?.id ?? undefined,
        } as never),
        "send letter",
      );
      if (!sent) return false;
      // The row itself arrives through the channel, as a sticker's does.
      setReplyTo(null);
      setLetterOpen(false);
      return true;
    },
    [id, replyTo],
  );

  const sendSticker = useCallback(
    async (sticker: Sticker) => {
      setDrawerOpen(false);
      if (sending) return;
      setSending(true);
      setSendError(null);
      const sent = await sendStickerTo(supabase as never, id, sticker);
      setSending(false);
      // As with text, the row arrives through the channel.
      if (!sent.ok) setSendError("Couldn't send sticker.");
    },
    [sending, id],
  );

  /** The GIFs tab asks the site's /api/gifs with this phone's access token. */
  const askGifs = useCallback(async (query: string) => {
    const { session } = tolerate<{ session: Session | null }>(await supabase.auth.getSession(), "session");
    return searchGifs({ fetch: fetch as unknown as GifFetch, origin: siteOrigin(), token: session?.access_token ?? null, query });
  }, []);

  const sendGif = useCallback(
    async (gif: PhoneGif) => {
      setDrawerOpen(false);
      if (sending) return;
      setSending(true);
      setSendError(null);
      const sent = await sendGifTo(supabase as never, id, gif);
      setSending(false);
      // As with stickers, the row arrives through the channel.
      if (!sent.ok) setSendError(sent.error);
    },
    [sending, id],
  );

  /** Your reaction, drawn at once and put back if the server refuses it. */
  const react = useCallback(
    async (messageId: string, emoji: string) => {
      if (!me) return;
      const before = reactionsRef.current;
      setReactions(toggleReactionRows(before, messageId, me, emoji));
      const done = await toggleReaction(supabase as never, messageId, emoji);
      if (!done.ok) {
        setReactions(before);
        say(done.error, "error");
      }
    },
    [me, say],
  );

  const askUnsend = useCallback(
    (m: ChatMessage) => {
      const prompt = unsendPrompt(1);
      Alert.alert(prompt.title, prompt.body, [
        { text: "Cancel", style: "cancel" },
        {
          text: prompt.confirm,
          style: "destructive",
          onPress: () => {
            void (async () => {
              if (await unsendMessage(supabase as never, m.id)) {
                setMessages((p) => (p ? p.map((x) => (x.id === m.id ? { ...x, is_unsent: true, body: null } : x)) : p));
              } else {
                say("Couldn't unsend", "error");
              }
            })();
          },
        },
      ]);
    },
    [say, setMessages],
  );

  const pick = useCallback(
    (m: ChatMessage, action: HeldAction) => {
      setHeld(null);
      if (action === "reply") {
        if (editing) setDraft(aside.current);
        setEditing(null);
        setReplyTo(m);
      } else if (action === "copy") {
        if (m.body) {
          void Clipboard.setStringAsync(m.body);
          say("Copied");
        }
      } else if (action === "edit") {
        // Checked here as well as where it is offered: the menu can be open
        // when the window closes, and the refusal should be a sentence.
        if (!me || !canEdit({ ...m, kind: m.kind ?? "text", is_unsent: !!m.is_unsent }, me, Date.now())) {
          say("That message can no longer be edited");
          return;
        }
        setReplyTo(null);
        setPicks([]);
        if (!editing) aside.current = draft;
        setEditing(m);
        setDraft(m.body ?? "");
      } else if (action === "unsend") {
        askUnsend(m);
      } else if (action === "report" && canReportMessage(m, me)) {
        setReporting({
          type: "message",
          id: m.id,
          authorId: m.sender_id,
          username: header?.members[m.sender_id]?.username ?? header?.other?.username ?? null,
        });
      }
    },
    [me, header, say, askUnsend, editing, draft],
  );

  const toggleMute = useCallback(async () => {
    setOptionsOpen(false);
    if (!header || !me) return;
    const next = !header.muted;
    setHeader({ ...header, muted: next });
    if (!(await setMuted(supabase as never, id, me, next))) {
      setHeader((h) => (h ? { ...h, muted: !next } : h));
      say("Couldn't update mute", "error");
      return;
    }
    say(next ? "Notifications muted" : "Notifications unmuted", "success");
  }, [header, me, id, say]);

  const block = useCallback(async () => {
    setOptionsOpen(false);
    if (!(await blockChat(supabase as never, id))) {
      say("Couldn't block user", "error");
      return;
    }
    // Just "Blocked": block_message_request blocks and files no report.
    say("Blocked", "success");
    setTimeout(() => router.back(), 600);
  }, [id, say]);

  const leave = useCallback(() => {
    setOptionsOpen(false);
    const group = !!header?.isGroup;
    Alert.alert(group ? "Leave group" : "Delete chat", group ? "You'll stop getting its messages." : "It leaves your inbox. They aren't told.", [
      { text: "Cancel", style: "cancel" },
      {
        text: group ? "Leave" : "Delete",
        style: "destructive",
        onPress: () => {
          void (async () => {
            if (await leaveChat(supabase as never, id)) router.back();
            else say(group ? "Couldn't leave the group" : "Couldn't delete the chat", "error");
          })();
        },
      },
    ]);
  }, [header, id, say]);

  const list = useMemo(() => messages ?? [], [messages]);
  const rows = [...list].reverse();
  const chips = useMemo(() => groupReactions(reactions, me), [reactions, me]);
  const byId = useMemo(() => new Map(list.map((m) => [m.id, m])), [list]);
  const shaped = list.map((m) => ({ ...m, kind: m.kind ?? "text" }));
  const markers = header?.isGroup ? readMarkers(shaped, header.readers) : new Map<string, string[]>();
  const myLast = me ? lastMine(shaped, me) : null;
  const receipt = header
    ? receiptFor(myLast, header.readers, {
        isGroup: header.isGroup,
        faces: !!myLast && (markers.get(myLast.id)?.length ?? 0) > 0,
        now,
      })
    : null;

  const nameOf = (uid: string) =>
    uid === me ? "You" : (header?.members[uid]?.name ?? header?.title ?? "Someone");

  const hasText = draft.trim().length > 0;
  const presence = header && !header.isGroup ? presenceLabel(header.lastSeenAt) : null;

  if (shut) {
    return <VaultGate title="This chat is locked" onOpen={() => setOpened((n) => n + 1)} />;
  }

  return (
    <KeyboardAvoidingView
      style={base.screen}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      {/* The web's header: h-14 under the inset, chrome-bar, border/60. */}
      <View style={[styles.bar, { paddingTop: insets.top, height: 56 + insets.top }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => router.back()}
          style={styles.iconButton}
        >
          <ChevronLeft size={24} color={palette.foreground} />
        </Pressable>
        {header && header.isGroup ? (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel="Group info"
            onPress={() => router.push({ pathname: "/chat-info/[id]", params: { id } })}
            style={styles.who}
          >
            <GroupMark size={36} icon={18} />
            <View style={styles.whoText}>
              <Text style={styles.title} numberOfLines={1}>
                {header.title}
              </Text>
              <Text style={styles.sub} numberOfLines={1}>
                {header.memberCount} members
              </Text>
            </View>
          </Pressable>
        ) : header ? (
          // The chat's info page, as the web's header links (21 Dec 2026);
          // their profile is one tap on from there.
          <Pressable
            accessibilityRole="link"
            accessibilityLabel="Chat info"
            onPress={() => router.push({ pathname: "/chat-info/[id]", params: { id } })}
            style={styles.who}
          >
            <View>
              <AvatarFrame wearer={header.wearer} size={36}>
                <Avatar name={header.title} hue={header.other?.avatar_hue ?? 280} size={36} src={header.other?.avatar_url} />
              </AvatarFrame>
              {presence && presence.status !== "offline" && (
                <View style={[styles.presenceDot, { backgroundColor: PRESENCE_COLOUR[presence.status] }]} />
              )}
            </View>
            <View style={styles.whoText}>
              <View style={styles.nameRow}>
                <DisplayName name={header.title} profile={header.wearer} size={type.sm} style={styles.title} />
                {header.other?.is_verified && <VerifiedStar size={14} />}
              </View>
              {presence ? (
                <Text
                  style={[
                    styles.sub,
                    presence.status !== "offline" && { color: PRESENCE_COLOUR[presence.status] },
                  ]}
                  numberOfLines={1}
                >
                  {presence.text}
                </Text>
              ) : header.other?.username ? (
                <Text style={styles.sub} numberOfLines={1}>
                  @{header.other.username}
                </Text>
              ) : null}
            </View>
          </Pressable>
        ) : (
          <View style={styles.who} />
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Options"
          disabled={!header}
          onPress={() => setOptionsOpen(true)}
          style={styles.iconButton}
        >
          <MoreVertical size={20} color={palette.foreground} />
        </Pressable>
      </View>

      {error ? (
        <View style={base.centre}>
          <Text style={base.title}>Could not open this chat</Text>
          <Text style={[base.body, styles.gap]}>{error}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Try again"
            onPress={() => {
              setError(null);
              setOpened((n) => n + 1);
            }}
            style={styles.retry}
          >
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </View>
      ) : !messages ? (
        <View style={base.centre}>
          <ActivityIndicator color={palette.accent} />
        </View>
      ) : (
        <View style={styles.listArea}>
        {theme && <Paint css={theme.background} />}
        {theme?.ambient && <ChatAmbient kind={theme.ambient} />}
        <FlatList
          data={rows}
          keyExtractor={rowKey}
          renderItem={({ item, index }) => {
            const at = list.length - 1 - index;
            const prev = list[at - 1];
            const next = list[at + 1];
            const mine = item.sender_id === me;
            const kind = item.kind ?? "text";
            const newDay = !prev || !sameDay(prev.created_at, item.created_at);
            const showTime =
              !next ||
              next.sender_id !== item.sender_id ||
              !sameDay(next.created_at, item.created_at) ||
              new Date(next.created_at).getTime() - new Date(item.created_at).getTime() > 5 * 60 * 1000;
            const reacts = chips.get(item.id) ?? [];
            const face =
              !!me &&
              showsFace({ ...item, kind }, next ? { ...next, kind: next.kind ?? "text" } : undefined, me);
            const who = header?.members[item.sender_id];
            const replied = item.reply_to_id ? (byId.get(item.reply_to_id) ?? null) : null;
            const gone = !!(item.is_unsent || item.removed_at);
            return (
              <Row
                message={item}
                mine={mine}
                arriving={item.created_at > newestAtLoad}
                newDay={newDay}
                showTime={showTime}
                // The sender's own bubble style, else this side of the chat theme (web resolveBubble).
                look={resolveBubble({ mine, senderStyleId: header?.bubbleStyles[item.sender_id], theme })}
                face={face ? { name: who?.name ?? header?.title ?? "", hue: who?.hue ?? 280, src: who?.avatarUrl ?? null, username: who?.username ?? null, lift: faceLift({ kind }, reacts.length > 0, showTime) } : null}
                sender={
                  header?.isGroup && !mine && (!prev || prev.sender_id !== item.sender_id || newDay)
                    ? { name: nameOf(item.sender_id), nameplate: who?.nameplate ?? null }
                    : null
                }
                quote={replied ? { name: nameOf(replied.sender_id), text: quoteSnippet(replied) } : null}
                reacts={reacts}
                pageOwner={
                  mine
                    ? { name: header?.title ?? "", hue: header?.other?.avatar_hue ?? 280, avatarUrl: header?.other?.avatar_url ?? null }
                    : null
                }
                pack={(() => {
                  const card = readPackCard({ kind, is_unsent: item.is_unsent ?? false, metadata: item.metadata });
                  if (!card) return null;
                  return {
                    state: packCardState(card, me, packRail),
                    by: packMaker(card.ownerId, me, (uid) => header?.members[uid]?.name ?? null),
                    busy: packAdding === item.id,
                    error: packErrors[item.id] ?? null,
                    onAdd: () => void addPackFromCard(item.id, card.code),
                  };
                })()}
                albumSender={
                  mine
                    ? { name: "You", hue: 280, avatarUrl: null }
                    : { name: who?.name ?? header?.title ?? "Someone", hue: who?.hue ?? 280, avatarUrl: who?.avatarUrl ?? null }
                }
                onReactions={() => setReactionSheet(item.id)}
                onHold={gone || isStandIn(item) ? undefined : () => setHeld({ message: item, at: Date.now() })}
                onRetry={item._status === "failed" ? () => retry(item) : undefined}
                receipt={myLast?.id === item.id ? receipt : null}
                letters={(() => {
                  if (!header) return null;
                  // header.members holds everyone but you, so your own
                  // username is not here: your own letter shows no "From".
                  const from = mine ? null : header.members[item.sender_id]?.username ?? header.other?.username ?? null;
                  const to = mine ? header.other?.username ?? null : null;
                  return { from, to, onRead: (letter: OpenedLetter) => setReading({ letter, from, to }) };
                })()}
                cards={
                  me && header
                    ? {
                        viewerId: me,
                        // The sender as this viewer knows them (web: senderName in a group, else the peer).
                        askerName: nameOf(item.sender_id),
                        memberCount: header.isGroup ? header.memberCount : 2,
                        onError: say,
                      }
                    : null
                }
                readBy={(markers.get(item.id) ?? []).map((uid) => ({
                  name: nameOf(uid),
                  hue: header?.members[uid]?.hue ?? 280,
                  src: header?.members[uid]?.avatarUrl ?? null,
                }))}
              />
            );
          }}
          // Newest at the bottom with no scroll call, and new messages
          // extend the list where the eye already is.
          inverted
          contentContainerStyle={[styles.list, rows.length === 0 && styles.listEmpty]}
          keyboardShouldPersistTaps="handled"
          // Upside down, so its end is the top and its footer sits above the oldest.
          onEndReached={() => void loadOlder()}
          onEndReachedThreshold={0.5}
          ListFooterComponent={
            loadingOlder ? <ActivityIndicator size="small" color={palette.faint} style={styles.older} /> : undefined
          }
          ListEmptyComponent={
            header ? (
              <EmptyThread header={header} onHey={sayHey} />
            ) : undefined
          }
        />
        </View>
      )}

      {/* The web's composer: border-t border-border/60, px-3 py-2. */}
      <View style={[styles.composer, { paddingBottom: insets.bottom + 8 }]}>
        {sendError && <Text style={styles.sendError}>{sendError}</Text>}
        {attached && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={styles.picks} contentContainerStyle={styles.pickRow}>
            {picks.map((p) => (
              <View key={pickUri(p)} style={styles.attached}>
                {p.type === "image" ? (
                  <ExpoImage source={{ uri: p.photo.uri }} alt="Photo to send" contentFit="cover" style={styles.attachedImage} />
                ) : (
                  <ClipThumb uri={p.clip.uri} />
                )}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={p.type === "video" ? "Remove video" : "Remove photo"}
                  disabled={sending}
                  hitSlop={8}
                  onPress={() => setPicks((now) => now.filter((x) => x !== p))}
                  style={styles.attachedRemove}
                >
                  <X size={14} color="#fff" />
                </Pressable>
              </View>
            ))}
          </ScrollView>
        )}
        {replyTo && (
          <View style={styles.replyBanner}>
            <Reply size={13} color={palette.accent} />
            <Text style={styles.bannerText} numberOfLines={1}>
              Replying to{" "}
              <Text style={styles.bannerName}>{replyTo.sender_id === me ? "yourself" : nameOf(replyTo.sender_id)}</Text>
              : {quoteSnippet(replyTo)}
            </Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Cancel reply" hitSlop={8} onPress={() => setReplyTo(null)}>
              <X size={14} color={palette.faint} />
            </Pressable>
          </View>
        )}
        {editing && (
          <View style={[styles.replyBanner, styles.editBanner]}>
            <Pencil size={13} color={palette.accent} />
            <Text style={styles.bannerText} numberOfLines={1}>
              Editing: <Text style={styles.bannerBody}>{editing.body}</Text>
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel edit"
              hitSlop={8}
              onPress={() => {
                setEditing(null);
                setDraft(aside.current);
              }}
            >
              <X size={14} color={palette.faint} />
            </Pressable>
          </View>
        )}
        <View style={styles.composerRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Attach"
            disabled={sending || !!editing}
            onPress={() => setAttachOpen(true)}
            style={({ pressed }) => [styles.clip, pressed && styles.pressed]}
          >
            <Paperclip size={19} color={attached ? palette.accent : palette.muted} />
          </Pressable>
          <View style={styles.field}>
            <TextInput
              accessibilityLabel="Write a message"
              placeholder="Message…"
              placeholderTextColor={palette.faint}
              value={draft}
              onChangeText={setDraft}
              editable={!sending}
              returnKeyType="send"
              submitBehavior="submit"
              onSubmitEditing={() => void send()}
              style={[styles.input, !hasText && !attached && !editing && styles.inputTrailing]}
            />
            {!hasText && !attached && !editing && (
              // Stickers & GIFs, inside the field, only while the box is empty.
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Stickers"
                disabled={sending}
                onPress={() => void openDrawer()}
                style={({ pressed }) => [styles.stickerButton, drawerOpen && styles.stickerOn, pressed && styles.pressed]}
              >
                <StickerIcon size={20} color={drawerOpen ? palette.accent : palette.muted} />
              </Pressable>
            )}
          </View>
          {(hasText || attached || editing) && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={editing ? "Save changes" : picks.length > 1 ? `Send ${picks.length}` : "Send"}
              accessibilityState={{ disabled: sending, busy: sending }}
              disabled={sending}
              onPress={() => void send()}
              style={({ pressed }) => [styles.send, sending && styles.busy, pressed && styles.pressed]}
            >
              {sending ? (
                <ActivityIndicator color={palette.accentInk} />
              ) : editing ? (
                <Check size={20} strokeWidth={2.75} color={palette.accentInk} />
              ) : (
                <ArrowUp size={20} strokeWidth={2.6} color={palette.accentInk} />
              )}
              {picks.length > 1 && !sending && (
                <View style={styles.sendCount}>
                  <Text style={styles.sendCountText}>{picks.length}</Text>
                </View>
              )}
            </Pressable>
          )}
        </View>
      </View>
      <StickerDrawer
        open={drawerOpen}
        shelves={shelves}
        error={shelvesError}
        onClose={() => setDrawerOpen(false)}
        onPick={(s) => void sendSticker(s)}
        askGifs={askGifs}
        onGif={(g) => void sendGif(g)}
      />
      {attachOpen && (
        <AttachSheet
          onClose={() => setAttachOpen(false)}
          onPhotos={() => {
            setAttachOpen(false);
            void pickMedia();
          }}
          onLetter={() => {
            setAttachOpen(false);
            setLetterOpen(true);
          }}
        />
      )}
      {letterOpen && me && (
        <LetterComposer
          senderId={me}
          toName={header?.isGroup ? null : (header?.other?.username ?? null)}
          fromName={header?.members[me]?.username ?? null}
          bottomInset={insets.bottom}
          onCancel={() => setLetterOpen(false)}
          onSend={sendLetter}
        />
      )}
      {reading && (
        <LetterReader
          letter={reading.letter}
          from={reading.from}
          to={reading.to}
          onClose={() => setReading(null)}
        />
      )}
      {held && me && (
        <HeldMenu
          mine={held.message.sender_id === me}
          actions={heldActions(held.message, me, held.at).filter((a) => a !== "report" || canReportMessage(held.message, me))}
          bottom={insets.bottom + 16}
          onReact={(emoji) => {
            const target = held.message;
            setHeld(null);
            void react(target.id, emoji);
          }}
          onPick={(action) => pick(held.message, action)}
          onClose={() => setHeld(null)}
        />
      )}
      {optionsOpen && header && (
        <OptionsMenu
          top={insets.top + 48}
          isGroup={header.isGroup}
          muted={header.muted}
          username={header.isGroup ? null : (header.other?.username ?? null)}
          onProfile={(username) => {
            setOptionsOpen(false);
            router.push({ pathname: "/u/[username]", params: { username } });
          }}
          onMute={() => void toggleMute()}
          onLeave={leave}
          onBlock={() => void block()}
          onClose={() => setOptionsOpen(false)}
        />
      )}
      {reactionSheet && (
        <ReactionsSheet
          rows={reactions.filter((r) => r.message_id === reactionSheet)}
          me={me}
          nameOf={nameOf}
          faceOf={(uid) => ({
            hue: header?.members[uid]?.hue ?? 280,
            src: header?.members[uid]?.avatarUrl ?? null,
          })}
          onRemove={(emoji) => {
            const target = reactionSheet;
            setReactionSheet(null);
            void react(target, emoji);
          }}
          onClose={() => setReactionSheet(null)}
        />
      )}
      {reporting && (
        <SafetyMenu
          open
          onClose={() => setReporting(null)}
          target={reporting}
          viewerId={me}
        />
      )}
      <NoticeStrip text={notice} bottom={insets.bottom + 72} />
    </KeyboardAvoidingView>
  );
}

/* --- One row --------------------------------------------------------------- */

type Face = { name: string; hue: number; src: string | null; username: string | null; lift: number };

function Row({
  message,
  mine,
  arriving,
  newDay,
  showTime,
  face,
  sender,
  quote,
  reacts,
  pageOwner,
  pack,
  albumSender,
  onReactions,
  onHold,
  onRetry,
  receipt,
  readBy,
  look,
  cards,
  letters,
}: {
  message: ChatMessage;
  mine: boolean;
  /** It came in while the chat was open (the web's animate-msg-in). */
  arriving: boolean;
  newDay: boolean;
  /** For a poll or sticker card; null before the header and your id are known. */
  cards: CardsView | null;
  /** For a letter: the usernames on the paper, and where a read goes. */
  letters: { from: string | null; to: string | null; onRead: (letter: OpenedLetter) => void } | null;
  showTime: boolean;
  /** How a text bubble looks under a chat theme or the sender's bubble style; null for the app default. */
  look: Look;
  /** The other person's face at the foot of their run, or null. */
  face: Face | null;
  /** A group member's name over their run. */
  sender: { name: string; nameplate: string | null } | null;
  quote: { name: string; text: string } | null;
  reacts: ReactionChip[];
  /** Whose page a page reply answers: theirs when you sent it, else yours (null). */
  pageOwner: { name: string; hue: number; avatarUrl: string | null } | null;
  /** A pack card's button, worked out for whoever is reading; null when it is not one. */
  pack: PackView | null;
  /** Who sent an album, for its viewer: "You" on yours. */
  albumSender: { name: string; hue: number; avatarUrl: string | null };
  onReactions: () => void;
  /** Absent for a message that has gone, or not arrived: nothing to act on. */
  onHold?: () => void;
  /** Only for a message that did not send. */
  onRetry?: () => void;
  receipt: ReturnType<typeof receiptFor>;
  readBy: { name: string; hue: number; src: string | null }[];
}) {
  const kind = message.kind ?? "text";
  /** The reactions it already had when drawn: only a later one pops. */
  const [had] = useState(() => new Set(reacts.map((r) => r.emoji)));
  return (
    <Appear as="message" play={arriving}>
      {newDay && (
        <View style={styles.dayRow}>
          <Text style={styles.dayPill}>{dayLabel(message.created_at)}</Text>
        </View>
      )}
      {kind === "system" ? (
        // A notice the thread prints: no bubble, no face, no tick.
        <View style={styles.systemRow}>
          <Text style={styles.system}>
            <Text style={styles.systemDot}>• </Text>
            {message.body}
          </Text>
        </View>
      ) : (
        <View style={[styles.line, mine ? styles.lineMine : styles.lineTheirs]}>
          {!mine && (
            <View style={styles.faceSlot}>
              {face && (
                <Pressable
                  accessibilityRole="link"
                  accessibilityLabel={`${face.name}'s profile`}
                  disabled={!face.username}
                  onPress={() =>
                    face.username && router.push({ pathname: "/u/[username]", params: { username: face.username } })
                  }
                  style={{ marginBottom: face.lift }}
                >
                  <Avatar name={face.name} hue={face.hue} size={28} src={face.src} />
                </Pressable>
              )}
            </View>
          )}
          <View style={[styles.column, mine ? styles.columnMine : styles.columnTheirs]}>
            {message.pinned_at && !message.is_unsent && (
              <View style={styles.label}>
                <PinIcon size={9} color={palette.muted} />
                <Text style={styles.labelText}>Pinned</Text>
              </View>
            )}
            {isForwarded({ body: message.body, metadata: message.metadata as { forwarded?: boolean } | null }) && !message.is_unsent && (
              <View style={styles.label}>
                <Text style={styles.labelText}>Forwarded</Text>
              </View>
            )}
            {sender && (
              <View style={[styles.senderPlate, sender.nameplate ? styles.senderPlated : null]}>
                {sender.nameplate && <Nameplate id={sender.nameplate} style={StyleSheet.absoluteFill} />}
                <Text style={[styles.senderName, sender.nameplate ? styles.senderNamePlated : null]}>{sender.name}</Text>
              </View>
            )}
            {quote && (
              <Text style={styles.quote} numberOfLines={1}>
                <Text style={styles.quoteName}>{quote.name}</Text>
                {": "}
                {quote.text}
              </Text>
            )}
            <Bubble
              message={message}
              mine={mine}
              letters={letters}
              onHold={onHold}
              pageOwner={pageOwner}
              pack={pack}
              albumSender={albumSender}
              look={look}
              showTime={showTime}
              cards={cards}
            />
            {reacts.length > 0 && (
              <View style={[styles.chips, mine ? styles.chipsMine : styles.chipsTheirs]}>
                {reacts.map((r) => (
                  <Appear key={r.emoji} as="pop" play={!had.has(r.emoji)}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${r.emoji} ${r.count}`}
                    onPress={onReactions}
                    style={[styles.chip, r.mine && styles.chipMine]}
                  >
                    <Text style={styles.chipEmoji}>{frameIdOf(r.emoji) ? "✨" : r.emoji}</Text>
                    {r.count > 1 && <Text style={styles.chipCount}>{r.count}</Text>}
                  </Pressable>
                  </Appear>
                ))}
              </View>
            )}
            {onRetry && (
              <Pressable accessibilityRole="button" hitSlop={8} onPress={onRetry} style={styles.retrySend}>
                <Text style={styles.retrySendText}>Not sent. Tap to retry.</Text>
              </Pressable>
            )}
            {showTime && TIME_BELOW_HERE(message) && (
              <Text style={[styles.below, mine ? styles.belowMine : null]}>{timeLabel(message.created_at)}</Text>
            )}
          </View>
        </View>
      )}
      {readBy.length > 0 && (
        <View style={styles.readFaces} accessibilityLabel={`Seen by ${readBy.map((r) => r.name).join(", ")}`}>
          {readBy.slice(0, FACES_SHOWN).map((r) => (
            <Appear key={r.name} as="receipt">
              <Avatar name={r.name} hue={r.hue} size={16} src={r.src} />
            </Appear>
          ))}
          {readBy.length > FACES_SHOWN && <Text style={styles.readMore}>+{readBy.length - FACES_SHOWN}</Text>}
        </View>
      )}
      {receipt && (
        <Appear key={receipt.kind} as="receipt" style={styles.receipt}>
          {receipt.kind === "sent" && <View style={styles.receiptDot} />}
          <Text style={[styles.receiptText, receipt.kind === "seen" && styles.receiptSeen]}>
            {receipt.kind === "sending" ? "Sending…" : receipt.kind === "sent" ? "Sent" : receipt.label}
          </Text>
        </Appear>
      )}
    </Appear>
  );
}

/**
 * Whose time goes under the bubble rather than inside it: the web's
 * TIME_BELOW kinds, and stickers, which have no bubble to hold it.
 */
function TIME_BELOW_HERE(m: ChatMessage): boolean {
  if (m.is_unsent || m.removed_at) return false;
  const drawn = drawnAs(m);
  if (drawn && drawn.as !== "media") return true;
  // A pack card has no bubble to hold its time either (the web's list includes sticker_pack).
  if (readPackCard({ kind: m.kind ?? "text", is_unsent: false, metadata: m.metadata })) return true;
  // Nor a poll or an interactive sticker card (the web's list has poll and readChatSticker).
  if (asCard(m)) return true;
  // Nor a letter, which is an envelope with its own shadow (the web's list has letter).
  if (asLetter(m)) return true;
  return TIME_BELOW.has(m.kind ?? "text");
}

/** The envelope in this message, or null (core readLetterCard). */
function asLetter(m: ChatMessage): LetterCard | null {
  if (m.removed_at || m.is_unsent) return null;
  return readLetterCard({ kind: m.kind ?? "text", metadata: m.metadata });
}

/** A poll or interactive sticker in this message, or null (core readPoll / readChatSticker). */
function asCard(m: ChatMessage): { poll: Poll } | { sticker: ChatSticker } | null {
  const shape = { kind: m.kind ?? "text", body: m.body, is_unsent: !!m.is_unsent, metadata: m.metadata };
  if (m.removed_at) return null;
  const poll = readPoll(shape);
  if (poll) return { poll };
  const sticker = readChatSticker(shape);
  return sticker ? { sticker } : null;
}

/** What a poll or sticker card needs to know about who is reading (built in the list). */
type CardsView = { viewerId: string; askerName: string; memberCount: number; onError: (message: string) => void };

/** A pack card's button and line, for whoever is reading (built in the list). */
type PackView = { state: PackCardState; by: string | null; busy: boolean; error: string | null; onAdd: () => void };

type Look = { bubble: BubbleStyle; decor?: ChatTheme["decor"] } | null;

function Bubble({
  message,
  mine,
  onHold,
  pageOwner,
  pack,
  albumSender,
  look,
  showTime,
  cards,
  letters,
}: {
  message: ChatMessage;
  mine: boolean;
  look: Look;
  /** For a poll or sticker card; null before the header and your id are known. */
  cards: CardsView | null;
  /** The last bubble of a run, which is where a look's decoration sits. */
  showTime: boolean;
  pageOwner: { name: string; hue: number; avatarUrl: string | null } | null;
  pack: PackView | null;
  albumSender: { name: string; hue: number; avatarUrl: string | null };
  /** For a letter: the two usernames on the paper, and where a read goes. */
  letters: { from: string | null; to: string | null; onRead: (letter: OpenedLetter) => void } | null;
  /** Absent for a message that has gone. */
  onHold?: () => void;
}) {
  /*
   * An unsent or removed message leaves its row behind. Saying what
   * happened is the point — a blank bubble reads as a message that failed
   * to load, and the person it was sent to deserves to know one was
   * taken back rather than to wonder.
   */
  const gone = message.is_unsent || message.removed_at;
  const drawn = gone ? null : drawnAs(message);
  const unsupported = !gone && !drawn && message.kind && message.kind !== "text";
  const when = timeLabel(message.created_at);
  const card = cardOf(message);

  if (card?.as === "post") {
    return (
      <SharedPostCard
        post={card.post}
        author={card.author}
        slide={card.slide}
        showCaption={card.showCaption}
        onOpen={() => router.push(cardRoute(card))}
        onMore={onHold}
      />
    );
  }
  if (card?.as === "shot") {
    return <SharedShotCard shot={card.shot} author={card.author} onOpen={() => router.push(cardRoute(card))} onMore={onHold} />;
  }
  if (card?.as === "page") {
    return <PageReplyCard page={card.page} body={card.body} mine={mine} owner={pageOwner} messageId={message.id} onHold={onHold} />;
  }
  const packCard = !gone && pack ? readPackCard({ kind: message.kind ?? "text", is_unsent: false, metadata: message.metadata }) : null;
  if (packCard && pack) {
    return (
      <PackCardBubble
        card={packCard}
        state={pack.state}
        by={pack.by}
        mine={mine}
        busy={pack.busy}
        error={pack.error}
        onAdd={pack.onAdd}
        onOpen={() => router.push({ pathname: "/stickers/p/[code]", params: { code: packCard.code } })}
        onHold={onHold}
      />
    );
  }
  const envelope = !gone && letters ? asLetter(message) : null;
  if (envelope && letters) {
    return (
      <LetterBubble
        card={envelope}
        messageId={message.id}
        mine={mine}
        senderName={letters.from}
        toName={letters.to}
        onRead={letters.onRead}
        onHold={onHold}
      />
    );
  }
  const interactive = !gone && cards ? asCard(message) : null;
  if (interactive && cards) {
    const context = { messageId: message.id, mine, ...cards };
    // The hold is the card's edge, as on a voice note: its rows take taps.
    return (
      <Pressable disabled={!onHold} onLongPress={onHold} accessibilityHint={onHold ? "Hold for reactions and actions" : undefined}>
        {"poll" in interactive ? (
          <PollCard poll={interactive.poll} {...context} />
        ) : (
          <StickerCard sticker={interactive.sticker} {...context} />
        )}
      </Pressable>
    );
  }
  const voice = !gone && message.kind === "voice" ? voiceOf(message.body) : null;
  if (voice) return <VoiceBubble voice={voice} mine={mine} onHold={onHold} />;
  const album = !gone && message.kind === "album" ? albumOf(message.body) : null;
  if (album) {
    return (
      <AlbumFolder
        album={album}
        mine={mine}
        messageId={message.id}
        senderId={message.sender_id}
        at={message.created_at}
        sender={albumSender}
        onHold={onHold}
      />
    );
  }

  if (drawn?.as === "media") {
    return <MediaPicture kind={drawn.kind} url={drawn.url} size={drawn.size} when={when} onLongPress={onHold} />;
  }
  if (drawn?.as === "video") return <VideoBubble url={drawn.url} size={drawn.size} when={when} onHold={onHold} />;
  if (drawn?.as === "document") return <DocumentBubble doc={drawn.doc} mine={mine} onHold={onHold} />;
  if (drawn) {
    // A sticker is the picture alone, no bubble; time sits under it.
    return (
      <Pressable
        disabled={!onHold}
        onLongPress={onHold}
        accessibilityHint={onHold ? "Hold for reactions and actions" : undefined}
      >
        {drawn.as === "sticker" ? (
          <StickerPicture sticker={drawn.sticker} messageId={message.id} />
        ) : (
          <GiphyStickerPicture giphy={drawn.giphy} messageId={message.id} />
        )}
      </Pressable>
    );
  }

  if (gone) {
    // The web's unsent bubble: an outline, italic, faint.
    return (
      <View style={[styles.bubble, mine ? styles.tailMine : styles.tailTheirs, styles.goneBubble]}>
        <Text style={styles.goneText}>
          {message.is_unsent
            ? mine
              ? "You unsent this message"
              : "This message was unsent"
            : "This message was removed"}
        </Text>
        <Text style={[styles.time, styles.goneTime]}>{when}</Text>
      </View>
    );
  }

  /*
   * A chat theme or bubble style dresses plain text only, as on the web:
   * a pink tint over someone's photo is not a theme. Its background is
   * painted (ui/Paint) inside the bubble's corners; its border, a hard
   * shadow, the words' colour and face come from the same entry.
   *
   * Platform difference, kept here: two bubble styles (Aurora, Chrome) move
   * their gradient on the web (hy-drift, hy-shimmer). Here they stand still,
   * which is what the web itself shows under reduced motion: animating an
   * SVG gradient's position has no native-driver path in React Native.
   */
  const failed = message._status === "failed";
  const dressed = look && !unsupported && !failed ? look : null;
  const tail = mine ? styles.tailMine : styles.tailTheirs;
  const corners = { borderRadius: 16, ...(mine ? { borderBottomRightRadius: 6 } : { borderBottomLeftRadius: 6 }) };
  const border = dressed ? readBorder(dressed.bubble.border) : null;
  const shadow = dressed ? readHardShadow(dressed.bubble.boxShadow) : null;
  const decorated = !!(dressed?.decor && showTime);
  const ink = dressed ? { color: dressed.bubble.color } : null;
  const face = dressed?.bubble.fontFamily?.includes("monospace") ? styles.mono : null;
  const meta = dressed ? { color: dressed.bubble.meta } : null;

  return (
    <Pressable
      disabled={!onHold}
      onLongPress={onHold}
      accessibilityHint={onHold ? "Hold for reactions and actions" : undefined}
      style={[
        styles.bubble,
        tail,
        dressed ? styles.dressed : mine ? styles.mine : styles.theirs,
        border && { borderWidth: border.width, borderColor: border.color, borderStyle: border.style },
        decorated && styles.decorated,
        failed && styles.failed,
      ]}
    >
      {shadow && (
        <View
          pointerEvents="none"
          style={[
            styles.hardShadow,
            corners,
            // Over the border box, not just inside the border: a CSS shadow is cast by the whole box.
            (() => {
              const out = -(border?.width ?? 0);
              return { top: out, left: out, right: out, bottom: out };
            })(),
            { backgroundColor: shadow.color, transform: [{ translateX: shadow.x }, { translateY: shadow.y }] },
          ]}
        />
      )}
      {dressed && <Paint css={dressed.bubble.background} clip={corners} />}
      {decorated && dressed?.decor && <ChatDecor decor={dressed.decor} mine={mine} />}
      <Text style={[styles.body, mine ? styles.bodyMine : null, ink, face, unsupported && styles.quiet, failed && styles.failedText]}>
        {unsupported ? (
          `Sent a ${message.kind} — open it on the web`
        ) : (
          <LinkedText body={forwardedBody(message.body) ?? message.body ?? ""} onHold={onHold} />
        )}
      </Text>
      <View style={styles.timeRow}>
        {message.edited_at && <Text style={[styles.time, styles.edited, mine && styles.timeMine, meta]}>edited ·</Text>}
        <Text style={[styles.time, mine && styles.timeMine, meta, failed && styles.failedText]}>{when}</Text>
      </View>
    </Pressable>
  );
}

/* --- Empty chat ------------------------------------------------------------- */

/**
 * The web's EmptyThread. It also names the people you both follow when
 * there are three or more; that read (lib/hype-proof) is not on the phone,
 * so this is the plain empty chat the web falls back to.
 */
function EmptyThread({ header, onHey }: { header: ThreadHeader; onHey: () => void }) {
  if (header.isGroup) {
    return (
      <View style={styles.empty}>
        <GroupMark size={64} icon={30} />
        <Text style={[styles.emptyName, styles.emptyGroupName]}>{header.title}</Text>
        <Text style={styles.emptyLine}>{header.memberCount} members</Text>
      </View>
    );
  }
  return (
    <View style={[styles.empty, styles.emptyGap]}>
      <Users size={26} color={palette.faint} />
      <Text style={styles.emptyName}>{header.title}</Text>
      <Text style={[styles.emptyLine, styles.emptyLineUp]}>This is the start of your conversation.</Text>
      <Pressable accessibilityRole="button" onPress={onHey} style={({ pressed }) => [styles.hey, pressed && styles.pressed]}>
        <Text style={styles.heyText}>Hey</Text>
      </Pressable>
    </View>
  );
}

/** A group's mark: the web's squircle in linear-gradient(140deg, hsl(210 70% 52%), hsl(260 65% 42%)). */
function GroupMark({ size, icon }: { size: number; icon: number }) {
  const r = size * 0.3;
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="group" x1="0.18" y1="0.12" x2="0.82" y2="0.88">
            <Stop offset="0" stopColor="#2f85da" />
            <Stop offset="1" stopColor="#5425b1" />
          </LinearGradient>
        </Defs>
        <Rect width={size} height={size} rx={r} ry={r} fill="url(#group)" />
      </Svg>
      <Users size={icon} color="rgba(255,255,255,0.95)" />
    </View>
  );
}

/* --- Hold menu ---------------------------------------------------------------- */

const HELD: Record<HeldAction, { label: string; icon: LucideIcon; danger?: boolean }> = {
  reply: { label: "Reply", icon: Reply },
  copy: { label: "Copy", icon: Copy },
  edit: { label: "Edit", icon: Pencil },
  unsend: { label: "Unsend", icon: Trash2, danger: true },
  report: { label: "Report", icon: Flag, danger: true },
};

/**
 * The web's long-press menu, docked to the bottom on the sender's side
 * (Naitik, 27 Nov: one place, always): the quick reactions in a pill, the
 * actions in a w-44 card under them, over a black/40 scrim.
 */
function HeldMenu({
  mine,
  actions,
  bottom,
  onReact,
  onPick,
  onClose,
}: {
  mine: boolean;
  actions: HeldAction[];
  bottom: number;
  onReact: (emoji: string) => void;
  onPick: (action: HeldAction) => void;
  onClose: () => void;
}) {
  const side = mine ? { right: 12, alignItems: "flex-end" as const } : { left: 12, alignItems: "flex-start" as const };
  return (
    <Modal transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.scrim} />
      <Appear as="menu" style={[styles.heldDock, { bottom, transformOrigin: mine ? "bottom right" : "bottom left" }, side]}>
        <View style={styles.quick}>
          {QUICK.map((e) => (
            <Pressable
              key={e}
              accessibilityRole="button"
              accessibilityLabel={`React ${e}`}
              onPress={() => onReact(e)}
              style={({ pressed }) => [styles.quickButton, pressed && styles.quickPressed]}
            >
              <Text style={styles.quickEmoji}>{e}</Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.actions}>
          {actions.map((key) => {
            const a = HELD[key];
            const Icon = a.icon;
            const colour = a.danger ? palette.danger : palette.foreground;
            return (
              <Pressable
                key={key}
                accessibilityRole="button"
                onPress={() => onPick(key)}
                style={({ pressed }) => [styles.action, pressed && styles.actionPressed]}
              >
                <Icon size={17} color={colour} />
                <Text style={[styles.actionText, { color: colour }]}>{a.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </Appear>
    </Modal>
  );
}

/* --- Header options ------------------------------------------------------------ */

/**
 * The web's header menu (FloatingMenu w-52 under the ⋯). Find a message and
 * Pinned are not on the phone; a group's Report is not either, so a group
 * ends at Leave group.
 */
function OptionsMenu({
  top,
  isGroup,
  muted,
  username,
  onProfile,
  onMute,
  onLeave,
  onBlock,
  onClose,
}: {
  top: number;
  isGroup: boolean;
  muted: boolean;
  username: string | null;
  onProfile: (username: string) => void;
  onMute: () => void;
  onLeave: () => void;
  onBlock: () => void;
  onClose: () => void;
}) {
  return (
    <Modal transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={StyleSheet.absoluteFill} />
      <Appear as="menu" style={[styles.menu, { top, transformOrigin: "top right" }]}>
        {username && <MenuRow icon={UserCircle} label="View profile" onPress={() => onProfile(username)} />}
        <MenuRow icon={BellOff} active={muted} label={muted ? "Unmute notifications" : "Mute notifications"} onPress={onMute} />
        <MenuRow icon={LogOut} label={isGroup ? "Leave group" : "Delete chat"} onPress={onLeave} />
        {!isGroup && (
          <>
            <View style={styles.menuDivider} />
            <MenuRow icon={Ban} danger label="Block user" onPress={onBlock} />
          </>
        )}
      </Appear>
    </Modal>
  );
}

function MenuRow({
  icon: Icon,
  label,
  onPress,
  danger,
  active,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  danger?: boolean;
  active?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="menuitem"
      onPress={onPress}
      style={({ pressed }) => [styles.menuRow, pressed && styles.menuPressed]}
    >
      <Icon size={17} color={danger ? palette.danger : active ? palette.accent : palette.muted} />
      <Text style={[styles.menuText, danger && { color: palette.danger }]}>{label}</Text>
    </Pressable>
  );
}

/* --- Who reacted --------------------------------------------------------------- */

/** The web's attach menu, with the rows this build can send. */
function AttachSheet({ onClose, onPhotos, onLetter }: { onClose: () => void; onPhotos: () => void; onLetter: () => void }) {
  const insets = useSafeAreaInsets();
  const sheet = useSheet(true, onClose);
  return (
    <SheetModal sheet={sheet} dim={0.4}>
      <View {...sheet.panel} style={[styles.sheet, { paddingBottom: insets.bottom + 12 }]}>
        <View {...sheet.handle}>
          <View style={styles.grabber} />
        </View>
        <MenuRow icon={ImageIcon} label="Photo or video" onPress={onPhotos} />
        <MenuRow icon={Mail} label="Letter" onPress={onLetter} />
      </View>
    </SheetModal>
  );
}

function ReactionsSheet({
  rows,
  me,
  nameOf,
  faceOf,
  onRemove,
  onClose,
}: {
  rows: ReactionRow[];
  me: string | null;
  nameOf: (uid: string) => string;
  faceOf: (uid: string) => { hue: number; src: string | null };
  onRemove: (emoji: string) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const sheet = useSheet(true, onClose);
  return (
    <SheetModal sheet={sheet} dim={0.4}>
      <View {...sheet.panel} style={[styles.sheet, { paddingBottom: insets.bottom + 12 }]}>
        <View {...sheet.handle}>
          <View style={styles.grabber} />
          <Text style={styles.sheetTitle}>Reactions</Text>
        </View>
        {rows.map((r) => {
          const mineRow = r.user_id === me;
          const name = nameOf(r.user_id);
          const f = faceOf(r.user_id);
          return (
            <Pressable
              key={`${r.user_id}-${r.emoji}`}
              accessibilityRole={mineRow ? "button" : "text"}
              disabled={!mineRow}
              onPress={() => onRemove(r.emoji)}
              style={styles.sheetRow}
            >
              <Avatar name={name} hue={f.hue} size={40} src={f.src} />
              <View style={styles.sheetWho}>
                <Text style={styles.sheetName} numberOfLines={1}>
                  {name}
                </Text>
                {mineRow && <Text style={styles.sheetHint}>Tap to remove</Text>}
              </View>
              <Text style={styles.sheetEmoji}>{frameIdOf(r.emoji) ? "✨" : r.emoji}</Text>
            </Pressable>
          );
        })}
      </View>
    </SheetModal>
  );
}

const styles = StyleSheet.create({
  older: { paddingVertical: 12 },
  retry: {
    marginTop: 24,
    minHeight: 44,
    minWidth: 120,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 999,
    backgroundColor: palette.accent,
    paddingHorizontal: 22,
  },
  retryText: { color: palette.accentInk, fontFamily: family.bold, fontSize: type.sm },
  // Header: flex h-14 items-center gap-2 border-b border-border/60 chrome-bar px-2.
  bar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 8,
    backgroundColor: "rgba(10,10,10,0.96)",
    borderBottomWidth: 1,
    borderBottomColor: "rgba(42,42,42,0.6)",
  },
  iconButton: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  who: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 12 },
  whoText: { flexShrink: 1, minWidth: 0 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  title: {
    color: palette.foreground,
    fontFamily: family.semibold,
    fontSize: type.sm,
    lineHeight: 20,
    flexShrink: 1,
  },
  sub: { color: palette.muted, fontFamily: family.normal, fontSize: type.xs, lineHeight: 16 },
  // PresenceDot size sm: h-3 w-3, -bottom-0.5 -right-0.5, border-2 border-background.
  presenceDot: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: palette.background,
  },

  // The scroller: px-4 py-4, rows gap-1.5.
  list: { paddingHorizontal: 16, paddingVertical: 16, gap: 6 },
  listEmpty: { flexGrow: 1 },

  dayRow: { alignItems: "center", paddingVertical: 8 },
  dayPill: {
    overflow: "hidden",
    borderRadius: 999,
    backgroundColor: palette.surface,
    paddingHorizontal: 12,
    paddingVertical: 4,
    color: palette.muted,
    fontFamily: family.semibold,
    fontSize: 11,
  },
  systemRow: { alignItems: "center", paddingHorizontal: 24, paddingVertical: 4 },
  system: {
    maxWidth: "85%",
    textAlign: "center",
    color: palette.muted,
    fontFamily: family.bold,
    fontSize: 11,
    lineHeight: 15,
  },
  systemDot: { color: palette.accent },

  line: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  lineMine: { justifyContent: "flex-end" },
  lineTheirs: { justifyContent: "flex-start" },
  faceSlot: { width: 28 },
  column: { maxWidth: "80%" },
  columnMine: { alignItems: "flex-end" },
  columnTheirs: { alignItems: "flex-start" },

  label: { flexDirection: "row", alignItems: "center", gap: 4, marginBottom: 2, paddingHorizontal: 4 },
  labelText: {
    color: palette.muted,
    fontFamily: family.bold,
    fontSize: 10,
    letterSpacing: 1,
    textTransform: "uppercase",
  },
  senderPlate: {
    alignSelf: "flex-start",
    overflow: "hidden",
    borderRadius: 6,
    marginBottom: 2,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  senderPlated: { backgroundColor: "rgba(0,0,0,0.75)" },
  senderName: { color: palette.muted, fontFamily: family.semibold, fontSize: 11 },
  senderNamePlated: { color: palette.foreground },
  // mb-0.5 max-w-full truncate rounded-lg border-l-2 border-accent/60 bg-surface px-2 py-1 text-[11px] text-muted
  quote: {
    marginBottom: 2,
    maxWidth: "100%",
    overflow: "hidden",
    borderRadius: 8,
    borderLeftWidth: 2,
    borderLeftColor: "rgba(163,230,53,0.6)",
    backgroundColor: palette.surface,
    paddingHorizontal: 8,
    paddingVertical: 4,
    color: palette.muted,
    fontFamily: family.normal,
    fontSize: 11,
  },
  quoteName: { fontFamily: family.semibold },

  // min-w-[80px] rounded-2xl px-3.5 pt-2 pb-5 text-sm, the tail corner rounded-md.
  bubble: {
    minWidth: 80,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 20,
  },
  tailMine: { borderBottomRightRadius: 6 },
  tailTheirs: { borderBottomLeftRadius: 6 },
  mine: { backgroundColor: palette.accent },
  dressed: { backgroundColor: "transparent" },
  // mt-3 under a decoration, so it does not sit on the bubble above.
  decorated: { marginTop: 12 },
  hardShadow: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  mono: { fontFamily: "monospace" },
  listArea: { flex: 1 },
  theirs: { backgroundColor: palette.surface },
  body: { color: palette.foreground, fontFamily: family.normal, fontSize: type.sm, lineHeight: 20 },
  bodyMine: { color: palette.accentInk },
  quiet: { color: palette.muted, fontStyle: "italic" },
  goneBubble: { borderWidth: 1, borderColor: palette.border },
  goneText: { color: palette.faint, fontFamily: family.normal, fontSize: type.sm, lineHeight: 20, fontStyle: "italic" },
  goneTime: { position: "absolute", right: 10, bottom: 6, color: "rgba(127,127,127,0.6)" },
  // absolute bottom-1.5 right-2.5, text-[9px] font-medium.
  timeRow: { position: "absolute", right: 10, bottom: 6, flexDirection: "row", alignItems: "center", gap: 3 },
  time: { color: palette.faint, fontFamily: family.medium, fontSize: 9, lineHeight: 10 },
  timeMine: { color: "rgba(10,10,10,0.45)" },
  edited: { fontStyle: "italic" },

  // relative z-10 -mt-2.5 flex flex-wrap gap-1, pr-2 / pl-2.
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: -10, zIndex: 10 },
  chipsMine: { justifyContent: "flex-end", paddingRight: 8 },
  chipsTheirs: { justifyContent: "flex-start", paddingLeft: 8 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    borderRadius: 999,
    borderWidth: 2,
    borderColor: "rgba(0,0,0,0.45)",
    backgroundColor: palette.elevated,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  // ring-1 ring-inset ring-white/25: inside the 2px border, which RN cannot
  // draw twice, so the border itself lightens.
  chipMine: { borderColor: "rgba(255,255,255,0.25)" },
  chipEmoji: { fontSize: 13, lineHeight: 16 },
  chipCount: { marginLeft: 2, color: palette.foreground, fontFamily: family.bold, fontSize: 11 },
  below: { paddingHorizontal: 4, paddingTop: 2, color: palette.faint, fontFamily: family.normal, fontSize: 10 },
  belowMine: { textAlign: "right" },

  readFaces: { flexDirection: "row", justifyContent: "flex-end", alignItems: "center", gap: 4, paddingRight: 4, paddingTop: 4 },
  readMore: { color: palette.faint, fontFamily: family.bold, fontSize: 10 },
  // border-danger/45 bg-danger/10 text-danger, and the web's text-[11px] font-semibold line under it.
  failed: { borderWidth: 1, borderColor: "rgba(255, 69, 69, 0.45)", backgroundColor: "rgba(255, 69, 69, 0.1)" },
  failedText: { color: palette.danger },
  retrySend: { alignSelf: "flex-end", paddingHorizontal: 4, paddingVertical: 4 },
  retrySendText: { color: palette.danger, fontFamily: family.semibold, fontSize: 11 },
  receipt: { flexDirection: "row", justifyContent: "flex-end", alignItems: "center", gap: 4, paddingRight: 4, paddingTop: 4 },
  receiptDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: palette.faint },
  receiptText: { color: palette.faint, fontFamily: family.semibold, fontSize: 11 },
  receiptSeen: { color: palette.accent },

  // The inverted list draws its empty state upside down; this turns it back.
  empty: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 24, transform: [{ scaleY: -1 }] },
  emptyGap: { gap: 12 },
  emptyName: { color: palette.foreground, fontFamily: family.bold, fontSize: type.sm, textAlign: "center" },
  emptyGroupName: { marginTop: 16, fontFamily: family.semibold },
  emptyLine: { color: palette.muted, fontFamily: family.normal, fontSize: type.xs, textAlign: "center" },
  emptyLineUp: { marginTop: -4 },
  hey: { marginTop: 4, borderRadius: 999, backgroundColor: palette.accent, paddingHorizontal: 28, paddingVertical: 8 },
  heyText: { color: palette.accentInk, fontFamily: family.extrabold, fontSize: type.sm },

  composer: {
    paddingHorizontal: 12,
    paddingTop: 8,
    backgroundColor: palette.background,
    borderTopWidth: 1,
    borderTopColor: "rgba(42,42,42,0.6)",
  },
  composerRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  // h-11 w-10 rounded-full, Paperclip 19.
  clip: { width: 40, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  field: { flex: 1, justifyContent: "center" },
  // h-11 rounded-2xl bg-surface pl-4 text-sm; pr-11 with the sticker key inside.
  input: {
    height: 44,
    borderRadius: 16,
    backgroundColor: palette.surface,
    paddingLeft: 16,
    paddingRight: 16,
    paddingVertical: 0,
    color: palette.foreground,
    fontFamily: family.normal,
    fontSize: type.sm,
  },
  inputTrailing: { paddingRight: 44 },
  // absolute inset-y-0 right-1.5, h-[34px] w-[34px] rounded-xl.
  stickerButton: {
    position: "absolute",
    right: 6,
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  stickerOn: { backgroundColor: "rgba(163,230,53,0.12)" },
  // h-11 w-11 rounded-[14px] bg-accent.
  send: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.accent,
  },
  busy: { opacity: 0.4 },
  pressed: { transform: [{ scale: 0.9 }] },
  sendError: {
    paddingBottom: 8,
    color: palette.danger,
    fontFamily: family.normal,
    fontSize: type.xs,
  },
  // The web's attachment preview: h-16 w-16 rounded-lg, a dark x in its corner.
  picks: { flexGrow: 0, marginBottom: 4 },
  // Room on top and right for the corner buttons, which a scroll view clips.
  pickRow: { gap: 12, paddingTop: 8, paddingRight: 8, paddingBottom: 4 },
  attached: { width: 64, height: 64 },
  // -right-1 -top-1 h-[18px] min-w-[18px] rounded-full bg-white, as the web's picker counts.
  sendCount: { position: "absolute", right: -4, top: -4, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: "center", justifyContent: "center", backgroundColor: "#ffffff" },
  sendCountText: { color: "#000000", fontFamily: family.extrabold, fontSize: 10, lineHeight: 13 },
  attachedImage: { width: 64, height: 64, borderRadius: 8 },
  attachedRemove: {
    position: "absolute",
    top: -6,
    right: -6,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: "rgba(0,0,0,0.7)",
    alignItems: "center",
    justifyContent: "center",
  },
  // mb-2 flex items-center gap-2 rounded-lg bg-surface px-3 py-1.5 text-xs
  replyBanner: {
    marginBottom: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 8,
    backgroundColor: palette.surface,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  editBanner: { borderRadius: 12, paddingVertical: 8 },
  bannerText: { flex: 1, minWidth: 0, color: palette.muted, fontFamily: family.normal, fontSize: type.xs },
  bannerName: { color: palette.foreground, fontFamily: family.semibold },
  bannerBody: { color: palette.foreground },

  scrim: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: "rgba(0,0,0,0.4)" },
  heldDock: { position: "absolute" },
  // mb-2 flex gap-0.5 rounded-pill bg-elevated p-1 ring-1 ring-border
  quick: {
    flexDirection: "row",
    gap: 2,
    marginBottom: 8,
    borderRadius: 999,
    backgroundColor: palette.elevated,
    padding: 4,
    borderWidth: 1,
    borderColor: palette.border,
  },
  quickButton: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  quickPressed: { transform: [{ scale: 1.1 }] },
  quickEmoji: { fontSize: 20, lineHeight: 26 },
  // w-44 rounded-2xl bg-elevated p-1 ring-1 ring-border
  actions: {
    width: 176,
    overflow: "hidden",
    borderRadius: 16,
    backgroundColor: palette.elevated,
    padding: 4,
    borderWidth: 1,
    borderColor: palette.border,
  },
  // flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium
  action: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
  actionPressed: { backgroundColor: "rgba(255,255,255,0.05)" },
  actionText: { fontFamily: family.medium, fontSize: type.sm },

  // absolute right-1 top-12 w-52, rounded-2xl border bg-elevated/95, py-1.5
  menu: {
    position: "absolute",
    right: 4,
    width: 208,
    overflow: "hidden",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: "rgba(30,30,30,0.95)",
    paddingVertical: 6,
  },
  menuRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  menuPressed: { backgroundColor: "rgba(255,255,255,0.08)" },
  menuText: { color: palette.foreground, fontFamily: family.medium, fontSize: type.sm },
  menuDivider: { marginHorizontal: 12, marginVertical: 4, height: 1, backgroundColor: palette.border },

  sheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    backgroundColor: palette.elevated,
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  grabber: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: palette.border, marginBottom: 12 },
  sheetTitle: { color: palette.foreground, fontFamily: family.bold, fontSize: type.base, marginBottom: 8 },
  sheetRow: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 12, paddingHorizontal: 8, paddingVertical: 10 },
  sheetWho: { flex: 1, minWidth: 0 },
  sheetName: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm },
  sheetHint: { color: palette.muted, fontFamily: family.normal, fontSize: type.xs },
  sheetEmoji: { fontSize: 20 },

  gap: { marginTop: 10 },
});
