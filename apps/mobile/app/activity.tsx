import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import { Eye, MessageCircle, Play, Repeat2, Trash2, X, type LucideIcon } from "lucide-react-native";
import { isActivityTab, type ActivityItem, type ActivityTab } from "@hypefy/core/your-activity";
import { timeAgoShort } from "@hypefy/core/time";
import { supabase } from "@/supabase";
import { OFFLINE, signedIn } from "@/auth/who";
import { HypeIcon } from "@/glyphs";
import { SettingsHeader } from "@/settings/Header";
import { EmptyNote, NoticeStrip } from "@/settings/controls";
import { useNotice } from "@/settings/notice";
import {
  EMPTY,
  TABS,
  UNDO,
  clearWatched,
  commentDestination,
  deleteComment,
  destinationOf,
  loadTab,
  undoItem,
  type ActivityDb,
  type TabData,
} from "@/profile/activity";
import { base, palette, family } from "@/theme";

/**
 * Your interactions — the website's /activity: what you hyped, said,
 * watched and rehyped, with the way to undo each one where it is listed.
 * One tab loads at a time, named in the address (?tab=), as on the web.
 *
 * Forced by the platform, and so different here:
 *  - **A tile opens the phone's own screens**: a post opens /post/<id>, a
 *    Shot opens the Shots tab at that Shot (src/profile/activity.ts).
 *  - **A Shot with no poster is a plain tile with its play mark**; the web
 *    draws the video's first frame, which expo-image cannot.
 *  - **Clear all asks in the system's own dialog** (Alert) with the web's
 *    ConfirmDialog words; answers are a strip at the foot (no app-wide toast).
 *  - **The tab row scrolls with the list**; the web's rides the hide-on-scroll
 *    header, which the phone's header does not do.
 */
const db = supabase as unknown as ActivityDb;

/** The tab icons: the app's own hype mark, then lucide's, as on the web. */
function TabIcon({ tab, color }: { tab: ActivityTab; color: string }) {
  if (tab === "hypes") return <HypeIcon size={16} color={color} strokeWidth={2.2} />;
  const Icon: LucideIcon = tab === "comments" ? MessageCircle : tab === "watched" ? Eye : Repeat2;
  return <Icon size={16} color={color} strokeWidth={2.2} />;
}

const keyOf = (i: { kind: string; id: string }) => `${i.kind}-${i.id}`;

export default function YourInteractions() {
  const { bottom } = useSafeAreaInsets();
  const params = useLocalSearchParams<{ tab?: string }>();
  const tab: ActivityTab = isActivityTab(params.tab) ? params.tab : "hypes";
  const [viewerId, setViewerId] = useState<string | null>(null);
  // Keyed by the tab it was read for, so a tab change shows the spinner
  // without clearing state inside the effect.
  const [loaded, setLoaded] = useState<{ tab: ActivityTab; data: TabData } | null>(null);
  const data = loaded && loaded.tab === tab ? loaded.data : null;
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  /** Why the tab did not load, and a count that reads it again. */
  const [failed, setFailed] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const [notice, say] = useNotice();

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const user = signedIn(await supabase.auth.getUser());
        if (!user) {
          if (!cancelled) router.replace("/");
          return;
        }
        const got = await loadTab(db, user.id, tab);
        if (cancelled) return;
        setFailed(null);
        setViewerId(user.id);
        setLoaded({ tab, data: got });
      } catch (e) {
        if (!cancelled) setFailed(e instanceof Error ? e.message : OFFLINE);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tab, tries]);

  // Per tab: the same post can be both hyped and watched.
  const drop = (id: string) => setGone((prev) => new Set(prev).add(`${tab}:${id}`));

  const undo = async (item: ActivityItem) => {
    if (!viewerId || tab === "comments") return;
    setBusy(keyOf(item));
    const ok = await undoItem(db, viewerId, tab, item);
    setBusy(null);
    if (!ok) {
      say("Couldn't do that. Try again.", "error");
      return;
    }
    drop(keyOf(item));
  };

  const removeComment = async (id: string) => {
    setBusy(id);
    const ok = await deleteComment(db, id);
    setBusy(null);
    if (!ok) {
      say("Couldn't delete that comment.", "error");
      return;
    }
    drop(id);
    say("Comment deleted", "success");
  };

  const askClear = () =>
    Alert.alert(
      "Clear your watch history?",
      "Everything you have watched is forgotten, for you and for the people who posted it. The feed uses the same record to avoid repeating itself, so some of it will come round again.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Clear",
          onPress: () => {
            void (async () => {
              setBusy("clear");
              const got = await clearWatched(db);
              setBusy(null);
              say(got.notice, got.ok ? "success" : "error");
              if (got.ok) setLoaded((l) => (l ? { ...l, data: { ...l.data, items: [] } } : l));
            })();
          },
        },
      ],
    );

  const items = (data?.items ?? []).filter((i) => !gone.has(`${tab}:${keyOf(i)}`));
  const comments = (data?.comments ?? []).filter((c) => !gone.has(`${tab}:${c.id}`));
  const nothing = tab === "comments" ? comments.length === 0 : items.length === 0;

  const tabs = (
    <View style={styles.bar}>
      <View style={styles.track}>
        {TABS.map(({ id, label }) => {
          const on = id === tab;
          return (
            <Pressable
              key={id}
              accessibilityRole="link"
              accessibilityLabel={label}
              accessibilityState={{ selected: on }}
              onPress={() => router.setParams({ tab: id })}
              style={[styles.tab, on && styles.tabOn]}
            >
              <TabIcon tab={id} color={on ? palette.accentInk : palette.muted} />
              <Text numberOfLines={1} style={[styles.tabText, { color: on ? palette.accentInk : palette.muted }]}>
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );

  const empty = (
    <View style={styles.emptyGap}>
      <EmptyNote
        icon={tab === "comments" ? MessageCircle : tab === "watched" ? Eye : tab === "rehypes" ? Repeat2 : (HypeIcon as unknown as LucideIcon)}
        title={EMPTY[tab].title}
        text={EMPTY[tab].text}
      />
    </View>
  );

  const head = (
    <>
      {tabs}
      {tab === "watched" && data && !nothing ? (
        <View style={styles.clearRow}>
          <Text style={styles.clearNote}>Clearing also lets these show in your feed again.</Text>
          <Pressable
            accessibilityRole="button"
            disabled={busy === "clear"}
            onPress={askClear}
            style={[styles.clear, busy === "clear" && styles.dim]}
          >
            <Text style={styles.clearText}>Clear all</Text>
          </Pressable>
        </View>
      ) : null}
    </>
  );

  return (
    <View style={base.screen}>
      <SettingsHeader title="Your interactions" />
      {!data ? (
        <>
          {tabs}
          <View style={base.centre}>
            {failed ? (
              <>
                <Text style={[base.body, styles.failed]}>{failed}</Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setFailed(null);
                    setTries((n) => n + 1);
                  }}
                  style={styles.clear}
                >
                  <Text style={styles.clearText}>Try again</Text>
                </Pressable>
              </>
            ) : (
              <ActivityIndicator color={palette.muted} />
            )}
          </View>
        </>
      ) : tab === "comments" ? (
        <FlatList
          key="comments"
          data={comments}
          keyExtractor={(c) => c.id}
          ListHeaderComponent={head}
          ListEmptyComponent={empty}
          ItemSeparatorComponent={() => <View style={styles.divider} />}
          contentContainerStyle={{ paddingBottom: bottom + 40 }}
          renderItem={({ item: c }) => {
            const to = commentDestination(c.href);
            return (
              <View style={styles.commentRow}>
                <Pressable accessibilityRole="link" disabled={!to} onPress={() => to && router.push(to)} style={styles.commentMain}>
                  <View style={styles.bubble}>
                    <MessageCircle size={15} color={palette.muted} />
                  </View>
                  <View style={styles.flex}>
                    <Text style={styles.commentBody} numberOfLines={2}>
                      {c.body}
                    </Text>
                    <Text style={styles.commentMeta}>
                      On a {c.on} · {timeAgoShort(c.at)}
                    </Text>
                  </View>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Delete this comment"
                  disabled={busy === c.id}
                  onPress={() => void removeComment(c.id)}
                  style={[styles.trash, busy === c.id && styles.dim]}
                >
                  <Trash2 size={15} color={palette.faint} />
                </Pressable>
              </View>
            );
          }}
        />
      ) : (
        <FlatList
          key="grid"
          data={items}
          numColumns={3}
          keyExtractor={keyOf}
          ListHeaderComponent={head}
          ListEmptyComponent={empty}
          columnWrapperStyle={styles.gridRow}
          contentContainerStyle={{ paddingBottom: bottom + 40, gap: 6 }}
          renderItem={({ item }) => (
            <View style={styles.cell}>
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={item.caption ?? (item.kind === "shot" ? "Shot" : "Post")}
                onPress={() => router.push(destinationOf(item.kind, item.id))}
                style={styles.pic}
              >
                {item.thumb ? (
                  <Image source={{ uri: item.thumb }} style={StyleSheet.absoluteFill} contentFit="cover" />
                ) : item.kind === "post" ? (
                  <Text style={styles.words} numberOfLines={6}>
                    {item.caption ?? "Post"}
                  </Text>
                ) : null}
                {item.kind === "shot" ? (
                  <View style={styles.play}>
                    <Play size={13} color="#ffffff" fill="#ffffff" />
                  </View>
                ) : null}
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={UNDO[tab as Exclude<ActivityTab, "comments">]}
                disabled={busy === keyOf(item)}
                onPress={() => void undo(item)}
                style={[styles.undo, busy === keyOf(item) && styles.dim]}
              >
                <X size={14} strokeWidth={2.6} color="#ffffff" />
              </Pressable>
            </View>
          )}
        />
      )}
      <NoticeStrip text={notice} bottom={bottom + 16} />
    </View>
  );
}

const styles = StyleSheet.create({
  failed: { marginBottom: 16, textAlign: "center" },
  // chrome-bar border-b border/60 px-4 pb-2.5 pt-2
  bar: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(42, 42, 42, 0.6)",
    backgroundColor: "rgba(10, 10, 10, 0.96)",
  },
  // flex gap-1 rounded-pill bg-surface p-1
  track: { flexDirection: "row", gap: 4, borderRadius: 999, backgroundColor: palette.surface, padding: 4 },
  // flex-1 gap-1 rounded-pill px-1.5 py-2 text-xs bold
  tab: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 8,
  },
  tabOn: { backgroundColor: palette.accent },
  tabText: { flexShrink: 1, fontFamily: family.bold, fontSize: 12 },
  // px-4 pt-3, text-[11px] muted; button rounded-pill border px-3 py-1.5 text-[11px] bold
  clearRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 2 },
  clearNote: { flex: 1, color: palette.muted, fontFamily: family.normal, fontSize: 11, lineHeight: 15 },
  clear: { borderRadius: 999, borderWidth: 1, borderColor: palette.border, paddingHorizontal: 12, paddingVertical: 6 },
  clearText: { color: palette.muted, fontFamily: family.bold, fontSize: 11 },
  emptyGap: { paddingTop: 40 },
  divider: { height: 1, backgroundColor: "rgba(42, 42, 42, 0.5)" },
  // flex items-start gap-3 px-4 py-3
  commentRow: { flexDirection: "row", alignItems: "flex-start", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  commentMain: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "flex-start", gap: 12 },
  bubble: {
    marginTop: 2,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.surface,
  },
  flex: { flex: 1, minWidth: 0 },
  commentBody: { color: palette.foreground, fontFamily: family.normal, fontSize: 14, lineHeight: 19 },
  commentMeta: { marginTop: 2, color: palette.faint, fontFamily: family.normal, fontSize: 12 },
  trash: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  // grid-cols-3 gap-1.5 px-1.5 pt-2
  gridRow: { gap: 6, paddingHorizontal: 6, alignItems: "flex-start" },
  cell: { flex: 1, maxWidth: "33.34%" },
  // aspect-[9/14] rounded-xl bg-elevated
  pic: { aspectRatio: 9 / 14, overflow: "hidden", borderRadius: 12, backgroundColor: palette.elevated, justifyContent: "center" },
  words: { padding: 8, color: palette.muted, fontFamily: family.normal, fontSize: 11, lineHeight: 15 },
  play: { position: "absolute", left: 6, top: 6 },
  // absolute right-1 top-1 h-7 w-7 rounded-full bg-black/60
  undo: {
    position: "absolute",
    right: 4,
    top: 4,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.6)",
  },
  dim: { opacity: 0.6 },
});
