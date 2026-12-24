import { StyleSheet, Text, TextInput, View } from "react-native";
import { cleanCode, codeBoxes } from "@hypefy/core/signup-flow";
import { family } from "@/theme";

/** A code, a glass box for each digit: the web's flow/CodeBoxes.tsx. */
export function CodeBoxes({
  label,
  hideLabel,
  value,
  onChange,
  onEnter,
  boxes = 8,
  error,
  autoFocus = true,
}: {
  label: string;
  /** Where the page's own heading already says what to type. */
  hideLabel?: boolean;
  value: string;
  onChange: (code: string) => void;
  onEnter: () => void;
  /** Six for an authenticator app, eight for an email. */
  boxes?: 6 | 8;
  error?: string | null;
  autoFocus?: boolean;
}) {
  return (
    <View>
      {!hideLabel && (
        <Text accessibilityElementsHidden importantForAccessibility="no" style={styles.label}>
          {label}
        </Text>
      )}
      <View style={styles.row}>
        {codeBoxes(value, boxes).map((digit, i) => (
          <View
            key={i}
            style={[styles.box, !!digit && styles.filled, i === boxes / 2 && styles.half, i === value.length && styles.next, !!error && styles.bad]}
          >
            <Text style={styles.digit}>{digit}</Text>
          </View>
        ))}
        {/* One real field over the boxes, so pasting and the keyboard's own
            code suggestion both work. Its text and caret are see-through
            rather than off: Android offers no "Paste" on a field whose caret
            is hidden (caretHidden), or that is itself invisible. */}
        <TextInput
          accessibilityLabel={label}
          autoFocus={autoFocus}
          keyboardType="number-pad"
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          cursorColor="transparent"
          selectionColor="transparent"
          underlineColorAndroid="transparent"
          value={value}
          onChangeText={(t) => onChange(cleanCode(t, boxes))}
          onSubmitEditing={onEnter}
          style={styles.field}
        />
      </View>
      {!!error && (
        <Text accessibilityLiveRegion="polite" style={styles.error}>
          {error}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  label: { marginBottom: 8, color: "#e0e0e0", fontFamily: family.semibold, fontSize: 13, lineHeight: 18 },
  row: { flexDirection: "row", gap: 6 },
  box: {
    flex: 1,
    height: 60,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    borderWidth: 2,
    borderColor: "transparent",
    backgroundColor: "rgba(255,255,255,0.12)",
  },
  filled: { backgroundColor: "rgba(255,255,255,0.24)" },
  half: { marginLeft: 6 },
  next: { borderColor: "#ffffff" },
  bad: { borderColor: "#f87171" },
  digit: { color: "#ffffff", fontFamily: family.extrabold, fontSize: 26 },
  field: { ...StyleSheet.absoluteFill, padding: 0, color: "transparent", backgroundColor: "transparent", fontSize: 26 },
  error: { paddingTop: 7, color: "#fca5a5", fontFamily: family.semibold, fontSize: 14, lineHeight: 19 },
});
