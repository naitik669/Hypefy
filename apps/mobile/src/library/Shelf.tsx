import { Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { router } from "expo-router";
import { Plus, Users } from "lucide-react-native";
import type { Folder, FolderCover } from "@hypefy/core/folders";
import { FolderArt } from "@/library/FolderArt";
import { shareFoot } from "@/library/shelf";
import { palette, family } from "@/theme";

/**
 * Your playlists, three to a row, with "Everything" first: the web's
 * FolderShelf.
 *
 * While you have none, a dashed "New playlist" tile opens the editor.
 *
 * Not ported yet: holding a playlist to pick the grid up and drag it into a
 * new order. A gap, not a choice.
 */
export function Shelf({
  folders,
  all,
  onOpenAll,
  onNew,
}: {
  folders: Folder[];
  all: { count: number | null; covers: FolderCover[] };
  onOpenAll: () => void;
  onNew: () => void;
}) {
  const { width } = useWindowDimensions();
  // px-4, grid-cols-3 gap-x-3
  const size = (width - 16 * 2 - 12 * 2) / 3;
  return (
    <View style={styles.section}>
      <View style={styles.head}>
        <Text style={styles.heading} accessibilityRole="header">
          Playlists
        </Text>
      </View>
      <View style={styles.grid}>
        <Pressable accessibilityRole="button" onPress={onOpenAll} style={{ width: size }}>
          <FolderArt folder={{ id: "all", emoji: null, color: "all", coverUrl: null, covers: all.covers }} size={size} />
          <Text style={styles.name} numberOfLines={1}>
            Everything
          </Text>
          <Text style={styles.count}>{all.count ?? " "}</Text>
        </Pressable>
        {folders.map((f) => {
          const foot = shareFoot(f);
          return (
            <Pressable
              key={f.id}
              accessibilityRole="link"
              onPress={() => router.push({ pathname: "/collections/[collectionId]", params: { collectionId: f.id } })}
              style={{ width: size }}
            >
              <FolderArt folder={f} size={size} />
              <View style={styles.nameRow}>
                {f.emoji ? <Text style={styles.emoji}>{f.emoji}</Text> : null}
                <Text style={[styles.name, styles.shrink]} numberOfLines={1}>
                  {f.name}
                </Text>
              </View>
              <View style={styles.footRow}>
                <Text style={styles.count}>{f.itemCount}</Text>
                {foot !== null ? (
                  <>
                    <Users size={11} color={palette.muted} style={styles.users} />
                    <Text style={[styles.count, styles.shrink]} numberOfLines={1}>
                      {foot}
                    </Text>
                  </>
                ) : null}
              </View>
            </Pressable>
          );
        })}
        {folders.length === 0 ? (
          <Pressable accessibilityRole="button" onPress={onNew} style={{ width: size }}>
            <View style={[styles.dashed, { width: size, height: size }]}>
              <Plus size={24} color={palette.muted} />
            </View>
            <Text style={[styles.name, styles.muted]}>New playlist</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { paddingHorizontal: 16, paddingTop: 16 },
  // mb-3 h-7, text-[13px] extrabold tracking-tight text-muted
  head: { height: 28, marginBottom: 12, justifyContent: "center" },
  heading: { color: palette.muted, fontFamily: family.extrabold, fontSize: 13, letterSpacing: -0.33 },
  grid: { flexDirection: "row", flexWrap: "wrap", columnGap: 12, rowGap: 16 },
  // mt-2 text-[13px] bold
  nameRow: { marginTop: 8, flexDirection: "row", alignItems: "center", gap: 4, minWidth: 0 },
  name: { marginTop: 8, color: palette.foreground, fontFamily: family.bold, fontSize: 13 },
  shrink: { flexShrink: 1, marginTop: 0 },
  emoji: { fontSize: 13 },
  footRow: { flexDirection: "row", alignItems: "center", gap: 4, minWidth: 0 },
  users: { marginLeft: 2 },
  // aspect-square rounded-[22px] border-2 border-dashed border-border
  dashed: { borderRadius: 22, borderWidth: 2, borderStyle: "dashed", borderColor: palette.border, alignItems: "center", justifyContent: "center" },
  muted: { color: palette.muted },
  // text-[11px] tabular-nums text-muted
  count: { color: palette.muted, fontFamily: family.normal, fontSize: 11, fontVariant: ["tabular-nums"] },
});
