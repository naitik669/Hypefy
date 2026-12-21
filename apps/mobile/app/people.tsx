import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { router } from "expo-router";
import * as FileSystem from "expo-file-system/legacy";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { X } from "lucide-react-native";
import { pagesOf, type PeopleSuggestion } from "@hypefy/core/people-rank";
import { loadPeopleSuggestions } from "@hypefy/core/people-suggestions";
import { followAction, followLabel, optimisticFollow, settleFollow, type FollowState } from "@hypefy/core/follow";
import { Avatar } from "@/avatar";
import { VerifiedStar } from "@/glyphs";
import { setFollow } from "@/profile/load";
import { PEOPLE_WORDS, readHidden, showHiddenLabel, writeHidden, type HiddenFs } from "@/people/hidden";
import { SettingsHeader } from "@/settings/Header";
import { NoticeStrip } from "@/settings/controls";
import { useNotice } from "@/settings/notice";
import { supabase } from "@/supabase";
import { base, family, palette } from "@/theme";

/**
 * People — the web's /people (src/app/(app)/people/page.tsx): pages of
 * follow tiles, four to a page, swiped sideways, ranked by core's
 * people-rank from the same reads (core people-suggestions).
 *
 * A swipe only moves between pages; following always takes a tap. ✕ hides
 * someone on this device (src/people/hidden.ts says why it is a file here).
 */

const files: HiddenFs = {
  async read(name) {
    const path = `${FileSystem.documentDirectory}${name}`;
    const info = await FileSystem.getInfoAsync(path);
    return info.exists ? FileSystem.readAsStringAsync(path) : null;
  },
  async write(name, text) {
    await FileSystem.writeAsStringAsync(`${FileSystem.documentDirectory}${name}`, text);
  },
};

const PAGE_SIZE = 4;

export default function People() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [notice, say] = useNotice();
  const [people, setPeople] = useState<PeopleSuggestion[] | null | undefined>(undefined);
  const [hidden, setHidden] = useState<string[]>([]);
  const [page, setPage] = useState(0);
  const [follows, setFollows] = useState<Record<string, FollowState>>({});

  useEffect(() => {
    let dropped = false;
    void (async () => {
      const [user, gone] = await Promise.all([supabase.auth.getUser(), readHidden(files)]);
      const me = user.data.user?.id;
      let got: PeopleSuggestion[] | null = null;
      if (me) {
        try {
          got = await loadPeopleSuggestions(supabase as never, me);
        } catch {
          got = null;
        }
      }
      if (dropped) return;
      setHidden(gone);
      setPeople(got);
    })();
    return () => {
      dropped = true;
    };
  }, []);

  const shown = useMemo(() => (people ?? []).filter((p) => !hidden.includes(p.id)), [people, hidden]);
  const pages = useMemo(() => pagesOf(shown, PAGE_SIZE), [shown]);
  const current = Math.min(page, Math.max(0, pages.length - 1));

  const remember = useCallback((ids: string[]) => {
    setHidden(ids);
    void writeHidden(files, ids);
  }, []);

  const toggle = async (id: string) => {
    const prev = follows[id] ?? "none";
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

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const w = e.nativeEvent.layoutMeasurement.width;
    if (w) setPage(Math.round(e.nativeEvent.contentOffset.x / w));
  };

  return (
    <View style={base.screen}>
      <SettingsHeader title="People" />
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}>
        <View style={styles.intro}>
          <Text style={styles.title}>{PEOPLE_WORDS.title}</Text>
          <Text style={styles.sub}>{PEOPLE_WORDS.sub}</Text>
        </View>

        {people === undefined ? (
          <ActivityIndicator style={styles.spinner} color={palette.muted} />
        ) : people === null ? (
          <Text style={styles.failed}>Couldn&apos;t load people right now.</Text>
        ) : shown.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>{PEOPLE_WORDS.emptyTitle}</Text>
            <Text style={styles.emptyText}>{PEOPLE_WORDS.emptyText}</Text>
            {hidden.length > 0 && (
              <Pressable accessibilityRole="button" onPress={() => remember([])} style={styles.unhide}>
                <Text style={styles.unhideText}>{showHiddenLabel(hidden.length)}</Text>
              </Pressable>
            )}
          </View>
        ) : (
          <View accessibilityLabel="Suggested people">
            <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} onMomentumScrollEnd={onScroll}>
              {pages.map((pg, i) => (
                <View key={i} accessibilityLabel={`Page ${i + 1} of ${pages.length}`} style={[styles.page, { width }]}>
                  {pg.map((p) => (
                    <PersonTile
                      key={p.id}
                      person={p}
                      width={(width - 32 - 12) / 2}
                      state={follows[p.id] ?? "none"}
                      onFollow={() => void toggle(p.id)}
                      onHide={() => remember([...hidden, p.id])}
                    />
                  ))}
                </View>
              ))}
            </ScrollView>
            {pages.length > 1 && (
              <View style={styles.dots}>
                {pages.map((_, i) => (
                  <View key={i} style={[styles.dot, i === current && styles.dotOn]} />
                ))}
              </View>
            )}
          </View>
        )}
      </ScrollView>
      <NoticeStrip text={notice} bottom={insets.bottom + 16} />
    </View>
  );
}

/**
 * One tile, the web's PersonTile: the machined plate, the squircle face,
 * name and the one reason, up to three mutual faces, Follow (the raised
 * grey chip, not lime — the web took lime off Follow on purpose), and the
 * person's accent painted along the foot.
 */
function PersonTile({
  person: p,
  width,
  state,
  onFollow,
  onHide,
}: {
  person: PeopleSuggestion;
  width: number;
  state: FollowState;
  onFollow: () => void;
  onHide: () => void;
}) {
  const open = () => p.username && router.push({ pathname: "/u/[username]", params: { username: p.username } });
  const label = followLabel(state);
  const filled = state === "none";
  return (
    <View style={[styles.tile, { width }]}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Hide ${p.name}`} onPress={onHide} hitSlop={6} style={styles.hide}>
        <X size={15} strokeWidth={2.4} color="rgba(255,255,255,0.45)" />
      </Pressable>
      <Pressable accessibilityRole="link" onPress={open} style={styles.faceRing}>
        <Avatar name={p.name} hue={p.avatar_hue ?? 200} size={88} src={p.avatar_url} />
      </Pressable>
      <Pressable accessibilityRole="link" onPress={open} style={styles.nameRow}>
        <Text style={styles.name} numberOfLines={1}>
          {p.name}
        </Text>
        {p.verified && <VerifiedStar size={16} />}
      </Pressable>
      <Text style={styles.reason} numberOfLines={2}>
        {p.reason}
      </Text>
      <View style={styles.mutuals}>
        {p.mutuals.map((m) => (
          <View key={m.id} style={styles.mutual}>
            <Avatar name={m.name} hue={m.avatar_hue ?? 200} size={20} src={m.avatar_url} />
          </View>
        ))}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onFollow} style={[styles.follow, filled ? styles.followFilled : styles.followQuiet]}>
        <Text style={[styles.followText, !filled && styles.followTextQuiet]}>{label}</Text>
      </Pressable>
      <View style={[styles.foot, { backgroundColor: p.accent }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  intro: { paddingHorizontal: 20, paddingBottom: 20, paddingTop: 16 },
  title: { color: palette.foreground, fontSize: 24, lineHeight: 30, fontFamily: family.extrabold, letterSpacing: -0.3 },
  sub: { marginTop: 8, color: palette.muted, fontSize: 13, fontFamily: family.normal },
  spinner: { marginTop: 48 },
  failed: { marginTop: 40, textAlign: "center", color: palette.muted, fontSize: 14, fontFamily: family.normal, paddingHorizontal: 32 },
  empty: { alignItems: "center", paddingHorizontal: 32, paddingVertical: 80 },
  emptyTitle: { color: palette.foreground, fontSize: 20, fontFamily: family.extrabold, textAlign: "center" },
  emptyText: { marginTop: 8, maxWidth: 320, color: palette.muted, fontSize: 14, lineHeight: 22, fontFamily: family.normal, textAlign: "center" },
  unhide: { marginTop: 24, height: 44, justifyContent: "center", borderRadius: 999, borderWidth: 1, borderColor: palette.border, paddingHorizontal: 20 },
  unhideText: { color: palette.foreground, fontSize: 14, fontFamily: family.bold },
  page: { flexDirection: "row", flexWrap: "wrap", gap: 12, paddingHorizontal: 16 },
  tile: {
    height: 272,
    alignItems: "center",
    overflow: "hidden",
    borderRadius: 22,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.09)",
    backgroundColor: "#0b0b0c",
    paddingHorizontal: 12,
    paddingBottom: 14,
    paddingTop: 20,
  },
  hide: { position: "absolute", right: 6, top: 6, width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", zIndex: 1 },
  faceRing: { borderRadius: 30, padding: 2, backgroundColor: "rgba(255,255,255,0.11)" },
  nameRow: { marginTop: 14, maxWidth: "100%", flexDirection: "row", alignItems: "center", gap: 4 },
  name: { flexShrink: 1, color: palette.foreground, fontSize: 15, fontFamily: family.extrabold, letterSpacing: -0.2 },
  reason: { marginTop: 4, color: palette.muted, fontSize: 12.5, fontFamily: family.medium, textAlign: "center" },
  mutuals: { marginTop: 8, height: 22, flexDirection: "row", alignItems: "center", justifyContent: "center" },
  mutual: { marginHorizontal: -3, borderRadius: 7, borderWidth: 2, borderColor: "#0b0b0c" },
  follow: { marginTop: "auto", alignSelf: "stretch", height: 40, borderRadius: 12, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  followFilled: { borderColor: "rgba(255, 255, 255, 0.14)", backgroundColor: palette.elevated },
  followQuiet: { borderColor: palette.border, backgroundColor: "transparent" },
  followText: { color: palette.foreground, fontSize: 14, fontFamily: family.bold },
  followTextQuiet: { color: palette.muted },
  foot: { position: "absolute", left: 0, right: 0, bottom: 0, height: 2.5 },
  dots: { marginTop: 20, flexDirection: "row", justifyContent: "center", gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: palette.border },
  dotOn: { width: 18, backgroundColor: palette.foreground },
});
