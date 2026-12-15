import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Hash, X } from "lucide-react-native";
import { supabase } from "@/supabase";
import { SettingsHeader } from "@/settings/Header";
import { EmptyNote, NoticeStrip } from "@/settings/controls";
import { useNotice } from "@/settings/notice";
import { loadTopics, unfollowTopic } from "@/settings/prefs";
import { base, palette, type, family } from "@/theme";

/**
 * Settings → Topics you follow: the web's HashtagManager — each followed
 * tag on a surface card with an Unfollow pill, and the web's empty state.
 *
 * Where this differs from the web, and why: a tag opens Search for "#tag",
 * because the phone has no /tag page yet (the web's tagHref goes there).
 */
export default function TopicsSettings() {
  const insets = useSafeAreaInsets();
  const [list, setList] = useState<string[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, say] = useNotice();

  /** Reads only; nothing is set until the answer is in (see the effect). */
  const read = useCallback(async (): Promise<string[] | null> => {
    const res = await supabase.auth.getUser();
    const id = res.data.user?.id;
    if (!id) return null;
    try {
      return await loadTopics(supabase, id);
    } catch {
      return null;
    }
  }, []);

  const apply = useCallback((result: string[] | null) => {
    if (result) setList(result);
    else setFailed(true);
  }, []);

  const retry = useCallback(async () => {
    setFailed(false);
    apply(await read());
  }, [read, apply]);

  useEffect(() => {
    let live = true;
    void (async () => {
      const result = await read();
      if (live) apply(result);
    })();
    return () => {
      live = false;
    };
  }, [read, apply]);

  async function unfollow(tag: string) {
    if (busy || !list) return;
    setBusy(tag);
    const prev = list;
    setList(list.filter((t) => t !== tag));
    const ok = await unfollowTopic(supabase, tag);
    setBusy(null);
    if (!ok) {
      setList(prev);
      say("Couldn't update topic", "error");
    }
  }

  return (
    <View style={base.screen}>
      <SettingsHeader title="Topics you follow" />
      {failed ? (
        <View style={styles.failed}>
          <Text style={base.title}>Couldn&apos;t load your topics</Text>
          <Pressable accessibilityRole="button" onPress={() => void retry()} style={styles.retry}>
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </View>
      ) : list === null ? (
        <ActivityIndicator style={styles.loading} color={palette.faint} />
      ) : list.length === 0 ? (
        <EmptyNote full icon={Hash} title="No topics yet" text="Follow a #hashtag from search to see it here." />
      ) : (
        <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 40 }]}>
          {list.map((tag) => (
            <View key={tag} style={styles.card}>
              <View style={styles.mark}>
                <Hash size={17} color={palette.hashtag} />
              </View>
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={`#${tag}`}
                onPress={() => router.push({ pathname: "/search", params: { q: `#${tag}` } })}
                style={styles.flex}
              >
                <Text style={styles.tag} numberOfLines={1}>
                  #{tag}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Unfollow #${tag}`}
                disabled={busy === tag}
                onPress={() => void unfollow(tag)}
                style={[styles.unfollow, busy === tag && styles.dim]}
              >
                <X size={13} color={palette.muted} />
                <Text style={styles.unfollowText}>Unfollow</Text>
              </Pressable>
            </View>
          ))}
        </ScrollView>
      )}
      <NoticeStrip text={notice} bottom={insets.bottom + 16} />
    </View>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 16, paddingTop: 8, gap: 8 },
  loading: { marginTop: 48 },
  failed: { alignItems: "center", gap: 16, paddingHorizontal: 24, paddingTop: 60 },
  retry: { borderRadius: 999, borderWidth: 1, borderColor: palette.border, paddingHorizontal: 20, minHeight: 40, justifyContent: "center" },
  retryText: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm },
  card: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 16, backgroundColor: palette.surface, paddingHorizontal: 14, paddingVertical: 12 },
  // bg-hashtag/15: #4ea1ff at 15%.
  mark: { width: 36, height: 36, borderRadius: 18, backgroundColor: "rgba(78, 161, 255, 0.15)", alignItems: "center", justifyContent: "center" },
  flex: { flex: 1, minWidth: 0 },
  tag: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm },
  unfollow: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, borderWidth: 1, borderColor: palette.border, paddingHorizontal: 12, paddingVertical: 6 },
  unfollowText: { color: palette.muted, fontFamily: family.semibold, fontSize: type.xs },
  dim: { opacity: 0.5 },
});
