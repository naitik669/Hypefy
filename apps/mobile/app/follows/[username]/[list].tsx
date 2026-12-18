import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, FlatList, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { Lock, Search, Users } from "lucide-react-native";
import { followAction, followLabel, optimisticFollow, settleFollow, type FollowState } from "@hypefy/core/follow";
import { QUIET_COPY, removeFollower } from "@hypefy/core/feed-quiet";
import { supabase } from "@/supabase";
import { setFollow } from "@/profile/load";
import {
  emptyCopy,
  filterPeople,
  isList,
  loadPeople,
  morePeople,
  PAGE,
  searchPlaceholder,
  startsDone,
  type List,
  type PeoplePage,
  type PersonRow,
} from "@/profile/people";
import { Avatar } from "@/avatar";
import { SettingsHeader } from "@/settings/Header";
import { EmptyNote, NoticeStrip } from "@/settings/controls";
import { useNotice } from "@/settings/notice";
import { base, palette, family } from "@/theme";

/**
 * Followers and following: the web's /u/[username]/[list] with its
 * PeopleList. The header, a search box over what is loaded ("Search 1.2K
 * followers"), one row per person (44 photo, name, @handle, the inline
 * Follow chip, and Remove on your own followers), more as you near the
 * bottom, and the private-account lock.
 *
 * The route is /follows/<username>/<list> rather than the web's
 * /u/<username>/<list>: on the phone /u/[username] is a single screen file,
 * and nesting a list under it would mean moving the profile screen.
 *
 * Forced by the platform, and so different here:
 *  - **Remove asks in the system's own dialog** (Alert), with the web's
 *    ConfirmDialog words; the phone has no ConfirmDialog.
 *  - **Its answer is a strip at the foot**, not a toast: no app-wide toast.
 *  - **The search row scrolls with the list**; the web's rides the
 *    hide-on-scroll header, which the phone's header does not do.
 */

type Loaded = { kind: "page"; page: PeoplePage; viewerId: string } | { kind: "gone" } | { kind: "failed"; message: string };

export default function PeopleScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ username: string; list: string }>();
  const list: List = isList(params.list) ? params.list : "followers";
  const [state, setState] = useState<Loaded | null>(null);

  const read = useCallback(async (): Promise<Loaded> => {
    try {
      const res = await supabase.auth.getUser();
      if (res.error) throw new Error(`auth: ${res.error.message}`);
      const user = res.data.user;
      if (!user) return { kind: "failed", message: "You are signed out." };
      const page = await loadPeople(supabase as never, user.id, params.username, list);
      return page ? { kind: "page", page, viewerId: user.id } : { kind: "gone" };
    } catch (e) {
      return { kind: "failed", message: e instanceof Error ? e.message : "Could not load this list." };
    }
  }, [params.username, list]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const got = await read();
      if (!cancelled) setState(got);
    })();
    return () => {
      cancelled = true;
    };
  }, [read]);

  return (
    <View style={base.screen}>
      <SettingsHeader title={list === "followers" ? "Followers" : "Following"} />
      {state === null ? (
        <View style={[base.screen, base.centre]}>
          <ActivityIndicator color={palette.accent} />
        </View>
      ) : state.kind === "gone" ? (
        <EmptyNote icon={Users} title="Nobody by that name" text="This account isn't here." />
      ) : state.kind === "failed" ? (
        <View style={[base.screen, base.centre]}>
          <Text style={base.title}>Could not load this list</Text>
          <Text style={[base.body, styles.gap]}>{state.message}</Text>
        </View>
      ) : state.page.locked ? (
        <EmptyNote
          icon={Lock}
          title="This account is private"
          text={`Follow ${state.page.owner.name} to see who they're connected to.`}
        />
      ) : (
        <People page={state.page} viewerId={state.viewerId} list={list} bottom={insets.bottom} />
      )}
    </View>
  );
}

function People({ page, viewerId, list, bottom }: { page: PeoplePage; viewerId: string; list: List; bottom: number }) {
  const [people, setPeople] = useState<PersonRow[]>(page.rows);
  const [done, setDone] = useState(startsDone(page.rows.length, page.total));
  const [loading, setLoading] = useState(false);
  const [q, setQ] = useState("");
  const [removedCount, setRemovedCount] = useState(0);
  const [follows, setFollows] = useState<Record<string, FollowState>>({});
  const [notice, say] = useNotice();
  const busy = useRef(false);
  // Only on your own followers: nobody else decides who follows you.
  const canRemove = list === "followers" && page.owner.id === viewerId;

  const loadMore = async () => {
    if (busy.current || done) return;
    busy.current = true;
    setLoading(true);
    try {
      const fresh = await morePeople(supabase as never, page.owner.id, list, people[people.length - 1]?.at);
      setPeople((prev) => [...prev, ...fresh]);
      if (fresh.length < PAGE) setDone(true);
    } catch (e) {
      // Not latched done: a blip must not shorten the list for good.
      console.warn("[people] next page did not load", e);
    }
    setLoading(false);
    busy.current = false;
  };

  const stateOf = (id: string): FollowState => follows[id] ?? (page.iFollow.has(id) ? "following" : "none");

  const toggle = async (id: string) => {
    const prev = stateOf(id);
    const rpc = followAction(prev);
    setFollows((s) => ({ ...s, [id]: optimisticFollow(prev) }));
    const result = await setFollow(supabase as never, rpc, id);
    if ("error" in result) {
      setFollows((s) => ({ ...s, [id]: prev }));
      say(rpc === "follow_user" ? "Couldn't follow. Try again." : "Couldn't update that. Try again.", "error");
    } else if (rpc === "follow_user") {
      setFollows((s) => ({ ...s, [id]: settleFollow(result.raw) }));
    }
  };

  const askRemove = (r: PersonRow) => {
    const who = r.username ? `@${r.username}` : r.name;
    Alert.alert(
      `Remove ${who}?`,
      "They stop following you and aren't told. If your account is public they can follow you again; to stop that, block them instead.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: () => {
            void (async () => {
              if (await removeFollower(supabase as never, r.id)) {
                setPeople((prev) => prev.filter((p) => p.id !== r.id));
                setRemovedCount((n) => n + 1);
                say(QUIET_COPY.removed(who), "success");
              } else {
                say(QUIET_COPY.removeFailed, "error");
              }
            })();
          },
        },
      ],
    );
  };

  // How many there are now, after any removed on this visit.
  const left = Math.max(0, page.total - removedCount);
  const searching = q.trim().length > 0;
  const shown = filterPeople(people, q);
  const empty = emptyCopy(searching, list);

  return (
    <View style={base.screen}>
      <FlatList
        data={shown}
        keyExtractor={(r) => r.id}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View style={styles.searchBar}>
            <View style={styles.searchBox}>
              <Search size={15} color={palette.faint} />
              <TextInput
                value={q}
                onChangeText={setQ}
                placeholder={searchPlaceholder(left, list)}
                placeholderTextColor={palette.faint}
                style={styles.searchInput}
              />
            </View>
          </View>
        }
        ItemSeparatorComponent={() => <View style={styles.divider} />}
        renderItem={({ item: r }) => (
          <View style={styles.row}>
            <Pressable
              accessibilityRole="link"
              disabled={!r.username}
              onPress={() => r.username && router.push({ pathname: "/u/[username]", params: { username: r.username } })}
              style={styles.who}
            >
              <Avatar name={r.name} hue={r.hue} src={r.avatarUrl} size={44} />
              <View style={styles.names}>
                <Text style={styles.name} numberOfLines={1}>
                  {r.name}
                </Text>
                {r.username && (
                  <Text style={styles.handle} numberOfLines={1}>
                    @{r.username}
                  </Text>
                )}
              </View>
            </Pressable>
            {r.id !== viewerId && <FollowChip state={stateOf(r.id)} onPress={() => void toggle(r.id)} />}
            {canRemove && r.id !== viewerId && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${r.username ? `@${r.username}` : r.name} from your followers`}
                onPress={() => askRemove(r)}
                style={styles.remove}
              >
                <Text style={styles.removeText}>Remove</Text>
              </Pressable>
            )}
          </View>
        )}
        ListEmptyComponent={<EmptyNote icon={Users} title={empty.title} text={empty.text} />}
        onEndReachedThreshold={0.5}
        onEndReached={() => {
          if (!done && !searching) void loadMore();
        }}
        ListFooterComponent={
          !done && !searching ? <View style={styles.more}>{loading && <ActivityIndicator color={palette.muted} />}</View> : undefined
        }
        contentContainerStyle={{ paddingBottom: bottom + 24 }}
      />
      <NoticeStrip text={notice} bottom={bottom + 16} />
    </View>
  );
}

/** Every word the chip can say, so it is one width in all of them (the web stacks them in one grid cell). */
const WIDTHS = ["Follow", "Following", "Requested"];

/** The web's FollowButton, variant "inline": h-8, rounded-[10px], px-4, text-xs bold. */
function FollowChip({ state, onPress }: { state: FollowState; onPress: () => void }) {
  const label = followLabel(state);
  const filled = state === "none";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.chip, filled ? styles.chipFilled : styles.chipQuiet]}
    >
      <View style={styles.chipCell}>
        {WIDTHS.map((w) => (
          <Text
            key={w}
            importantForAccessibility="no"
            style={[styles.chipText, filled ? styles.chipTextFilled : styles.chipTextQuiet, w === label ? null : styles.hidden]}
          >
            {w}
          </Text>
        ))}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  gap: { marginTop: 8, textAlign: "center", paddingHorizontal: 24 },
  // sticky border-b border/60 chrome-bar px-4 py-2; inside h-10 rounded-pill border bg-surface px-3, gap-2.
  searchBar: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(42, 42, 42, 0.6)",
    backgroundColor: "rgba(10, 10, 10, 0.96)",
  },
  searchBox: {
    height: 40,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingHorizontal: 12,
  },
  searchInput: { flex: 1, minWidth: 0, padding: 0, color: palette.foreground, fontFamily: family.normal, fontSize: 14 },
  // divide-y divide-border/50
  divider: { height: 1, backgroundColor: "rgba(42, 42, 42, 0.5)" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  who: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 12 },
  names: { minWidth: 0, flexShrink: 1 },
  name: { color: palette.foreground, fontFamily: family.semibold, fontSize: 14 },
  handle: { color: palette.muted, fontFamily: family.normal, fontSize: 12 },
  chip: { height: 32, justifyContent: "center", borderRadius: 10, borderWidth: 1, paddingHorizontal: 16 },
  chipFilled: { borderColor: "rgba(255, 255, 255, 0.14)", backgroundColor: palette.elevated },
  chipQuiet: { borderColor: palette.border, backgroundColor: "transparent" },
  chipCell: { alignItems: "center" },
  chipText: { fontFamily: family.bold, fontSize: 12 },
  chipTextFilled: { color: palette.foreground },
  chipTextQuiet: { color: palette.muted },
  // Kept for its width only, as the web's invisible spans.
  hidden: { height: 0, opacity: 0 },
  // h-8 rounded-xl border px-3 text-xs bold text-muted
  remove: { height: 32, justifyContent: "center", borderRadius: 12, borderWidth: 1, borderColor: palette.border, paddingHorizontal: 12 },
  removeText: { color: palette.muted, fontFamily: family.bold, fontSize: 12 },
  more: { paddingVertical: 24, alignItems: "center" },
});
