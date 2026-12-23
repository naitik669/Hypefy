import { StyleSheet, Text, TextInput, View } from "react-native";
import { cleanCode, codeBoxes } from "@hypefy/core/signup-flow";
import { family, palette } from "@/theme";

/** A code, a box for each digit: the web's flow/CodeBoxes.tsx. */
export function CodeBoxes({
  label,
  value,
  onChange,
  onSubmit,
  bad,
}: {
  label: string;
  value: string;
  onChange: (code: string) => void;
  onSubmit: () => void;
  bad?: boolean;
}) {
  return (
    <View style={styles.boxes}>
      {codeBoxes(value).map((digit, i) => (
        <View key={i} style={[styles.box, i === value.length && styles.next, bad && styles.bad]}>
          <Text style={styles.digit}>{digit}</Text>
        </View>
      ))}
      {/* One real field over the boxes, so pasting and the keyboard's own
          code suggestion both work. */}
      <TextInput
        accessibilityLabel={label}
        autoFocus
        keyboardType="number-pad"
        autoComplete="one-time-code"
        textContentType="oneTimeCode"
        caretHidden
        value={value}
        onChangeText={(t) => onChange(cleanCode(t))}
        onSubmitEditing={onSubmit}
        style={styles.field}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  boxes: { flexDirection: "row", gap: 8 },
  box: { flex: 1, height: 64, alignItems: "center", justifyContent: "center", borderRadius: 16, borderWidth: 2, borderColor: "#1a1a1a", backgroundColor: "#1a1a1a" },
  next: { borderColor: "#ffffff" },
  bad: { borderColor: "#f87171" },
  digit: { color: palette.foreground, fontFamily: family.extrabold, fontSize: 28 },
  field: { ...StyleSheet.absoluteFill, opacity: 0 },
});
