import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { chipsToShow, togglePick } from "@hypefy/core/signup-flow";
import { palette, family } from "@/theme";

/** A question answered by tapping: a few chips, and "See all" for the rest. The web's flow/Chips.tsx. */
export function Chips({
  label,
  note,
  options,
  first = options,
  picked,
  onChange,
  max = Infinity,
}: {
  label: string;
  /** Beside the label. Where a few can be picked it is how many have been. */
  note?: string;
  options: readonly string[];
  /** The ones to open with. Left out, it is all of them. */
  first?: readonly string[];
  picked: string[];
  onChange: (next: string[]) => void;
  max?: number;
}) {
  const [all, setAll] = useState(first.length === options.length);
  const full = max > 1 && picked.length >= max;
  return (
    <View accessibilityLabel={label}>
      <View style={styles.head}>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.note}>{note ?? `${picked.length} of ${max}`}</Text>
      </View>
      <View style={styles.row}>
        {chipsToShow(options, first, picked, all).map((o) => {
          const on = picked.includes(o);
          const off = full && !on;
          return (
            <Pressable
              key={o}
              accessibilityRole="button"
              accessibilityState={{ selected: on, disabled: off }}
              disabled={off}
              onPress={() => onChange(togglePick(picked, o, max))}
              style={({ pressed }) => [styles.chip, on && styles.on, pressed && styles.pressed]}
            >
              <Text style={[styles.text, on && styles.textOn, off && styles.textOff]}>{o}</Text>
            </Pressable>
          );
        })}
        {!all && (
          <Pressable accessibilityRole="button" onPress={() => setAll(true)} style={({ pressed }) => [styles.chip, pressed && styles.pressed]}>
            <Text style={styles.text}>See all</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 12, marginBottom: 10 },
  label: { color: palette.foreground, fontFamily: family.bold, fontSize: 16 },
  note: { color: "#b4b4b4", fontFamily: family.semibold, fontSize: 13 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { height: 46, justifyContent: "center", borderRadius: 15, backgroundColor: "#272727", paddingHorizontal: 16 },
  on: { backgroundColor: palette.accent },
  pressed: { transform: [{ scale: 0.97 }] },
  text: { color: palette.foreground, fontFamily: family.bold, fontSize: 15 },
  textOn: { color: palette.accentInk },
  textOff: { color: "#8f8f8f" },
});
