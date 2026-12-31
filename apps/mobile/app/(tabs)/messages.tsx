import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router, useFocusEffect } from "expo-router";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import {
  Ban,
  Bell,
  BellOff,
  Check,
  Eye,
  EyeOff,
  Lock,
  LockOpen,
  Pin,
  PinOff,
  Mail,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  Users,
  X,
} from "lucide-react-native";
import * as Haptics from "expo-haptics";
import { NO_VAULT, looksLikePin, type ChatLevel, type VaultOverview } from "@hypefy/core/chat-lock";
import { navSpace } from "@hypefy/tokens";
import { timeAgoShort } from "@hypefy/core/time";
import { supabase } from "@/supabase";
import { signedIn } from "@/auth/who";
import { leaveChat, loadInbox, inboxTitle, previewOf, setMuted, setPinned, wearerOf, type InboxRow } from "@/messages/load";
import {
  ROW_FILTERS,
  inboxSections,
  isUnreadRow,
  tabCounts,
  unreadBadge,
  type InboxTab,
  type RowFilter,
} from "@/messages/inbox-view";
import { chatStream } from "@/messages/stream";
import { Avatar } from "@/avatar";
import { AvatarFrame } from "@/cosmetics/AvatarFrame";
import { DisplayName } from "@/cosmetics/DisplayName";
import { Nameplate } from "@/cosmetics/Nameplate";
import { PLATE_FADE_PX } from "@/cosmetics/nameplate-geometry";
import { visibleNameplate } from "@hypefy/core/nameplates";
import { VerifiedStar } from "@/glyphs";
import { usePullToRefresh } from "@/ui/PullToRefresh";
import { Sheet } from "@/library/Sheet";
import { NoticeStrip } from "@/settings/controls";
import { useNotice } from "@/settings/notice";
import { toast } from "@/ui/toast";
import { loadOverview, movedWords, setChatLevel } from "@/vault/api";
import { onLevels, openOnly } from "@/vault/level-news";
import { LockedRow, useLockedRow } from "@/vault/LockedRow";
import { MenuRow } from "@/vault/MenuRow";
import { PinSetup } from "@/vault/PinSetup";
import { askVault, enter, vaultLock } from "@/vault/session";
import { VaultGate } from "@/vault/VaultGate";
import { VaultHeader } from "@/vault/VaultHeader";
import { useVaultHint } from "@/vault/VaultHint";
import { storyOrder, unseen, type DiaryEntry } from "@hypefy/core/spotlight";
import { deviceFiles } from "@/spotlight/files";
import { loadUpdates, readSeen, type Me } from "@/spotlight/load";
import { PagesStrip, PagesTrigger } from "@/spotlight/PagesStrip";
import { readOpen, writeOpen } from "@/spotlight/strip";
import { UpdateComposer } from "@/spotlight/UpdateComposer";
import { useMyUpdate } from "@/spotlight/useMyUpdate";
import { base, palette, type, family, radius } from "@/theme";

/**
 * The inbox, drawn as the web's Messages screen (MessagesHeader.tsx and
 * MessagesInbox.tsx): the big "Messages" title with a lime squircle to
 * start a chat, the search field and its filter menu, All / Unread /
 * Requests, pinned chats first, and each row's photo, name, last line,
 * time and count where the web puts them.
 *
 * Read each time it comes to the front, the first included: coming back from
 * a thread you have just read should not still show it unread, and a tab
 * navigator keeps the scene mounted so a plain effect never fires again.
 * While it is in front it is read again as messages come (messages/stream).
 * A refresh that fails keeps the chats on screen and says so in a toast.
 *
 * The locked lists do neither. Asking for one counts as using it, and would
 * keep the Vault open for as long as people wrote to you; and one that could
 * not be read shows the error page, not names nobody checked the PIN for.
 *
 * Where the phone differs, and why:
 * - With no chats the web lists people to message or follow under its words.
 *   Here a button opens that list's own screen, /people.
 * - No arrow beside the title. On the web it switches between accounts
 *   saved in this browser; the phone keeps one signed-in account, so the
 *   arrow would open nothing.
 * - No call-log button. Calls are web-only; a phone button to a call
 *   history it cannot place calls from would be a dead end.
 * - No floating Spotlight card or presence dot yet: those are still
 *   web-only. The UpDates row and its chip are here (src/spotlight).
 * - Deleting a chat from the hold menu asks in the system dialog, as it does
 *   inside the chat; the web deletes at once with five seconds of Undo.
 * - Block asks in the system dialog rather than the web's ConfirmDialog,
 *   with the web's words.
 *
 * Locked chats and the Vault (src/vault) are this same list at another
 * level, as on the web, behind the PIN: app/messages/locked.tsx and
 * vault.tsx draw `Inbox` with that level.
 */
export default function Messages() {
  return <Inbox level="normal" />;
}

export function Inbox({ level }: { level: ChatLevel }) {
  const insets = useSafeAreaInsets();
  const [threads, setThreads] = useState<InboxRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<InboxTab>("all");
  const [q, setQ] = useState("");
  const [filters, setFilters] = useState<Set<RowFilter>>(new Set());
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  /** A locked list with the PIN not entered: the door, and nothing else. */
  const [shut, setShut] = useState(false);
  const [vault, setVault] = useState<VaultOverview>(NO_VAULT);
  /** What "Add chats" can bring in to a locked list. */
  const [outside, setOutside] = useState<InboxRow[]>([]);
  /** The held chat, its sheet open. */
  const [held, setHeld] = useState<InboxRow | null>(null);
  /** Locking a first chat: the PIN is chosen, then the chat is locked. */
  const [pinFor, setPinFor] = useState<{ row: InboxRow; next: ChatLevel } | null>(null);
  const [notice, say] = useNotice();
  const lockedRow = useLockedRow();
  const { hint: vaultHint, hidden: tellWayIn } = useVaultHint();
  // Today's UpDates: the row across the top, its chip, and your composer.
  const [pages, setPages] = useState<DiaryEntry[]>([]);
  const [me, setMe] = useState<Me | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const [pagesOpen, setPagesOpen] = useState(true);
  const [composing, setComposing] = useState(false);
  const serverMine = useMemo(() => pages.find((p) => p.isSelf) ?? null, [pages]);
  const update = useMyUpdate(serverMine, me, userId);
  const others = useMemo(() => storyOrder(pages, fresh), [pages, fresh]);
  useEffect(() => {
    void readOpen(deviceFiles).then(setPagesOpen);
  }, []);
  const togglePages = useCallback(() => {
    setPagesOpen((v) => {
      void writeOpen(deviceFiles, !v);
      return !v;
    });
  }, []);
  /** The row is a side read: if it fails, Messages still opens without it. */
  const loadRow = useCallback(async (id: string) => {
    try {
      const [got, seen] = await Promise.all([loadUpdates(supabase as never, id), readSeen(deviceFiles)]);
      setUserId(id);
      setMe(got.me);
      setPages(got.entries);
      setFresh(new Set(unseen(got.entries, seen).map((e) => e.userId)));
    } catch {
      /* no row this time; the chats are what this screen is for */
    }
  }, []);

  const fetchAll = useCallback(async (): Promise<
    | { kind: "ok"; threads: InboxRow[]; outside: InboxRow[]; vault: VaultOverview | null }
    | { kind: "shut" }
    | { kind: "failed"; message: string } | { kind: "signed-out" }
  > => {
    try {
      const user = signedIn(await supabase.auth.getUser());
      if (!user) return { kind: "signed-out" };
      const id = user.id;
      setUserId(id);
      const read = (at: ChatLevel) => loadInbox(supabase as never, id, at);
      if (level !== "normal") {
        if (!(await askVault())) return { kind: "shut" };
        // Anything not already at this level can be brought in from the
        // three dots; a request is not a chat you have taken up.
        const [threads, locked, normal] = await Promise.all([
          read(level),
          level === "hidden" ? read("locked") : Promise.resolve([]),
          read("normal"),
        ]);
        return { kind: "ok", threads, outside: [...locked, ...normal.filter((r) => !r.isRequest)], vault: NO_VAULT };
      }
      void loadRow(id);
      const [threads, overview] = await Promise.all([
        read("normal"),
        loadOverview(supabase as never).catch(() => null),
      ]);
      return { kind: "ok", threads, outside: [], vault: overview };
    } catch (e) {
      return {
        kind: "failed",
        message: e instanceof Error ? e.message : "Could not load your messages.",
      };
    }
  }, [loadRow, level]);

  /** There is a list on screen to keep. */
  const listed = useRef(false);
  /** Reads are numbered as they are asked, so a slow one cannot undo what a later one drew. */
  const asked = useRef(0);
  const drawn = useRef(0);

  const apply = useCallback((result: Awaited<ReturnType<typeof fetchAll>>) => {
    if (result.kind === "signed-out") {
      router.replace("/");
      return;
    }
    if (result.kind === "failed") {
      if (level === "normal" && listed.current) toast("Couldn't refresh your chats.", "error");
      else setError(result.message);
      return;
    }
    setError(null);
    if (result.kind === "shut") {
      setShut(true);
      setThreads(null);
      setOutside([]);
      return;
    }
    setShut(false);
    listed.current = true;
    setThreads(result.threads);
    setOutside(result.outside);
    // Not known this time: keep the row, and the way into the Vault, as they were.
    if (result.vault) setVault(result.vault);
  }, [level]);
  // Locked while this list is still here, on screen or under a chat: shut now.
  useEffect(() => {
    if (level === "normal") return;
    return vaultLock.subscribe(() => {
      // Whatever was asked before this is not to open it again.
      drawn.current = ++asked.current;
      apply({ kind: "shut" });
    });
  }, [level, apply]);
  // Locked from its own page, or on another device: its row goes at once,
  // not when the next read works.
  useEffect(() => {
    if (level !== "normal") return;
    return onLevels(({ levels, moved }) => {
      if (moved && listed.current) drawn.current = ++asked.current;
      setThreads((now) => now && openOnly(now, (r) => r.id, levels));
      setHeld((now) => (now && openOnly([now], (r) => r.id, levels)[0]) ?? null);
    });
  }, [level]);

  const reload = useCallback(async () => {
    const turn = ++asked.current;
    const result = await fetchAll();
    if (turn < drawn.current) return;
    drawn.current = turn;
    apply(result);
  }, [fetchAll, apply]);
  // The web's pull to refresh, not Android's spinner (ui/PullToRefresh).
  // Held at full stretch it opens the Vault, when there is something in it.
  const pull = usePullToRefresh(reload, {
    onPull: lockedRow.show,
    onHold:
      level === "normal" && vault.hidden > 0
        ? () => {
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            router.push("/messages/vault");
          }
        : undefined,
  });

  const showLockedRow = lockedRow.show;
  useFocusEffect(
    useCallback(() => {
      void reload();
      showLockedRow();
    }, [reload, showLockedRow]),
  );
  useFocusEffect(
    useCallback(() => (level === "normal" ? chatStream.on(() => void reload()) : undefined), [level, reload]),
  );

  /**
   * The Vault has no button. Its PIN typed into this search, then Enter,
   * opens it. A wrong guess is simply a search for some digits: nothing on
   * screen says a door was tried.
   */
  const tryVaultPin = useCallback(async () => {
    if (level !== "normal" || vault.hidden === 0 || !looksLikePin(q)) return;
    const got = await enter(q.trim()).catch(() => null);
    if (!got?.ok) return;
    setQ("");
    router.push("/messages/vault");
  }, [level, vault.hidden, q]);

  /** Lock, hide, unhide or unlock the held chat. The database decides whether it may. */
  const moveTo = useCallback(
    async (row: InboxRow, next: ChatLevel) => {
      setHeld(null);
      const got = await setChatLevel(supabase as never, row.id, next).catch(() => null);
      if (!got?.ok) {
        // No PIN yet: choose one, then do what was asked.
        if (got?.needsPin) setPinFor({ row, next });
        else say(got?.error ?? "Couldn't change that chat.", "error");
        return;
      }
      say(movedWords(level, next), "success");
      await reload();
      // Show where it went, even when the row was already here and hidden.
      if (next === "locked") showLockedRow();
      if (next === "hidden") await tellWayIn();
    },
    [level, reload, say, showLockedRow, tellWayIn],
  );

  const setFlag = useCallback(
    async (row: InboxRow, flag: "pin" | "mute") => {
      setHeld(null);
      if (!userId) return;
      const done =
        flag === "pin"
          ? await setPinned(supabase as never, row.id, userId, !row.pinned)
          : await setMuted(supabase as never, row.id, userId, !row.muted);
      if (!done) {
        say("Couldn't update that chat.", "error");
        return;
      }
      say(flag === "pin" ? (row.pinned ? "Unpinned" : "Pinned to top") : row.muted ? "Unmuted" : "Muted");
      await reload();
    },
    [userId, reload, say],
  );

  const deleteChat = useCallback(
    (row: InboxRow) => {
      setHeld(null);
      const group = row.type === "group";
      Alert.alert(group ? "Leave group" : "Delete chat", group ? "You'll stop getting its messages." : "It leaves your inbox. They aren't told.", [
        { text: "Cancel", style: "cancel" },
        {
          text: group ? "Leave" : "Delete",
          style: "destructive",
          onPress: () => {
            void (async () => {
              if (await leaveChat(supabase as never, row.id)) await reload();
              else say(group ? "Couldn't leave the group" : "Couldn't delete the chat", "error");
            })();
          },
        },
      ]);
    },
    [reload, say],
  );

  /**
   * A request answered: the same three calls as the web. Decline is
   * leave_conversation (the thread leaves your inbox, nobody is blocked or
   * told); Block is block_message_request. A refusal is said, and the row
   * stays, rather than vanishing as if it had worked.
   */
  const answer = useCallback(
    async (id: string, fn: "approve_message_request" | "leave_conversation" | "block_message_request") => {
      setBusyId(id);
      const { error: rpcError } = await supabase.rpc(fn, { p_conversation_id: id });
      setBusyId(null);
      if (rpcError) {
        Alert.alert(
          fn === "approve_message_request"
            ? "Couldn't approve that request."
            : fn === "leave_conversation"
              ? "Couldn't decline that request."
              : "Couldn't block that account.",
          rpcError.message,
        );
        return;
      }
      await reload();
    },
    [reload],
  );

  const confirmBlock = useCallback(
    (id: string) => {
      Alert.alert(
        "Block this account",
        "They can't message or call you, and you stop seeing each other. Declining instead just removes the request.",
        [
          { text: "Cancel", style: "cancel" },
          { text: "Block", style: "destructive", onPress: () => void answer(id, "block_message_request") },
        ],
      );
    },
    [answer],
  );

  /*
   * A touch on the list puts the "Locked chats" row away, but not one on the
   * row itself. The row hears it first, so it says so here.
   */
  const onRow = useRef(false);
  const keepRow = useCallback(() => {
    onRow.current = true;
  }, []);
  const hideLockedRow = lockedRow.hide;
  const touched = useCallback(() => {
    if (!onRow.current) hideLockedRow();
    onRow.current = false;
  }, [hideLockedRow]);

  const sections = useMemo(
    () => (threads ? inboxSections(threads, tab, filters, q) : { pinned: [], rest: [] }),
    [threads, tab, filters, q],
  );
  const counts = useMemo(() => tabCounts(threads ?? []), [threads]);

  if (shut) {
    return (
      <VaultGate
        title={level === "hidden" ? "Vault" : "Locked chats"}
        look={level === "hidden" ? "case" : "plain"}
        onOpen={() => void reload()}
      />
    );
  }

  const header =
    level === "normal" ? (
      <MessagesHeader top={insets.top} />
    ) : (
      <VaultHeader level={level} here={threads ?? []} outside={outside} onMoved={(to) => void reload().then(() => (to === "hidden" ? tellWayIn() : undefined))} say={say} />
    );

  if (error) {
    return (
      <View style={base.screen}>
        {header}
        <View style={[base.screen, base.centre]}>
          <Text style={base.title}>Could not load your messages</Text>
          <Text style={[base.body, styles.gap]}>{error}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Try again"
            style={styles.retry}
            onPress={() => void reload()}
          >
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  if (!threads) {
    return (
      <View style={base.screen}>
        {header}
        <View style={[base.screen, base.centre]}>
          <ActivityIndicator color={palette.accent} />
        </View>
      </View>
    );
  }

  type Item = { key: string; kind: "pinned-head" } | { key: string; kind: "divider" } | { key: string; kind: "row"; row: InboxRow };
  const items: Item[] = [];
  if (sections.pinned.length > 0) {
    items.push({ key: "pinned-head", kind: "pinned-head" });
    for (const r of sections.pinned) items.push({ key: r.id, kind: "row", row: r });
    items.push({ key: "divider", kind: "divider" });
  }
  for (const r of sections.rest) items.push({ key: r.id, kind: "row", row: r });

  const tabs: { key: InboxTab; label: string; count: number }[] = [
    { key: "all", label: "All", count: 0 },
    { key: "unread", label: "Unread", count: counts.unread },
    { key: "requests", label: "Requests", count: counts.requests },
  ];

  const top = (
    <View>
      {/* Search, with the filter menu beside it (px-4 pt-3). */}
      <View style={styles.searchRow}>
        <View style={styles.search}>
          <Search size={17} color={palette.faint} />
          <TextInput
            value={q}
            onChangeText={setQ}
            onSubmitEditing={() => void tryVaultPin()}
            returnKeyType="search"
            placeholder="Search messages"
            placeholderTextColor={palette.faint}
            style={styles.searchInput}
            autoCorrect={false}
            autoCapitalize="none"
          />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={filters.size > 0 ? `Filters, ${filters.size} on` : "Filters"}
          accessibilityState={{ expanded: filtersOpen }}
          onPress={() => setFiltersOpen((v) => !v)}
          style={[styles.filterBtn, (filtersOpen || filters.size > 0) && styles.filterBtnOn]}
        >
          <SlidersHorizontal
            size={19}
            strokeWidth={2}
            color={filtersOpen || filters.size > 0 ? palette.foreground : palette.muted}
          />
          {filters.size > 0 && <View style={styles.filterDot} />}
        </Pressable>
      </View>
      {/* All / Unread / Requests (flex gap-2 px-4 pb-1 pt-3). */}
      <View style={styles.tabs}>
        {tabs.map((t) => {
          const on = tab === t.key;
          return (
            <Pressable
              key={t.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              onPress={() => setTab(t.key)}
              style={[styles.tab, on && styles.tabOn]}
            >
              <Text style={[styles.tabText, on && styles.tabTextOn]}>{t.label}</Text>
              {t.count > 0 && (
                <View style={[styles.tabCount, on && styles.tabCountOn]}>
                  <Text style={styles.tabCountText}>{t.count}</Text>
                </View>
              )}
            </Pressable>
          );
        })}
        {level === "normal" && <PagesTrigger open={pagesOpen} pages={pages} me={me} onToggle={togglePages} />}
      </View>
      {level === "normal" && vault.locked > 0 && tab === "all" && !q.trim() && (
        <LockedRow shown={lockedRow.shown} count={vault.locked} unread={vault.unread} onAppear={showLockedRow} onTouch={keepRow} />
      )}
      {level === "normal" && pagesOpen && <PagesStrip mine={update.mine} others={others} me={me} onCompose={() => setComposing(true)} />}

      {tab === "requests" && items.length > 0 && (
        <View style={styles.explainer}>
          <Text style={styles.explainerTitle}>Message requests</Text>
          <Text style={styles.explainerText}>
            People you don&apos;t follow land here first. They can&apos;t see when you&apos;ve read it until you
            approve, blocking is silent.
          </Text>
        </View>
      )}
    </View>
  );

  const empty =
    level !== "normal" && !q.trim() && tab === "all" ? (
      <Text style={styles.nothing}>
        {level === "locked"
          ? "No locked chats. Hold a chat in Messages and choose Lock chat."
          : "Your Vault is empty. Hold a locked chat and choose Hide in Vault."}
      </Text>
    ) : level === "normal" && threads.length === 0 ? (
      <View style={styles.empty}>
        <Text style={base.title}>No DMs yet</Text>
        <Text style={[base.body, styles.gap]}>Slide into someone&apos;s.</Text>
        <Pressable accessibilityRole="button" onPress={() => router.push("/people")} style={({ pressed }) => [styles.retry, pressed && { transform: [{ scale: 0.97 }] }]}>
          <Text style={styles.retryText}>Find people</Text>
        </Pressable>
      </View>
    ) : !q.trim() && tab === "unread" ? (
      <View style={styles.empty}>
        <Text style={base.title}>Inbox zero</Text>
        <Text style={[base.body, styles.gap]}>Every chat&apos;s read. Go outside, or start something.</Text>
      </View>
    ) : !q.trim() && tab === "requests" ? (
      <View style={styles.empty}>
        <Text style={base.title}>Door&apos;s clear</Text>
        <Text style={[base.body, styles.gap]}>No requests. When someone new knocks, they wait here.</Text>
      </View>
    ) : (
      <Text style={styles.nobody}>Nobody by that name.</Text>
    );

  return (
    <View style={base.screen}>
      {header}
      <View style={styles.pullBox} onTouchStart={touched} {...pull.panHandlers}>
      {pull.indicator}
      <FlatList
        data={items}
        onScroll={(e) => {
          pull.track(e);
          if (e.nativeEvent.contentOffset.y > 8 && lockedRow.shown) lockedRow.hide();
        }}
        scrollEventThrottle={16}
        overScrollMode="never"
        keyExtractor={(i) => i.key}
        keyboardShouldPersistTaps="handled"
        onScrollBeginDrag={() => setFiltersOpen(false)}
        ListHeaderComponent={top}
        renderItem={({ item }) =>
          item.kind === "pinned-head" ? (
            <View style={styles.pinnedHead}>
              <View style={styles.pinTilt}>
                <Pin size={11} color={palette.faint} fill={palette.faint} />
              </View>
              <Text style={styles.pinnedHeadText}>PINNED</Text>
            </View>
          ) : item.kind === "divider" ? (
            <View style={styles.divider} />
          ) : (
            <Row
              row={item.row}
              busy={busyId === item.row.id}
              onHold={() => {
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                setHeld(item.row);
              }}
              onApprove={() => void answer(item.row.id, "approve_message_request")}
              onDecline={() => void answer(item.row.id, "leave_conversation")}
              onBlock={() => confirmBlock(item.row.id)}
            />
          )
        }
        contentContainerStyle={{ paddingBottom: navSpace(insets.bottom) }}
        ListEmptyComponent={empty}
      />
      </View>
      {filtersOpen && (
        // The web's FloatingMenu catcher: a tap anywhere else closes it.
        <Pressable
          accessibilityLabel="Close filters"
          style={StyleSheet.absoluteFill}
          onPress={() => setFiltersOpen(false)}
        />
      )}
      {filtersOpen && (
        <View style={[styles.menu, { top: 64 + insets.top + 60 }]}>
          {(Object.keys(ROW_FILTERS) as RowFilter[]).map((f) => {
            const on = filters.has(f);
            return (
              <Pressable
                key={f}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                onPress={() =>
                  setFilters((prev) => {
                    const next = new Set(prev);
                    if (next.has(f)) next.delete(f);
                    else next.add(f);
                    return next;
                  })
                }
                style={styles.menuItem}
              >
                <View style={[styles.check, on && styles.checkOn]}>
                  <Check size={12} strokeWidth={3.2} color={on ? palette.accentInk : "transparent"} />
                </View>
                <Text style={styles.menuText}>{ROW_FILTERS[f].label}</Text>
              </Pressable>
            );
          })}
          {filters.size > 0 && (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setFilters(new Set());
                setFiltersOpen(false);
              }}
              style={[styles.menuItem, styles.menuClear]}
            >
              <Text style={[styles.menuText, { color: palette.muted }]}>Clear filters</Text>
            </Pressable>
          )}
        </View>
      )}

      <Sheet open={held !== null} onClose={() => setHeld(null)} title={held ? inboxTitle(held) : ""}>
        {held && (
          <>
            <MenuRow
              icon={held.pinned ? <PinOff size={18} color={palette.muted} /> : <Pin size={18} color={palette.muted} />}
              label={held.pinned ? "Unpin" : "Pin to top"}
              onPress={() => void setFlag(held, "pin")}
            />
            <MenuRow
              icon={held.muted ? <Bell size={18} color={palette.muted} /> : <BellOff size={18} color={palette.muted} />}
              label={held.muted ? "Unmute" : "Mute"}
              onPress={() => void setFlag(held, "mute")}
            />
            {level === "normal" && (
              <MenuRow icon={<Lock size={18} color={palette.muted} />} label="Lock chat" onPress={() => void moveTo(held, "locked")} />
            )}
            {level === "locked" && (
              <MenuRow icon={<EyeOff size={18} color={palette.muted} />} label="Hide in Vault" onPress={() => void moveTo(held, "hidden")} />
            )}
            {level === "hidden" && (
              <MenuRow icon={<Eye size={18} color={palette.muted} />} label="Unhide" onPress={() => void moveTo(held, "locked")} />
            )}
            {level !== "normal" && (
              <MenuRow icon={<LockOpen size={18} color={palette.muted} />} label="Unlock chat" onPress={() => void moveTo(held, "normal")} />
            )}
            <MenuRow
              danger
              icon={<Trash2 size={18} color="#f87171" />}
              label={held.type === "group" ? "Leave group" : "Delete chat"}
              onPress={() => deleteChat(held)}
            />
          </>
        )}
      </Sheet>
      {pinFor && (
        <PinSetup
          reason="first"
          onClose={() => setPinFor(null)}
          onDone={() => {
            const { row, next } = pinFor;
            setPinFor(null);
            void moveTo(row, next);
          }}
        />
      )}
      {vaultHint}
      <NoticeStrip text={notice} bottom={(level === "normal" ? navSpace(insets.bottom) : insets.bottom) + 16} />

      <UpdateComposer
        open={composing}
        onClose={() => setComposing(false)}
        current={update.current}
        onSaved={update.saved}
        onRemove={update.remove}
        me={me}
      />
      {(update.undo || update.failed) && (
        <View style={[styles.undo, { bottom: navSpace(insets.bottom) + 16 }]}>
          <Text style={styles.undoText} numberOfLines={1}>
            {update.undo ? "UpDate removed" : update.failed}
          </Text>
          {update.undo && (
            <Pressable accessibilityRole="button" hitSlop={8} onPress={update.undo.run}>
              <Text style={styles.undoAction}>Undo</Text>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

/**
 * MessagesHeader: h-[calc(4rem+var(--sat))] px-4, the title at 28px
 * extrabold, and the lime squircle (rounded-[14px], Plus 22 at 2.75) that
 * starts a chat. Drawn by the screen, not the navigator, because it is
 * Messages' own bar and not Home's.
 */
function MessagesHeader({ top }: { top: number }) {
  return (
    <View style={[styles.header, { height: 64 + top, paddingTop: top }]}>
      <Text style={styles.headerTitle} accessibilityRole="header">
        Messages
      </Text>
      {/* Letters, left of the new-chat key as on the web (the web also has
          a call log here; this build carries no calls). */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Letters"
        onPress={() => router.push("/messages/letters")}
        style={({ pressed }) => [styles.headerIcon, pressed && { opacity: 0.6 }]}
      >
        <Mail size={21} color={palette.foreground} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="New message"
        onPress={() => router.push("/messages/new")}
        style={({ pressed }) => [styles.newBtn, pressed && { transform: [{ scale: 0.9 }] }]}
      >
        <Plus size={22} strokeWidth={2.75} color={palette.accentInk} />
      </Pressable>
    </View>
  );
}

/** The web's GroupAvatar: 52 square at 30%, a blue-to-violet wash, Users 24. */
function GroupAvatar() {
  return (
    <View style={styles.groupAvatar}>
      <Svg width={52} height={52} style={StyleSheet.absoluteFill}>
        <Defs>
          {/* 140deg in CSS runs top-left to bottom-right, a little past 45. */}
          <LinearGradient id="g" x1="0.18" y1="0" x2="0.82" y2="1">
            <Stop offset="0" stopColor="hsl(210, 70%, 52%)" />
            <Stop offset="1" stopColor="hsl(260, 65%, 42%)" />
          </LinearGradient>
        </Defs>
        <Rect width={52} height={52} fill="url(#g)" />
      </Svg>
      <Users size={24} color="rgba(255,255,255,0.95)" />
    </View>
  );
}

function Row({
  row,
  busy,
  onHold,
  onApprove,
  onDecline,
  onBlock,
}: {
  row: InboxRow;
  busy: boolean;
  onHold: () => void;
  onApprove: () => void;
  onDecline: () => void;
  onBlock: () => void;
}) {
  const title = inboxTitle(row);
  const other = row.other;
  const wearer = wearerOf(row.type, other);
  const plate = wearer ? visibleNameplate(wearer) : null;
  const unread = isUnreadRow(row);
  const pending = row.isRequest;
  return (
    <View style={pending && styles.pendingWrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={unread ? `${title}, ${row.unread} unread` : title}
        onPress={() => router.push({ pathname: "/messages/[id]", params: { id: row.id } })}
        // Requests have their own actions. 420ms, the web's hold.
        onLongPress={pending ? undefined : onHold}
        delayLongPress={420}
        style={({ pressed }) => [styles.row, !pending && styles.rowPadded, pressed && styles.pressed]}
      >
        {/* Their nameplate, behind the row, as on the web (inset-x-2
            inset-y-1 rounded-2xl, fading out before the time on the right). */}
        {plate && <Nameplate id={plate} fadeRight={PLATE_FADE_PX} style={styles.plate} />}
        {row.type === "group" ? (
          <GroupAvatar />
        ) : (
          <AvatarFrame wearer={wearer} size={52}>
            <Avatar name={title} hue={other?.avatar_hue ?? 200} size={52} src={other?.avatar_url} radius={16} />
          </AvatarFrame>
        )}
        <View style={styles.text}>
          <View style={styles.titleRow}>
            <DisplayName name={title} profile={wearer} size={type.sm} style={[styles.title, unread && styles.titleUnread]} />
            {other?.is_verified && row.type !== "group" && <VerifiedStar size={14} />}
          </View>
          <Text style={[styles.preview, unread && styles.previewUnread]} numberOfLines={1}>
            {previewOf(row)}
          </Text>
        </View>
        <View style={styles.side}>
          <View style={styles.sideTop}>
            {row.pinned && (
              <View style={styles.pinTilt}>
                <Pin size={12} color={palette.faint} fill={palette.faint} />
              </View>
            )}
            {row.muted && <BellOff size={12} color={palette.faint} />}
            {row.lastAt && <Text style={styles.when}>{timeAgoShort(row.lastAt)}</Text>}
          </View>
          {unread && !pending && (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{unreadBadge(row.unread)}</Text>
            </View>
          )}
        </View>
      </Pressable>

      {pending && (
        <View style={styles.requestActions}>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={onApprove}
            style={[styles.approve, busy && styles.disabled]}
          >
            {busy ? (
              <ActivityIndicator size="small" color={palette.accentInk} />
            ) : (
              <Check size={15} color={palette.accentInk} />
            )}
            <Text style={styles.approveText}>Approve</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={onDecline}
            style={[styles.decline, busy && styles.disabled]}
          >
            <X size={15} color={palette.muted} />
            <Text style={styles.declineText}>Decline</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Block this account"
            disabled={busy}
            onPress={onBlock}
            style={[styles.block, busy && styles.disabled]}
          >
            <Ban size={15} color="#f87171" />
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  undo: {
    position: "absolute",
    left: 16,
    right: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 16,
    backgroundColor: palette.elevated,
    borderWidth: 1,
    borderColor: palette.border,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  undoText: { flex: 1, fontFamily: family.semibold, fontSize: 14, color: palette.foreground },
  undoAction: { fontFamily: family.bold, fontSize: 14, color: palette.accent },
  pullBox: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    backgroundColor: palette.background,
  },
  // text-[28px] font-extrabold leading-tight tracking-tight.
  headerTitle: {
    color: palette.foreground,
    fontFamily: family.extrabold,
    fontSize: 28,
    lineHeight: 35,
    letterSpacing: -0.7,
  },
  headerIcon: { width: 40, height: 40, alignItems: "center", justifyContent: "center", marginLeft: "auto", marginRight: 2 },
  newBtn: {
    width: 40,
    height: 40,
    borderRadius: 14,
    backgroundColor: palette.accent,
    alignItems: "center",
    justifyContent: "center",
    elevation: 4,
  },

  searchRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingTop: 12 },
  search: {
    flex: 1,
    minWidth: 0,
    height: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingHorizontal: 14,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    color: palette.foreground,
    fontFamily: family.normal,
    fontSize: type.sm,
    paddingVertical: 0,
  },
  filterBtn: {
    width: 44,
    height: 44,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  filterBtnOn: { borderColor: "rgba(255,255,255,0.25)" },
  // h-2 w-2 at right-[7px] top-[7px], ring-2 ring-surface drawn outside.
  filterDot: {
    position: "absolute",
    right: 5,
    top: 5,
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: palette.surface,
    backgroundColor: palette.accent,
  },
  menu: {
    position: "absolute",
    right: 16,
    minWidth: 190,
    zIndex: 10,
    elevation: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingVertical: 4,
  },
  menuItem: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 10 },
  menuClear: { marginTop: 4, borderTopWidth: 1, borderTopColor: palette.border },
  menuText: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm },
  check: {
    width: 18,
    height: 18,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: palette.border,
    alignItems: "center",
    justifyContent: "center",
  },
  checkOn: { borderColor: palette.accent, backgroundColor: palette.accent },

  tabs: { flexDirection: "row", gap: 8, paddingHorizontal: 16, paddingBottom: 4, paddingTop: 12 },
  tab: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 6,
    backgroundColor: palette.surface,
  },
  tabOn: { backgroundColor: palette.accent },
  tabText: { color: palette.muted, fontFamily: family.semibold, fontSize: type.sm },
  tabTextOn: { color: palette.accentInk },
  tabCount: {
    height: 16,
    minWidth: 16,
    borderRadius: 8,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.accent,
  },
  // bg-accent-ink/15 on the lime pill.
  tabCountOn: { backgroundColor: "rgba(10,10,10,0.15)" },
  tabCountText: { color: palette.accentInk, fontFamily: family.bold, fontSize: type.tiny },

  explainer: {
    marginHorizontal: 16,
    marginTop: 8,
    marginBottom: 8,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  explainerTitle: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm },
  explainerText: { marginTop: 2, color: palette.muted, fontFamily: family.normal, fontSize: type.xs, lineHeight: 16.5 },

  pinnedHead: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 16, paddingBottom: 4, paddingTop: 8 },
  pinnedHeadText: { color: palette.faint, fontFamily: family.bold, fontSize: 11, letterSpacing: 1.1 },
  pinTilt: { transform: [{ rotate: "45deg" }] },
  divider: { marginHorizontal: 16, marginVertical: 4, height: 1, backgroundColor: "rgba(42,42,42,0.5)" },

  pendingWrap: { paddingHorizontal: 16, paddingVertical: 12 },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  rowPadded: { paddingHorizontal: 16, paddingVertical: 12 },
  pressed: { backgroundColor: "rgba(255,255,255,0.03)" },
  plate: { left: 8, right: 8, top: 4, bottom: 4, borderRadius: 16 },
  groupAvatar: {
    width: 52,
    height: 52,
    borderRadius: 15.6,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  text: { flex: 1, minWidth: 0 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  title: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm, flexShrink: 1 },
  titleUnread: { fontFamily: family.bold },
  preview: { color: palette.muted, fontFamily: family.normal, fontSize: type.sm },
  // Unread reads as bolder and brighter, which is the one difference a
  // glance has to catch.
  previewUnread: { color: palette.foreground, fontFamily: family.semibold },
  side: { alignItems: "flex-end", gap: 6 },
  sideTop: { flexDirection: "row", alignItems: "center", gap: 6 },
  when: { color: palette.faint, fontFamily: family.normal, fontSize: type.xs },
  // h-5 min-w-[20px] rounded-full bg-accent px-1 text-[10px] font-black.
  badge: {
    minWidth: 20,
    height: 20,
    paddingHorizontal: 4,
    borderRadius: 10,
    backgroundColor: palette.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { color: palette.accentInk, fontFamily: family.black, fontSize: type.tiny },

  requestActions: { marginTop: 10, flexDirection: "row", gap: 8, paddingLeft: 64 },
  approve: {
    flex: 1,
    height: 36,
    borderRadius: 12,
    backgroundColor: palette.accent,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  approveText: { color: palette.accentInk, fontFamily: family.bold, fontSize: type.sm },
  decline: {
    flex: 1,
    height: 36,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  declineText: { color: palette.muted, fontFamily: family.semibold, fontSize: type.sm },
  block: {
    width: 44,
    height: 36,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  disabled: { opacity: 0.6 },

  empty: { paddingTop: 60, paddingHorizontal: 24, alignItems: "center" },
  nobody: {
    paddingHorizontal: 16,
    paddingVertical: 48,
    textAlign: "center",
    color: palette.faint,
    fontFamily: family.normal,
    fontSize: type.sm,
  },
  // px-8 py-16 text-center text-sm text-muted.
  nothing: {
    paddingHorizontal: 32,
    paddingVertical: 64,
    textAlign: "center",
    color: palette.muted,
    fontFamily: family.normal,
    fontSize: type.sm,
    lineHeight: 20,
  },
  gap: { marginTop: 10 },
  retry: {
    marginTop: 24,
    backgroundColor: palette.accent,
    borderRadius: radius.pill,
    paddingHorizontal: 22,
    minHeight: 44,
    minWidth: 120,
    alignItems: "center",
    justifyContent: "center",
  },
  retryText: { color: palette.accentInk, fontFamily: family.bold, fontSize: type.sm },
});
