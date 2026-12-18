import { Pressable, StyleSheet, Text, View } from "react-native";
import { Plus } from "lucide-react-native";
import type { Folder } from "@hypefy/core/folders";
import { Sheet } from "@/library/Sheet";
import { FolderArt } from "@/library/FolderArt";
import { palette, family } from "@/theme";

/**
 * Choose one playlist, where a selection goes: the web's FolderPickSheet.
 * "New playlist" hands back to the caller, which makes one and files the
 * selection straight into it.
 */
export function PickSheet({
  open,
  onClose,
  title,
  folders,
  exclude,
  onPick,
  onNew,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  folders: Folder[];
  exclude?: string;
  onPick: (f: Folder) => void;
  onNew: () => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <View style={styles.list}>
        {folders
          .filter((f) => f.id !== exclude)
          .map((f) => (
            <Pressable key={f.id} accessibilityRole="button" onPress={() => onPick(f)} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
              <FolderArt folder={f} size={48} variant="chip" />
              <View style={styles.words}>
                <Text style={styles.name} numberOfLines={1}>
                  {f.emoji ? `${f.emoji}  ` : ""}
                  {f.name}
                </Text>
                <Text style={styles.count}>{f.itemCount}</Text>
              </View>
            </Pressable>
          ))}
        <Pressable accessibilityRole="button" onPress={onNew} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
          <View style={styles.newTile}>
            <Plus size={20} color={palette.muted} />
          </View>
          <Text style={styles.name}>New playlist</Text>
        </Pressable>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  list: { paddingBottom: 8 },
  // -mx-2 flex items-center gap-3 rounded-2xl px-2 py-2
  row: { marginHorizontal: -8, flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 16, paddingHorizontal: 8, paddingVertical: 8 },
  pressed: { backgroundColor: "rgba(255, 255, 255, 0.05)" },
  words: { flex: 1, minWidth: 0 },
  name: { color: palette.foreground, fontFamily: family.bold, fontSize: 15 },
  count: { color: palette.muted, fontFamily: family.normal, fontSize: 12, fontVariant: ["tabular-nums"] },
  // h-12 w-12 rounded-[14px] border-2 border-dashed border-border
  newTile: { width: 48, height: 48, borderRadius: 14, borderWidth: 2, borderStyle: "dashed", borderColor: palette.border, alignItems: "center", justifyContent: "center" },
});
