import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { cleanCode, codeBoxes, NOTHING_TO_PASTE, pastedCode } from "@hypefy/core/signup-flow";
import { family } from "@/theme";

/** A code, a flat grey box for each digit: the web's flow/CodeBoxes.tsx. */
export function CodeBoxes({
  label,
  value,
  onChange,
  onEnter,
  error,
  autoFocus = true,
  aside,
  done,
}: {
  label: string;
  value: string;
  onChange: (code: string) => void;
  onEnter: () => void;
  error?: string | null;
  autoFocus?: boolean;
  /** The code was right: nothing left to paste or send. */
  done?: boolean;
  /** Shown across from "Paste code", where the page's own title already says what the code is. */
  aside?: ReactNode;
}) {
  const [hint, setHint] = useState<string | null>(null);
  const cells = codeBoxes(value);

  const change = (next: string) => {
    setHint(null);
    onChange(next);
  };

  const paste = async () => {
    const code = pastedCode(await Clipboard.getStringAsync().catch(() => ""));
    if (code) change(code);
    else setHint(NOTHING_TO_PASTE);
  };

  return (
    <View>
      {!aside && (
        <Text accessibilityElementsHidden importantForAccessibility="no" style={styles.label}>
          {label}
        </Text>
      )}
      <View style={styles.row}>
        {cells.map((digit, i) => (
          <View
            key={i}
            style={[styles.box, i === value.length && styles.next, !!error && styles.bad]}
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
          onChangeText={(t) => change(cleanCode(t))}
          onSubmitEditing={onEnter}
          style={styles.field}
        />
      </View>
      {!!error && (
        <Text accessibilityLiveRegion="polite" style={styles.error}>
          {error}
        </Text>
      )}
      {!!hint && !error && (
        <Text accessibilityLiveRegion="polite" style={styles.hint}>
          {hint}
        </Text>
      )}
      <View style={styles.tools}>
        {!done && (
          <Pressable accessibilityRole="button" onPress={() => void paste()} style={styles.paste}>
            <Text style={styles.pasteText}>Paste code</Text>
          </Pressable>
        )}
        {!done && aside}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  tools: { minHeight: 54, paddingTop: 10, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  paste: { height: 44, paddingHorizontal: 16, justifyContent: "center", borderRadius: 13, backgroundColor: "#1e1e1e" },
  pasteText: { color: "#ffffff", fontFamily: family.semibold, fontSize: 14 },
  label: { paddingBottom: 8, color: "#e0e0e0", fontFamily: family.semibold, fontSize: 13, lineHeight: 18 },
  row: { flexDirection: "row", gap: 8 },
  box: {
    flex: 1,
    height: 64,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 16,
    borderWidth: 2,
    borderColor: "transparent",
    backgroundColor: "#272727",
  },
  next: { borderColor: "#ffffff" },
  bad: { borderColor: "#f87171" },
  digit: { color: "#ffffff", fontFamily: family.extrabold, fontSize: 26 },
  field: { ...StyleSheet.absoluteFill, padding: 0, color: "transparent", backgroundColor: "transparent", fontSize: 26 },
  error: { paddingTop: 7, color: "#fca5a5", fontFamily: family.semibold, fontSize: 14, lineHeight: 19 },
  hint: { paddingTop: 7, color: "#d4d4d4", fontFamily: family.semibold, fontSize: 14, lineHeight: 19 },
});
