import { Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { router } from "expo-router";
import { Image } from "expo-image";
import { Check, Copy, Play } from "lucide-react-native";
import { itemKey, type SavedItem } from "@hypefy/core/saved";
import { postThumbUrl } from "@hypefy/core/post-thumbs";
import { palette, family } from "@/theme";

/** Moved from app/library.tsx, so a playlist draws its things the same way. */

/** The web's SavedGrid on a phone: three to a row, gap-1 inside px-1. */
export function Grid({ items, selecting, selected, onToggle }: { items: SavedItem[]; selecting: boolean; selected: Set<string>; onToggle: (i: SavedItem) => void }) {
  const { width } = useWindowDimensions();
  const size = (width - 4 * 2 - 4 * 2) / 3;
  return (
    <View style={styles.grid}>
      {items.map((i) => (
        <Tile key={itemKey(i)} item={i} size={size} selecting={selecting} selected={selected.has(itemKey(i))} onToggle={() => onToggle(i)} />
      ))}
    </View>
  );
}

/** SavedTile: tap opens, hold starts selecting; a Play or stack mark top right. */
function Tile({ item, size, selecting, selected, onToggle }: { item: SavedItem; size: number; selecting: boolean; selected: boolean; onToggle: () => void }) {
  const open = () => {
    if (selecting) return onToggle();
    if (item.kind === "post") router.push({ pathname: "/post/[id]", params: { id: item.id } });
    else router.push({ pathname: "/shots", params: { start: item.id } });
  };
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${item.caption || (item.kind === "shot" ? "Shot" : "Post")}${selecting ? (selected ? ", selected" : ", not selected") : ""}`}
      onPress={open}
      onLongPress={() => {
        if (!selecting) onToggle();
      }}
      style={[styles.tile, { width: size, height: size }]}
    >
      <View style={[styles.fill, selected && styles.shrunk]}>
        {item.thumb ? (
          <Image source={{ uri: item.kind === "post" ? postThumbUrl(item.thumb) : item.thumb }} style={styles.fill} contentFit="cover" />
        ) : item.video ? null : (
          <View style={styles.words}>
            <Text style={styles.wordsText}>{item.caption?.slice(0, 60) ?? "Post"}</Text>
          </View>
        )}
      </View>
      {(item.kind === "shot" || item.multi) && (
        <View style={styles.mark} pointerEvents="none">
          {item.kind === "shot" ? <Play size={14} color="#ffffff" fill="#ffffff" /> : <Copy size={14} strokeWidth={2.4} color="#ffffff" />}
        </View>
      )}
      {selecting && (
        <View style={[styles.check, selected ? styles.checkOn : styles.checkOff]}>
          {selected && <Check size={13} strokeWidth={3.2} color={palette.accentInk} />}
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 4, paddingHorizontal: 4 },
  tile: { borderRadius: 10, overflow: "hidden", backgroundColor: palette.surface },
  fill: { width: "100%", height: "100%", overflow: "hidden" },
  shrunk: { transform: [{ scale: 0.88 }], borderRadius: 8 },
  words: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
  wordsText: { color: palette.muted, fontFamily: family.normal, fontSize: 11, lineHeight: 13, textAlign: "center" },
  mark: { position: "absolute", right: 6, top: 6 },
  check: { position: "absolute", left: 6, top: 6, width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  checkOn: { backgroundColor: palette.accent },
  checkOff: { backgroundColor: "rgba(0, 0, 0, 0.35)", borderWidth: 2, borderColor: "rgba(255, 255, 255, 0.8)" },
});
