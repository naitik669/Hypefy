import { useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Image } from "expo-image";
import { Archive, Play, RotateCcw } from "lucide-react-native";
import type { ArchivedItem } from "@hypefy/core/post-controls";
import { supabase } from "@/supabase";
import { signedIn } from "@/auth/who";
import { SettingsHeader } from "@/settings/Header";
import { EmptyNote, NoticeStrip } from "@/settings/controls";
import { useNotice } from "@/settings/notice";
import { EMPTY, NOTE, loadMyArchive, putBack, putBackLabel, type ArchiveDb } from "@/profile/archive";
import { base, palette, family } from "@/theme";

/**
 * Archive — the website's /settings/archive: a two-across grid of what you
 * archived, each with "Put back". Tiles do not open, as on the web: an
 * archived post is off every screen, so a tap has nowhere to go.
 *
 * Forced by the platform, and so different here:
 *  - **A Shot with no poster shows a plain tile with its play mark**; the
 *    web draws the video's first frame in a <video>, which expo-image cannot.
 *  - **Answers are a strip at the foot**; no app-wide toast on the phone.
 *  - **A refused read says so** rather than "Nothing archived"
 *    (src/profile/archive.ts says why).
 */
const db = supabase as unknown as ArchiveDb;

type State = { kind: "loading" } | { kind: "failed" } | { kind: "ready"; items: ArchivedItem[] };

export default function ArchiveSettings() {
  const { bottom } = useSafeAreaInsets();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, say] = useNotice();

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      let got: State;
      try {
        if (!signedIn(await supabase.auth.getUser())) {
          if (!cancelled) router.replace("/");
          return;
        }
        got = { kind: "ready", items: await loadMyArchive(db) };
      } catch {
        got = { kind: "failed" };
      }
      if (!cancelled) setState(got);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const restore = async (item: ArchivedItem) => {
    setBusy(item.id);
    const got = await putBack(db, item);
    setBusy(null);
    say(got.notice, got.ok ? "success" : "error");
    if (got.ok) {
      setState((s) => (s.kind === "ready" ? { kind: "ready", items: s.items.filter((i) => i.id !== item.id) } : s));
    }
  };

  return (
    <View style={base.screen}>
      <SettingsHeader title="Archive" />
      {state.kind === "loading" ? (
        <View style={base.centre}>
          <ActivityIndicator color={palette.muted} />
        </View>
      ) : state.kind === "failed" ? (
        <EmptyNote icon={Archive} title="Couldn't load your archive" text="Check your connection and try again." />
      ) : (
        <FlatList
          data={state.items}
          numColumns={2}
          keyExtractor={(i) => `${i.kind}-${i.id}`}
          columnWrapperStyle={styles.gridRow}
          ListHeaderComponent={<Text style={styles.note}>{NOTE}</Text>}
          ListEmptyComponent={
            <View style={styles.emptyGap}>
              <EmptyNote icon={Archive} title={EMPTY.title} text={EMPTY.text} />
            </View>
          }
          contentContainerStyle={[styles.grid, { paddingBottom: bottom + 40 }]}
          renderItem={({ item }) => (
            <View style={styles.tile}>
              <View style={styles.pic}>
                {item.thumb ? (
                  <Image source={{ uri: item.thumb }} style={StyleSheet.absoluteFill} contentFit="cover" />
                ) : item.kind === "post" ? (
                  <Text style={styles.words} numberOfLines={6}>
                    {item.caption ?? "Post"}
                  </Text>
                ) : null}
                {item.kind === "shot" ? (
                  <View style={styles.play}>
                    <Play size={16} color="#ffffff" fill="#ffffff" />
                  </View>
                ) : null}
              </View>
              <View style={styles.foot}>
                <View style={styles.flex}>
                  <Text style={styles.kind} numberOfLines={1}>
                    {item.kind === "shot" ? "Shot" : "Post"}
                  </Text>
                  {item.caption ? (
                    <Text style={styles.caption} numberOfLines={1}>
                      {item.caption}
                    </Text>
                  ) : null}
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={putBackLabel(item)}
                  disabled={busy === item.id}
                  onPress={() => void restore(item)}
                  style={[styles.back, busy === item.id && styles.dim]}
                >
                  {busy === item.id ? (
                    <ActivityIndicator size="small" color={palette.accentInk} />
                  ) : (
                    <RotateCcw size={13} color={palette.accentInk} />
                  )}
                  <Text style={styles.backText}>Put back</Text>
                </Pressable>
              </View>
            </View>
          )}
        />
      )}
      <NoticeStrip text={notice} bottom={bottom + 16} />
    </View>
  );
}

const styles = StyleSheet.create({
  // px-5 pb-1 pt-2 text-xs text-muted (the web's line above the grid)
  note: {
    paddingHorizontal: 8,
    paddingTop: 0,
    paddingBottom: 12,
    color: palette.muted,
    fontFamily: family.normal,
    fontSize: 12,
  },
  // grid-cols-2 gap-2 px-3 pt-2
  grid: { paddingHorizontal: 12, paddingTop: 8, gap: 8 },
  gridRow: { gap: 8, alignItems: "flex-start" },
  emptyGap: { paddingTop: 40 },
  // rounded-2xl bg-surface overflow-hidden
  tile: { flex: 1, maxWidth: "50%", overflow: "hidden", borderRadius: 16, backgroundColor: palette.surface },
  // aspect-[4/5] bg-elevated
  pic: { aspectRatio: 4 / 5, overflow: "hidden", backgroundColor: palette.elevated, justifyContent: "center" },
  words: { padding: 12, color: palette.muted, fontFamily: family.normal, fontSize: 12, lineHeight: 16 },
  play: { position: "absolute", top: 8, right: 8 },
  foot: { flexDirection: "row", alignItems: "center", gap: 8, padding: 8 },
  flex: { flex: 1, minWidth: 0 },
  kind: { color: palette.foreground, fontFamily: family.semibold, fontSize: 11 },
  caption: { color: palette.muted, fontFamily: family.normal, fontSize: 11 },
  // h-8 rounded-pill bg-accent px-2.5 text-[11px] bold, gap-1
  back: {
    height: 32,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 999,
    backgroundColor: palette.accent,
    paddingHorizontal: 10,
  },
  backText: { color: palette.accentInk, fontFamily: family.bold, fontSize: 11 },
  dim: { opacity: 0.6 },
});
