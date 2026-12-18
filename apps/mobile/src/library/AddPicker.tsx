import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Bookmark } from "lucide-react-native";
import { itemKey, mergeSaved, type SavedItem } from "@hypefy/core/saved";
import { supabase } from "@/supabase";
import { nextPage } from "@/library/load";
import { Grid } from "@/library/SavedGrid";
import { toggleIn } from "@/library/edit";
import { EmptyNote } from "@/settings/controls";
import { base, palette, family } from "@/theme";

/**
 * Fill a playlist from what you have saved: the web's FolderAddPicker —
 * posts and Shots, newest first, what is already in it ticked; each tap puts
 * one in or takes it out straight away. Done hands back whether anything
 * changed, so the playlist only reloads when it has to.
 */
export function AddPicker({
  folderId,
  folderName,
  userId,
  inFolder,
  onClose,
  say,
}: {
  folderId: string;
  folderName: string;
  userId: string;
  inFolder: Set<string>;
  onClose: (changed: boolean) => void;
  say: (t: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const [posts, setPosts] = useState<SavedItem[]>([]);
  const [shots, setShots] = useState<SavedItem[]>([]);
  const [postsDone, setPostsDone] = useState(false);
  const [shotsDone, setShotsDone] = useState(false);
  const [loading, setLoading] = useState(false);
  const [inside, setInside] = useState(() => new Set(inFolder));
  const [changed, setChanged] = useState(false);
  const busy = useRef(false);

  const loadMore = useCallback(async () => {
    if (busy.current || (postsDone && shotsDone)) return;
    busy.current = true;
    setLoading(true);
    const [p, s] = await Promise.all([
      postsDone ? null : nextPage(supabase as never, userId, "post", posts[posts.length - 1]?.savedAt, "newest"),
      shotsDone ? null : nextPage(supabase as never, userId, "shot", shots[shots.length - 1]?.savedAt, "newest"),
    ]);
    if (p) {
      setPosts((prev) => [...prev, ...p.items]);
      if (p.done) setPostsDone(true);
    }
    if (s) {
      setShots((prev) => [...prev, ...s.items]);
      if (s.done) setShotsDone(true);
    }
    setLoading(false);
    busy.current = false;
  }, [postsDone, shotsDone, userId, posts, shots]);

  // The first page, once, when it opens.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void loadMore();
  }, [loadMore]);

  const toggle = async (item: SavedItem) => {
    const k = itemKey(item);
    const leaving = inside.has(k);
    setInside((now) => {
      const next = new Set(now);
      if (leaving) next.delete(k);
      else next.add(k);
      return next;
    });
    const problem = await toggleIn(supabase as never, folderId, item, leaving);
    if (problem) {
      setInside((now) => {
        const back = new Set(now);
        if (leaving) back.add(k);
        else back.delete(k);
        return back;
      });
      say(problem);
      return;
    }
    setChanged(true);
  };

  const items = mergeSaved(posts, shots, "newest", { posts: postsDone, shots: shotsDone });
  const all = postsDone && shotsDone;
  const done = () => onClose(changed);

  return (
    <Modal visible animationType="slide" statusBarTranslucent onRequestClose={done}>
      <View style={base.screen}>
        <View style={[styles.head, { paddingTop: insets.top, height: insets.top + 56 }]}>
          <Text style={styles.title} numberOfLines={1}>
            Add to {folderName}
          </Text>
          <Pressable accessibilityRole="button" onPress={done} style={styles.done}>
            <Text style={styles.doneText}>Done</Text>
          </Pressable>
        </View>
        <FlatList
          data={[0]}
          keyExtractor={() => "grid"}
          onEndReachedThreshold={0.6}
          onEndReached={() => void loadMore()}
          contentContainerStyle={{ paddingTop: 4, paddingBottom: insets.bottom + 24 }}
          renderItem={() =>
            items.length === 0 && all ? (
              <EmptyNote icon={Bookmark} title="Nothing in your Library yet" text="Save a post or Shot first, then add it here." />
            ) : (
              <Grid items={items} selecting selected={inside} onToggle={(i) => void toggle(i)} />
            )
          }
          ListFooterComponent={!all ? <View style={styles.more}>{loading ? <ActivityIndicator color={palette.muted} /> : null}</View> : undefined}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  // h-14 border-b border-border/60 px-4 gap-2
  head: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: "rgba(42, 42, 42, 0.6)" },
  title: { flex: 1, minWidth: 0, color: palette.foreground, fontFamily: family.extrabold, fontSize: 17, letterSpacing: -0.425 },
  // h-9 rounded-pill bg-accent px-4 text-xs extrabold
  done: { height: 36, justifyContent: "center", borderRadius: 999, backgroundColor: palette.accent, paddingHorizontal: 16 },
  doneText: { color: palette.accentInk, fontFamily: family.extrabold, fontSize: 12 },
  more: { paddingVertical: 24, alignItems: "center" },
});
