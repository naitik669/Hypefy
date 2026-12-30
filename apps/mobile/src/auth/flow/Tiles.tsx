import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Check } from "lucide-react-native";
import type { INTERESTS } from "@hypefy/core/profile";
import { chipsToShow, togglePick } from "@hypefy/core/signup-flow";
import { INTEREST_COLORS } from "@hypefy/core/signup-looks";
import { INTEREST_ICONS } from "@/onboarding/signup-icons";
import { palette, family } from "@/theme";

type Interest = (typeof INTERESTS)[number];

/** Interests as tiles, each filling with its own colour when picked. The web's flow/Tiles.tsx. */
export function Tiles({
  label,
  note,
  options,
  first,
  picked,
  onChange,
}: {
  label: string;
  note: string;
  options: readonly Interest[];
  /** The ones to open with. */
  first: readonly Interest[];
  picked: string[];
  onChange: (next: string[]) => void;
}) {
  const [all, setAll] = useState(false);
  const shown = chipsToShow(options, first, picked, all) as Interest[];
  // Rows of three, because a share of the width cannot allow for the gaps here.
  const rows = Array.from({ length: Math.ceil(shown.length / 3) }, (_, i) => shown.slice(i * 3, i * 3 + 3));
  return (
    <View accessibilityLabel={label}>
      <View style={styles.head}>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.note}>{note}</Text>
      </View>
      <View style={styles.grid}>
        {rows.map((row) => (
          <View key={row[0]} style={styles.row}>
            {row.map((o) => {
              const on = picked.includes(o);
              const Icon = INTEREST_ICONS[o];
              return (
                <Pressable
                  key={o}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  onPress={() => onChange(togglePick(picked, o, Infinity))}
                  style={({ pressed }) => [styles.tile, { backgroundColor: on ? INTEREST_COLORS[o] : "#1f1f1f" }, pressed && styles.pressed]}
                >
                  <Icon size={34} color={on ? "#0a0a0a" : INTEREST_COLORS[o]} />
                  <Text numberOfLines={1} style={[styles.text, on && styles.textOn]}>{o}</Text>
                  {on && (
                    <View style={styles.tick}>
                      <Check size={14} strokeWidth={3.4} color="#ffffff" />
                    </View>
                  )}
                </Pressable>
              );
            })}
            {Array.from({ length: 3 - row.length }, (_, i) => <View key={i} style={styles.gap} />)}
          </View>
        ))}
      </View>
      {!all && (
        <Pressable accessibilityRole="button" onPress={() => setAll(true)} style={styles.all}>
          <Text style={styles.allText}>See all {options.length}</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 12, marginBottom: 10 },
  label: { color: palette.foreground, fontFamily: family.bold, fontSize: 16 },
  note: { color: "#b4b4b4", fontFamily: family.semibold, fontSize: 13 },
  grid: { gap: 8 },
  row: { flexDirection: "row", gap: 8 },
  tile: { flex: 1, minWidth: 0, height: 96, justifyContent: "space-between", borderRadius: 20, paddingHorizontal: 12, paddingTop: 12, paddingBottom: 10 },
  // As much padding as a tile, or the tiles beside it come out wider.
  gap: { flex: 1, paddingHorizontal: 12 },
  pressed: { transform: [{ scale: 0.97 }] },
  text: { color: palette.foreground, fontFamily: family.extrabold, fontSize: 15 },
  textOn: { color: "#0a0a0a" },
  tick: { position: "absolute", right: 10, top: 10, width: 24, height: 24, alignItems: "center", justifyContent: "center", borderRadius: 9, backgroundColor: "#0a0a0a" },
  all: { alignSelf: "flex-start", height: 44, justifyContent: "center", marginTop: 2, marginBottom: -8 },
  allText: { color: palette.foreground, fontFamily: family.bold, fontSize: 14, textDecorationLine: "underline" },
});
