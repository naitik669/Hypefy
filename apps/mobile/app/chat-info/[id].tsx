import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import {
  Ban,
  Bell,
  BellOff,
  Check,
  Flag,
  Ghost,
  LogOut,
  MoreHorizontal,
  Palette,
  Pencil,
  Search,
  ShieldCheck,
  ShieldOff,
  Timer,
  Trash2,
  UserMinus,
  UserPlus,
  X,
} from "lucide-react-native";
import { displayNameFor } from "@hypefy/core/nicknames";
import { supabase } from "@/supabase";
import { Avatar } from "@/avatar";
import type { Shared, SharedTab } from "@hypefy/core/chat-shared";
import { NO_SHARED, SHARED_TAB_LABELS, loadShared } from "@/messages/shared";
import { SHARED_TAB_ICONS, SharedPanel } from "@/messages/SharedPanel";
import { Sheet } from "@/library/Sheet";
import { SettingsHeader } from "@/settings/Header";
import { NoticeStrip } from "@/settings/controls";
import { useNotice } from "@/settings/notice";
import { SafetyMenu } from "@/safety/SafetyMenu";
import { leaveChat } from "@/messages/load";
import { askDoor, vaultLock } from "@/vault/session";
import {
  AUTO_DELETE_OPTIONS,
  INFO_WORDS,
  addMember,
  blockPerson,
  loadChatInfo,
  loadThemeAccess,
  setChatTheme,
  loadNicknames,
  mergeNicknames,
  muteChat,
  removeMember,
  renameGroup,
  renameShared,
  searchKnown,
  setAutoDelete,
  setMemberRole,
  tidyNickname,
  toggleScreenshotAlert,
  toggleVanish,
  type ChatInfo,
  type Found,
  type RosterMember,
} from "@/messages/info";
import { family, palette } from "@/theme";
import { ThemePicker } from "@/messages/ThemePicker";

/**
 * A chat's info page: the web's /messages/[id]/info (ConversationInfo).
 * The face and name (a DM's open their profile), ⋯ for mute, block,
 * report and leave or delete; for a group's admin, rename and Add people;
 * then one section at a time: a group's Members (nicknames for everyone,
 * an admin's Make admin and Remove) and Privacy (disappearing messages;
 * vanish mode and screenshot alerts only while on, to be turned off, since
 * nothing acts on either). src/messages/info.ts does the reads and writes.
 *
 * At /chat-info/[id] rather than the web's /messages/[id]/info: the
 * thread is the file messages/[id].tsx, and expo-router can't nest a
 * route under a file.
 *
 * Forced by the platform: toasts are the notice strip, confirms are the
 * system's, and the ⋯ menu is a sheet.
 *
 * Shared is the web's section (src/messages/SharedPanel.tsx); the web's
 * separate /media page only repeats it full screen and is not ported.
 * Not ported yet: the group photo, Chat theme (the phone draws chats in the default look), and the
 * group's invite link, which hands out /join/ links that are behind the
 * invite wall.
 */

type Section = "members" | "shared" | "privacy";

function NicknameSheet({
  member,
  isSelf,
  current,
  onClose,
  onSave,
}: {
  member: RosterMember;
  isSelf: boolean;
  current: string;
  onClose: () => void;
  onSave: (next: string) => void;
}) {
  const [draft, setDraft] = useState(current);
  const clean = tidyNickname(draft);
  const unchanged = clean === current.trim();
  const shown = clean || member.name;
  return (
    <Sheet open onClose={onClose} title={isSelf ? "Your nickname" : "Nickname"}>
      <View style={styles.nick}>
        <View style={styles.nickWho}>
          <Avatar name={member.name} hue={member.hue} src={member.avatarUrl} size={44} />
          <View style={styles.flex}>
            <Text style={styles.nickName} numberOfLines={1}>
              {member.name}
              {isSelf ? <Text style={styles.you}> (you)</Text> : null}
            </Text>
            <Text style={styles.muted} numberOfLines={1}>
              {member.username ? `@${member.username}` : "Their own name"}
            </Text>
          </View>
        </View>
        <Text style={styles.label}>NICKNAME</Text>
        <View style={styles.nickField}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            maxLength={40}
            placeholder={member.name}
            placeholderTextColor={palette.muted}
            style={styles.nickInput}
          />
          {draft.length >= 28 && (
            <Text style={[styles.counter, draft.length >= 40 && { color: palette.accent }]}>{draft.length}/40</Text>
          )}
        </View>
        <View style={styles.preview}>
          <Avatar name={shown} hue={member.hue} src={member.avatarUrl} size={26} />
          <View style={styles.flex}>
            <Text style={styles.previewName} numberOfLines={1}>
              {shown}
            </Text>
            <Text style={styles.previewSub}>{clean ? "How this chat will read" : "No nickname — their own name shows"}</Text>
          </View>
        </View>
        <Text style={styles.muted}>
          Everyone in this chat sees this, and is told when it changes.{isSelf ? "" : " They can change it back."}
        </Text>
        <View style={styles.nickButtons}>
          {current.trim() ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                onSave("");
                onClose();
              }}
              style={styles.clear}
            >
              <Text style={styles.clearText}>Clear</Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            disabled={unchanged}
            onPress={() => {
              onSave(clean);
              onClose();
            }}
            style={[styles.saveNick, unchanged && styles.off]}
          >
            <Text style={styles.saveNickText}>{clean ? "Save" : "Use their own name"}</Text>
          </Pressable>
        </View>
      </View>
    </Sheet>
  );
}

function PrivacyRow({
  icon,
  label,
  sub,
  on,
  busy,
  value,
  onPress,
}: {
  icon: React.ReactNode;
  label: string;
  sub: string;
  on: boolean;
  busy?: boolean;
  value?: string;
  onPress: () => void;
}) {
  const isSwitch = value === undefined;
  return (
    <Pressable
      accessibilityRole={isSwitch ? "switch" : "button"}
      accessibilityState={isSwitch ? { checked: on } : undefined}
      disabled={busy}
      onPress={onPress}
      style={[styles.row, busy && styles.busy]}
    >
      <View style={[styles.rowIcon, on ? styles.rowIconOn : styles.rowIconOff]}>
        {busy ? <ActivityIndicator size="small" color={on ? palette.accentInk : palette.muted} /> : icon}
      </View>
      <View style={styles.flex}>
        <Text style={styles.rowLabel}>{label}</Text>
        <Text style={styles.rowSub}>{sub}</Text>
      </View>
      {isSwitch ? (
        <View style={[styles.track, on ? styles.trackOn : styles.trackOff]}>
          <View style={[styles.knob, on ? styles.knobOn : styles.knobOff]} />
        </View>
      ) : (
        <Text style={[styles.value, on && { color: palette.accent }]}>{value} ›</Text>
      )}
    </Pressable>
  );
}

export default function ChatInfoScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const conversationId = String(id);
  const insets = useSafeAreaInsets();
  const [notice, say] = useNotice();
  const [me, setMe] = useState<string | null>(null);
  const [info, setInfo] = useState<ChatInfo | null | undefined>(undefined);
  const [shared, setShared] = useState<Record<string, string>>({});
  const [personal, setPersonal] = useState<Record<string, string>>({});
  const [section, setSection] = useState<Section>("privacy");
  const [files, setFiles] = useState<Shared>(NO_SHARED);
  const [sharedTab, setSharedTab] = useState<SharedTab>("media");
  const [busy, setBusy] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [report, setReport] = useState(false);
  const [timer, setTimer] = useState(false);
  const [memberMenu, setMemberMenu] = useState<RosterMember | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const [editingName, setEditingName] = useState(false);
  const [name, setName] = useState("");
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Found[]>([]);
  const [searching, setSearching] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const [access, setAccess] = useState<{ isPremium: boolean; owned: string[] }>({ isPremium: false, owned: [] });

  const opened = useRef(false);

  const load = useCallback(async () => {
    const user = (await supabase.auth.getUser()).data.user;
    if (!user) return { user: null, found: null, names: { shared: {}, personal: {} }, files: NO_SHARED, access: { isPremium: false, owned: [] } };
    const [found, names, files, access] = await Promise.all([
      loadChatInfo(supabase as never, conversationId, user.id),
      loadNicknames(supabase as never, conversationId),
      loadShared(supabase as never, conversationId),
      loadThemeAccess(supabase as never, user.id),
    ]);
    return { user: user.id, found, names, files, access };
  }, [conversationId]);

  const apply = useCallback((got: Awaited<ReturnType<typeof load>>) => {
    setMe(got.user);
    setInfo(got.found);
    setShared(got.names.shared);
    setPersonal(got.names.personal);
    setFiles(got.files);
    setAccess(got.access);
    if (got.found) {
      setName(got.found.title);
      // A group opens on its people, as on the web; a DM has no Members.
      if (!opened.current) {
        opened.current = true;
        setSection(got.found.isGroup ? "members" : "privacy");
      }
    }
  }, []);

  const reload = useCallback(async () => apply(await load()), [apply, load]);

  useEffect(() => {
    let dropped = false;
    void (async () => {
      const got = await load();
      if (!dropped) apply(got);
    })();
    return () => {
      dropped = true;
    };
  }, [load, apply]);

  /*
   * A locked chat's page is behind the chat's own door: with the PIN not
   * entered, or run out while this is open, it goes back to the chat, which
   * asks for it.
   */
  useEffect(() => {
    let live = true;
    let locked = false;
    const leave = () =>
      router.canGoBack() ? router.back() : router.replace({ pathname: "/messages/[id]", params: { id: conversationId } });
    void askDoor(conversationId).then(
      (door) => {
        if (!live) return;
        locked = door.level !== "normal";
        if (door.shut) leave();
      },
      () => live && leave(),
    );
    const stop = vaultLock.subscribe(() => {
      if (locked) leave();
    });
    return () => {
      live = false;
      stop();
    };
  }, [conversationId]);

  // Add-people search, 300ms after typing stops, as the web's.
  const memberIds = useMemo(() => new Set((info?.members ?? []).map((m) => m.id)), [info]);
  useEffect(() => {
    if (!adding || !me) return;
    let active = true;
    const t = setTimeout(async () => {
      if (!q.trim()) {
        if (active) setResults([]);
        return;
      }
      setSearching(true);
      const found = await searchKnown(supabase as never, me, q, memberIds);
      if (!active) return;
      setResults(found);
      setSearching(false);
    }, 300);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [q, adding, me, memberIds]);

  const nicknames = useMemo(() => mergeNicknames(shared, personal), [shared, personal]);

  if (info === undefined) {
    return (
      <View style={styles.screen}>
        <SettingsHeader title="Chat info" />
        <View style={[styles.flex, styles.centre]}>
          <ActivityIndicator color={palette.accent} />
        </View>
      </View>
    );
  }
  if (info === null || !me) {
    return (
      <View style={styles.screen}>
        <SettingsHeader title="Chat info" />
        <View style={[styles.flex, styles.centre]}>
          <Text style={styles.muted}>This chat isn&apos;t here.</Text>
        </View>
      </View>
    );
  }

  const chat = info;
  const isAdmin = chat.myRole === "admin";
  const privacyOn = [!!chat.autoDelete, chat.vanishMode, chat.screenshotAlert].filter(Boolean).length;

  /** Every write says something, and an optimistic change is put back on failure. */
  async function write(key: string, step: () => Promise<boolean>, okWords: string, failWords: string): Promise<boolean> {
    setBusy(key);
    const done = await step();
    setBusy(null);
    say(done ? okWords : failWords, done ? "success" : "error");
    return done;
  }

  async function toggleMute() {
    const next = !chat.muted;
    setInfo({ ...chat, muted: next });
    if (!(await muteChat(supabase as never, conversationId, me!, next))) {
      setInfo((i) => (i ? { ...i, muted: !next } : i));
      say(INFO_WORDS.muteFailed, "error");
      return;
    }
    say(next ? "Muted" : "Unmuted", "success");
  }

  async function saveName() {
    const next = name.trim();
    if (!next || next === chat.title) {
      setEditingName(false);
      return;
    }
    if (await write("name", () => renameGroup(supabase as never, conversationId, next), INFO_WORDS.renamed, INFO_WORDS.renameFailed)) {
      setEditingName(false);
      setInfo({ ...chat, title: next });
    }
  }

  function chooseAutoDelete(value: string | null) {
    setTimer(false);
    if (value === chat.autoDelete) return;
    const go = async () => {
      const prev = chat.autoDelete;
      setInfo({ ...chat, autoDelete: value });
      const done = await write(
        "autodelete",
        () => setAutoDelete(supabase as never, conversationId, value),
        value ? `Messages delete after ${value}` : "Auto-delete off",
        INFO_WORDS.autoDeleteFailed,
      );
      if (!done) setInfo((i) => (i ? { ...i, autoDelete: prev } : i));
    };
    // Turning it on removes history that already exists, so it asks; off doesn't.
    if (!value) void go();
    else
      Alert.alert(`Delete messages after ${value}?`, INFO_WORDS.autoDeleteBody, [
        { text: "Cancel", style: "cancel" },
        { text: "Turn on", onPress: () => void go() },
      ]);
  }

  async function flip(key: "vanish" | "shot") {
    const field = key === "vanish" ? "vanishMode" : "screenshotAlert";
    const next = !chat[field];
    setInfo({ ...chat, [field]: next });
    const label = key === "vanish" ? "Vanish mode" : "Screenshot alerts";
    const done = await write(
      key,
      () => (key === "vanish" ? toggleVanish : toggleScreenshotAlert)(supabase as never, conversationId),
      `${label} ${next ? "on" : "off"}`,
      key === "vanish" ? INFO_WORDS.vanishFailed : INFO_WORDS.shotFailed,
    );
    if (!done) setInfo((i) => (i ? { ...i, [field]: !next } : i));
  }

  function leave() {
    setMenu(false);
    Alert.alert(
      chat.isGroup ? "Leave group" : "Delete chat",
      chat.isGroup ? "You'll stop getting its messages." : "It leaves your inbox. They aren't told.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: chat.isGroup ? "Leave" : "Delete",
          style: "destructive",
          onPress: async () => {
            if (await leaveChat(supabase as never, conversationId)) router.replace("/messages");
            else say(chat.isGroup ? "Couldn't leave the group" : "Couldn't delete the chat", "error");
          },
        },
      ],
    );
  }

  function block() {
    setMenu(false);
    const peer = chat.peer;
    if (!peer) return;
    Alert.alert(peer.username ? `Block @${peer.username}` : "Block", INFO_WORDS.blockBody, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Block",
        style: "destructive",
        onPress: async () => {
          if (await write("block", () => blockPerson(supabase as never, peer.id), "Blocked", INFO_WORDS.blockFailed)) router.replace("/messages");
        },
      },
    ]);
  }

  function askRemove(m: RosterMember) {
    setMemberMenu(null);
    Alert.alert(`Remove ${m.name}`, INFO_WORDS.removeBody, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: async () => {
          if (await write(m.id, () => removeMember(supabase as never, conversationId, m.id), `Removed ${m.name}`, INFO_WORDS.removeFailed)) await reload();
        },
      },
    ]);
  }

  async function changeRole(m: RosterMember) {
    setMemberMenu(null);
    const toAdmin = m.role !== "admin";
    if (
      await write(
        m.id,
        () => setMemberRole(supabase as never, conversationId, m.id, toAdmin ? "admin" : "member"),
        toAdmin ? `${m.name} is now an admin` : `${m.name} is now a member`,
        INFO_WORDS.roleFailed,
      )
    )
      await reload();
  }

  async function add(r: Found) {
    if (await write(r.id, () => addMember(supabase as never, conversationId, r.id), `Added ${r.name}`, INFO_WORDS.addFailed)) {
      setResults((x) => x.filter((y) => y.id !== r.id));
      await reload();
    }
  }

  function rename(subjectId: string, next: string) {
    const clean = tidyNickname(next);
    const previous = shared[subjectId];
    setShared((prev) => {
      const out = { ...prev };
      if (clean) out[subjectId] = clean;
      else delete out[subjectId];
      return out;
    });
    void renameShared(supabase as never, conversationId, subjectId, clean).then((stuck) => {
      if (stuck) return;
      setShared((prev) => {
        const back = { ...prev };
        if (previous === undefined) delete back[subjectId];
        else back[subjectId] = previous;
        return back;
      });
      say(INFO_WORDS.nicknameFailed, "error");
    });
  }

  const openProfile = () => {
    if (!chat.isGroup && chat.peer?.username) router.push({ pathname: "/u/[username]", params: { username: chat.peer.username } });
  };
  const namingMember = chat.members.find((m) => m.id === naming) ?? null;
  const sections: { id: Section; label: string; count: string }[] = [
    ...(chat.isGroup ? [{ id: "members" as const, label: "Members", count: String(chat.members.length) }] : []),
    { id: "shared", label: "Shared", count: String(files.media.length + files.posts.length + files.more.length) },
    { id: "privacy", label: "Privacy", count: privacyOn ? `${privacyOn} on` : "Off" },
  ];
  const people = Object.fromEntries(chat.members.map((m) => [m.id, { name: m.name, hue: m.hue, avatarUrl: m.avatarUrl }]));

  return (
    <View style={styles.screen}>
      <SettingsHeader title={chat.isGroup ? "Group info" : "Chat info"} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 48 + insets.bottom }}>
        <View style={styles.identity}>
          <Pressable accessibilityRole="link" disabled={chat.isGroup || !chat.peer?.username} onPress={openProfile}>
            <Avatar name={chat.title} hue={chat.peer?.hue ?? 280} src={chat.avatarUrl} size={88} />
          </Pressable>
          {editingName ? (
            <View style={styles.nameForm}>
              <TextInput
                autoFocus
                value={name}
                onChangeText={(t) => setName(t.slice(0, 50))}
                placeholder="Group name"
                placeholderTextColor={palette.faint}
                accessibilityLabel="Group name"
                style={styles.nameInput}
                onSubmitEditing={() => void saveName()}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Save group name"
                disabled={busy === "name" || !name.trim()}
                onPress={() => void saveName()}
                style={[styles.nameSave, (busy === "name" || !name.trim()) && styles.busy]}
              >
                {busy === "name" ? <ActivityIndicator size="small" color={palette.accentInk} /> : <Check size={18} strokeWidth={2.6} color={palette.accentInk} />}
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cancel"
                onPress={() => {
                  setName(chat.title);
                  setEditingName(false);
                }}
                style={styles.nameCancel}
              >
                <X size={18} color={palette.muted} />
              </Pressable>
            </View>
          ) : (
            <View style={styles.nameRow}>
              <Pressable accessibilityRole="link" disabled={chat.isGroup || !chat.peer?.username} onPress={openProfile} style={styles.nameShrink}>
                <Text style={styles.title} numberOfLines={1}>
                  {chat.title}
                </Text>
              </Pressable>
              {chat.isGroup && isAdmin && (
                <Pressable accessibilityRole="button" accessibilityLabel="Rename group" onPress={() => setEditingName(true)} style={styles.small}>
                  <Pencil size={16} color={palette.muted} />
                </Pressable>
              )}
              <Pressable accessibilityRole="button" accessibilityLabel="More options" onPress={() => setMenu(true)} style={styles.small}>
                <MoreHorizontal size={20} color={palette.muted} />
              </Pressable>
            </View>
          )}
          {!chat.isGroup && chat.peer?.username ? <Text style={styles.sub}>@{chat.peer.username}</Text> : null}
          {chat.isGroup ? (
            <Text style={styles.sub}>
              {chat.members.length} {chat.members.length === 1 ? "member" : "members"}
            </Text>
          ) : null}
        </View>

        {/* The web's quick actions: Chat theme for everyone, Add people for a group's admins. */}
        <View style={styles.actions}>
          <Pressable accessibilityRole="button" onPress={() => setThemeOpen(true)} style={styles.wide}>
            <Palette size={20} color={palette.foreground} />
            <Text style={styles.wideText}>Chat theme</Text>
          </Pressable>
          {chat.isGroup && isAdmin && (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setSection("members");
                setAdding(true);
              }}
              style={styles.wide}
            >
              <UserPlus size={20} color={palette.foreground} />
              <Text style={styles.wideText}>Add people</Text>
            </Pressable>
          )}
        </View>

        <View style={styles.tabs} accessibilityRole="tablist">
          {sections.map((s) => {
            const on = s.id === section;
            return (
              <Pressable
                key={s.id}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                onPress={() => setSection(s.id)}
                style={[styles.tab, on && styles.tabOn]}
              >
                <Text style={[styles.tabLabel, on && styles.tabLabelOn]} numberOfLines={1}>
                  {s.label}
                </Text>
                <Text style={[styles.tabCount, on && styles.tabCountOn]}>{s.count}</Text>
              </Pressable>
            );
          })}
        </View>

        {chat.isGroup && section === "members" && (
          <View style={[styles.card, styles.pad]}>
            {isAdmin && (
              <View>
                <Pressable accessibilityRole="button" accessibilityState={{ expanded: adding }} onPress={() => setAdding((v) => !v)} style={styles.row}>
                  <View style={[styles.rowIcon, styles.addIcon]}>
                    <UserPlus size={18} color={palette.accent} />
                  </View>
                  <Text style={[styles.flex, styles.addText]}>Add people</Text>
                  {adding && <X size={16} color={palette.faint} />}
                </Pressable>
                {adding && (
                  <View style={styles.search}>
                    <View style={styles.searchBox}>
                      <Search size={15} color={palette.faint} />
                      <TextInput
                        value={q}
                        onChangeText={setQ}
                        placeholder="Search people you know…"
                        placeholderTextColor={palette.faint}
                        style={styles.searchInput}
                      />
                      {searching && <ActivityIndicator size="small" color={palette.faint} />}
                    </View>
                    {results.map((r) => (
                      <Pressable key={r.id} accessibilityRole="button" disabled={busy === r.id} onPress={() => void add(r)} style={styles.found}>
                        <Avatar name={r.name} hue={r.hue} src={r.avatarUrl} size={36} />
                        <View style={styles.flex}>
                          <Text style={styles.rowLabel} numberOfLines={1}>
                            {r.name}
                          </Text>
                          {r.username ? <Text style={styles.rowSub}>@{r.username}</Text> : null}
                        </View>
                        {busy === r.id ? <ActivityIndicator size="small" color={palette.muted} /> : <UserPlus size={16} color={palette.accent} />}
                      </Pressable>
                    ))}
                    {!searching && q.trim() && results.length === 0 ? <Text style={styles.none}>No one found.</Text> : null}
                  </View>
                )}
              </View>
            )}
            {chat.members.map((m) => {
              const shown = displayNameFor(m.id, m.name, nicknames);
              return (
                <View key={m.id} style={styles.member}>
                  <Pressable
                    accessibilityRole="link"
                    disabled={!m.username}
                    onPress={() => m.username && router.push({ pathname: "/u/[username]", params: { username: m.username } })}
                    style={styles.memberWho}
                  >
                    <Avatar name={shown} hue={m.hue} src={m.avatarUrl} size={40} />
                    <View style={styles.flex}>
                      <Text style={styles.rowLabel} numberOfLines={1}>
                        {shown}
                        {m.id === me ? <Text style={styles.you}> (you)</Text> : null}
                      </Text>
                      {m.username ? <Text style={styles.rowSub}>@{m.username}</Text> : null}
                    </View>
                  </Pressable>
                  {m.role === "admin" && (
                    <View style={styles.admin}>
                      <Text style={styles.adminText}>Admin</Text>
                    </View>
                  )}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={m.id === me ? "Rename yourself in this chat" : `Rename ${m.name} in this chat`}
                    onPress={() => setNaming(m.id)}
                    style={styles.small}
                  >
                    <Pencil size={15} color={palette.muted} />
                  </Pressable>
                  {isAdmin && m.id !== me && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Options for ${m.name}`}
                      disabled={busy === m.id}
                      onPress={() => setMemberMenu(m)}
                      style={styles.small}
                    >
                      {busy === m.id ? <ActivityIndicator size="small" color={palette.muted} /> : <MoreHorizontal size={18} color={palette.muted} />}
                    </Pressable>
                  )}
                </View>
              );
            })}
          </View>
        )}

        {section === "shared" && (
          <View>
            <View style={styles.sharedTabs} accessibilityRole="tablist" accessibilityLabel="Shared in this chat">
              {SHARED_TAB_ICONS.map(({ id: kind, Icon }) => {
                const on = sharedTab === kind;
                return (
                  <Pressable
                    key={kind}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={`${SHARED_TAB_LABELS[kind]}, ${files[kind].length}`}
                    onPress={() => setSharedTab(kind)}
                    style={[styles.sharedTab, on && styles.sharedTabOn]}
                  >
                    <Icon size={18} strokeWidth={2.2} color={on ? palette.accentInk : palette.foreground} />
                    <Text style={[styles.sharedCount, on && styles.sharedCountOn]}>{files[kind].length}</Text>
                  </Pressable>
                );
              })}
            </View>
            <View style={styles.sharedBody}>
              <SharedPanel shared={files} me={me} people={people} isGroup={chat.isGroup} tab={sharedTab} />
            </View>
          </View>
        )}

        {section === "privacy" && (
          <View style={styles.pad}>
            <View style={styles.card}>
              <PrivacyRow
                icon={<Timer size={18} color={chat.autoDelete ? palette.accentInk : palette.muted} />}
                label="Disappearing messages"
                sub={chat.autoDelete ? "Deleted for everyone after a while" : "Messages stay until deleted"}
                on={!!chat.autoDelete}
                busy={busy === "autodelete"}
                value={AUTO_DELETE_OPTIONS.find((o) => o.value === chat.autoDelete)?.label ?? "Off"}
                onPress={() => setTimer(true)}
              />
              {chat.vanishMode && (
                <PrivacyRow
                  icon={<Ghost size={18} color={chat.vanishMode ? palette.accentInk : palette.muted} />}
                  label="Vanish mode"
                  sub="Not working yet. Tap to turn off"
                  on={chat.vanishMode}
                  busy={busy === "vanish"}
                  onPress={() => void flip("vanish")}
                />
              )}
              {chat.screenshotAlert && (
                <PrivacyRow
                  icon={<ShieldCheck size={18} color={chat.screenshotAlert ? palette.accentInk : palette.muted} />}
                  label="Screenshot alerts"
                  sub="Not working yet. Tap to turn off"
                  on={chat.screenshotAlert}
                  busy={busy === "shot"}
                  onPress={() => void flip("shot")}
                />
              )}
            </View>
            <Text style={styles.note}>{INFO_WORDS.privacyNote}</Text>
          </View>
        )}
      </ScrollView>

      <Sheet open={menu} onClose={() => setMenu(false)} title={chat.title}>
        <View style={styles.menu}>
          <MenuRow
            icon={chat.muted ? BellOff : Bell}
            label={chat.muted ? "Unmute notifications" : "Mute notifications"}
            onPress={() => {
              setMenu(false);
              void toggleMute();
            }}
          />
          {!chat.isGroup && <MenuRow icon={Ban} danger label={chat.peer?.username ? `Block @${chat.peer.username}` : "Block"} onPress={block} />}
          <MenuRow
            icon={Flag}
            danger
            label={chat.isGroup ? "Report group" : "Report"}
            onPress={() => {
              setMenu(false);
              setReport(true);
            }}
          />
          <MenuRow icon={chat.isGroup ? LogOut : Trash2} danger label={chat.isGroup ? "Leave group" : "Delete chat"} onPress={leave} />
        </View>
      </Sheet>

      <Sheet open={memberMenu !== null} onClose={() => setMemberMenu(null)} title={memberMenu?.name ?? ""}>
        {memberMenu && (
          <View style={styles.menu}>
            <MenuRow
              icon={memberMenu.role === "admin" ? ShieldOff : ShieldCheck}
              label={memberMenu.role === "admin" ? "Make a member" : "Make admin"}
              onPress={() => void changeRole(memberMenu)}
            />
            <MenuRow icon={UserMinus} danger label="Remove from group" onPress={() => askRemove(memberMenu)} />
          </View>
        )}
      </Sheet>

      <Sheet open={timer} onClose={() => setTimer(false)} title="Disappearing messages">
        <Text style={styles.timerNote}>{INFO_WORDS.timerNote}</Text>
        <View style={styles.menu} accessibilityRole="radiogroup">
          {AUTO_DELETE_OPTIONS.map((o) => {
            const on = chat.autoDelete === o.value;
            return (
              <Pressable key={o.label} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => chooseAutoDelete(o.value)} style={styles.option}>
                <Text style={styles.optionText}>{o.label}</Text>
                {on && <Check size={18} color={palette.accent} />}
              </Pressable>
            );
          })}
        </View>
      </Sheet>

      {namingMember && (
        <NicknameSheet
          key={namingMember.id}
          member={namingMember}
          isSelf={namingMember.id === me}
          current={shared[namingMember.id] ?? ""}
          onClose={() => setNaming(null)}
          onSave={(next) => rename(namingMember.id, next)}
        />
      )}

      <SafetyMenu
        open={report}
        onClose={() => setReport(false)}
        startAt="report"
        viewerId={me}
        target={{
          type: chat.isGroup ? "conversation" : "profile",
          id: chat.isGroup ? conversationId : (chat.peer?.id ?? conversationId),
          authorId: chat.peer?.id ?? "",
          username: chat.peer?.username ?? null,
        }}
      />

      {chat && (
        <ThemePicker
          open={themeOpen}
          onClose={() => setThemeOpen(false)}
          current={chat.theme}
          isPremium={access.isPremium}
          owned={access.owned}
          onPick={async (themeId) => {
            const set = await setChatTheme(supabase as never, conversationId, themeId);
            if (!set.ok) {
              say(set.problem, "error");
              return false;
            }
            setInfo((was) => (was ? { ...was, theme: themeId } : was));
            return true;
          }}
        />
      )}
      <NoticeStrip text={notice} bottom={insets.bottom + 24} />
    </View>
  );
}

function MenuRow({
  icon: Icon,
  label,
  danger = false,
  onPress,
}: {
  icon: React.ComponentType<{ size?: number; color?: string }>;
  label: string;
  danger?: boolean;
  onPress: () => void;
}) {
  const color = danger ? palette.danger : palette.foreground;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.menuRow, pressed && styles.menuPressed]}>
      <Icon size={18} color={color} />
      <Text style={[styles.menuText, { color }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.background },
  flex: { flex: 1, minWidth: 0 },
  centre: { alignItems: "center", justifyContent: "center" },
  off: { opacity: 0.4 },
  busy: { opacity: 0.6 },
  muted: { color: palette.muted, fontSize: 12, fontFamily: family.normal },
  you: { color: palette.faint, fontSize: 12, fontFamily: family.normal },
  // px-6 pt-6 pb-1, items centred, gap-2
  identity: { alignItems: "center", gap: 8, paddingHorizontal: 24, paddingTop: 24, paddingBottom: 4 },
  nameRow: { marginTop: 4, maxWidth: "100%", flexDirection: "row", alignItems: "center", gap: 4 },
  nameShrink: { flexShrink: 1 },
  title: { color: palette.foreground, fontSize: 18, fontFamily: family.extrabold },
  sub: { color: palette.muted, fontSize: 14, fontFamily: family.normal },
  small: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  nameForm: { marginTop: 4, width: "100%", maxWidth: 320, flexDirection: "row", alignItems: "center", gap: 8 },
  nameInput: {
    flex: 1,
    height: 40,
    borderRadius: 12,
    backgroundColor: palette.surface,
    paddingHorizontal: 12,
    textAlign: "center",
    color: palette.foreground,
    fontSize: 16,
    fontFamily: family.bold,
  },
  nameSave: { width: 40, height: 40, borderRadius: 12, backgroundColor: palette.accent, alignItems: "center", justifyContent: "center" },
  nameCancel: { width: 40, height: 40, borderRadius: 12, backgroundColor: palette.surface, alignItems: "center", justifyContent: "center" },
  actions: { marginTop: 16, paddingHorizontal: 16, gap: 8 },
  wide: { height: 48, borderRadius: 16, backgroundColor: palette.surface, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16 },
  wideText: { color: palette.foreground, fontSize: 15, fontFamily: family.semibold },
  tabs: { marginTop: 20, marginHorizontal: 16, marginBottom: 12, flexDirection: "row", gap: 4, borderRadius: 16, backgroundColor: palette.surface, padding: 4 },
  tab: { flex: 1, height: 48, borderRadius: 12, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  tabOn: { backgroundColor: palette.accent },
  tabLabel: { color: palette.muted, fontSize: 13, fontFamily: family.bold },
  tabLabelOn: { color: palette.accentInk },
  tabCount: { color: palette.faint, fontSize: 11, fontFamily: family.semibold },
  tabCountOn: { color: palette.accentInk, opacity: 0.7 },
  pad: { marginHorizontal: 16 },
  sharedTabs: { marginHorizontal: 16, flexDirection: "row", gap: 6, borderRadius: 16, backgroundColor: palette.surface, padding: 6 },
  sharedTab: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 12, paddingVertical: 10, backgroundColor: "rgba(0,0,0,0.25)" },
  sharedTabOn: { backgroundColor: palette.accent },
  sharedCount: { color: palette.muted, fontSize: 12, fontFamily: family.bold },
  sharedCountOn: { color: palette.accentInk },
  sharedBody: { paddingTop: 4 },
  card: { borderRadius: 16, backgroundColor: palette.surface, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  rowIcon: { width: 36, height: 36, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  rowIconOn: { backgroundColor: palette.accent },
  rowIconOff: { backgroundColor: "rgba(10,10,10,0.7)" },
  rowLabel: { color: palette.foreground, fontSize: 14, fontFamily: family.semibold },
  rowSub: { color: palette.muted, fontSize: 12, fontFamily: family.normal },
  value: { color: palette.muted, fontSize: 12, fontFamily: family.semibold },
  track: { width: 40, height: 24, borderRadius: 12, justifyContent: "center" },
  trackOn: { backgroundColor: palette.accent },
  trackOff: { backgroundColor: palette.border },
  knob: { position: "absolute", top: 2, width: 20, height: 20, borderRadius: 10 },
  knobOn: { left: 18, backgroundColor: palette.accentInk },
  knobOff: { left: 2, backgroundColor: palette.foreground },
  note: { paddingHorizontal: 4, paddingTop: 8, color: palette.faint, fontSize: 12, fontFamily: family.normal },
  addIcon: { backgroundColor: "rgba(163,230,53,0.15)" },
  addText: { color: palette.accent, fontSize: 14, fontFamily: family.semibold },
  search: { paddingHorizontal: 14, paddingBottom: 12 },
  searchBox: { height: 40, borderRadius: 12, backgroundColor: "rgba(10,10,10,0.7)", flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12 },
  searchInput: { flex: 1, color: palette.foreground, fontSize: 14, fontFamily: family.normal },
  found: { marginTop: 8, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 4, paddingVertical: 8 },
  none: { marginTop: 12, textAlign: "center", color: palette.faint, fontSize: 12, fontFamily: family.normal },
  member: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: 1, borderTopColor: "rgba(42,42,42,0.5)" },
  memberWho: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 12 },
  admin: { borderRadius: 999, backgroundColor: "rgba(163,230,53,0.15)", paddingHorizontal: 8, paddingVertical: 2 },
  adminText: { color: palette.accent, fontSize: 10, fontFamily: family.bold },
  menu: { marginHorizontal: -20, paddingBottom: 12 },
  menuRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, paddingVertical: 14 },
  menuPressed: { backgroundColor: "rgba(255,255,255,0.10)" },
  menuText: { fontSize: 15, fontFamily: family.semibold },
  timerNote: { paddingBottom: 8, color: palette.muted, fontSize: 12, fontFamily: family.normal },
  option: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingVertical: 12 },
  optionText: { color: palette.foreground, fontSize: 14, fontFamily: family.semibold },
  nick: { gap: 16, paddingBottom: 16 },
  nickWho: { flexDirection: "row", alignItems: "center", gap: 12 },
  nickName: { color: palette.foreground, fontSize: 15, fontFamily: family.bold },
  label: { marginBottom: -10, color: palette.muted, fontSize: 11, fontFamily: family.bold, letterSpacing: 1.2 },
  nickField: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 12, backgroundColor: palette.surface, paddingRight: 12 },
  nickInput: { flex: 1, height: 48, paddingHorizontal: 16, color: palette.foreground, fontSize: 14, fontFamily: family.normal },
  counter: { color: palette.muted, fontSize: 11, fontFamily: family.bold },
  preview: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.06)",
    backgroundColor: "rgba(26,26,26,0.6)",
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  previewName: { color: palette.foreground, fontSize: 13, fontFamily: family.semibold },
  previewSub: { color: palette.muted, fontSize: 11, fontFamily: family.normal },
  nickButtons: { flexDirection: "row", alignItems: "center", gap: 8 },
  clear: { height: 48, borderRadius: 12, backgroundColor: palette.elevated, paddingHorizontal: 16, alignItems: "center", justifyContent: "center" },
  clearText: { color: palette.muted, fontSize: 14, fontFamily: family.bold },
  saveNick: { flex: 1, height: 48, borderRadius: 12, backgroundColor: palette.accent, alignItems: "center", justifyContent: "center" },
  saveNickText: { color: palette.accentInk, fontSize: 14, fontFamily: family.bold },
});
