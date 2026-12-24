import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Delete } from "lucide-react-native";
import { PIN_LENGTH, padFor } from "@hypefy/core/chat-lock";
import { family, palette, type } from "@/theme";
import { canEnter, pressDigit } from "./pin";

/**
 * A keypad for the chat PIN: the web's PinPad (src/components/vault/PinPad.tsx),
 * plain or cut into the Vault's strongbox. `onSubmit` says whether the PIN
 * was accepted, and a refusal clears the pad.
 *
 * Not here: typing from a keyboard, which the web has for laptops.
 */
export function PinPad({
  onSubmit,
  error,
  disabled = false,
  look = "plain",
  hint,
  length = PIN_LENGTH,
}: {
  onSubmit: (pin: string) => Promise<boolean>;
  error?: string | null;
  disabled?: boolean;
  look?: "plain" | "case";
  hint?: string;
  /** How many digits the PIN has; null for an older one of unknown length. */
  length?: number | null;
}) {
  const pad = padFor(length);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const off = busy || disabled;
  const inCase = look === "case";

  async function submit(value: string) {
    setBusy(true);
    const ok = await onSubmit(value).catch(() => false);
    setBusy(false);
    if (!ok) setPin("");
  }

  function press(digit: string) {
    if (off) return;
    const next = pressDigit(pin, digit, length);
    setPin(next.pin);
    if (next.send) void submit(next.pin);
  }

  const dots = Array.from({ length: pad.places }, (_, i) => (
    <View
      key={i}
      style={[styles.dot, { backgroundColor: i < pin.length ? palette.accent : inCase ? "#2a2a2a" : palette.surface }]}
    />
  ));

  const key = (pressed: boolean, dim: boolean) => [
    styles.key,
    inCase ? styles.keyCase : styles.keyPlain,
    pressed && !dim && styles.pressed,
    dim && styles.off,
  ];
  const digit = (d: string) => (
    <Pressable
      key={d}
      accessibilityRole="button"
      accessibilityLabel={d}
      disabled={off}
      onPress={() => press(d)}
      style={({ pressed }) => key(pressed, off)}
    >
      <Text style={inCase ? styles.digitCase : styles.digitPlain}>{d}</Text>
    </Pressable>
  );
  const enterOff = off || !canEnter(pin, length);

  return (
    <View style={[styles.pad, { gap: inCase ? 12 : 20 }]}>
      <View accessible accessibilityLabel={`${pin.length} digits entered`} style={[styles.dots, inCase && styles.display]}>
        {dots}
      </View>
      <Text
        accessibilityLiveRegion="polite"
        numberOfLines={2}
        style={[styles.line, { color: error || !inCase ? palette.danger : "#666" }]}
      >
        {error ?? hint ?? ""}
      </Text>
      <View style={[styles.keys, { gap: inCase ? 10 : 12 }, !inCase && styles.keysPlain]}>
        {[["1", "2", "3"], ["4", "5", "6"], ["7", "8", "9"]].map((line) => (
          <View key={line[0]} style={[styles.row, { gap: inCase ? 10 : 12 }]}>
            {line.map(digit)}
          </View>
        ))}
        <View style={[styles.row, { gap: inCase ? 10 : 12 }]}>
          {pad.enter ? (
            <Pressable
              accessibilityRole="button"
              disabled={enterOff}
              onPress={() => void submit(pin)}
              style={({ pressed }) => key(pressed, enterOff)}
            >
              <Text style={inCase ? styles.smallCase : styles.smallPlain}>Enter</Text>
            </Pressable>
          ) : (
            <View style={styles.blank} />
          )}
          {digit("0")}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Delete"
            disabled={busy}
            onPress={() => setPin((p) => p.slice(0, -1))}
            style={({ pressed }) => key(pressed, busy)}
          >
            <Delete size={20} color={inCase ? "#777" : palette.muted} />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  pad: { width: "100%", alignItems: "center" },
  dots: { height: 24, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 12 },
  // h-11 rounded-xl border-[2.5px]: a dark slot in the steel.
  display: {
    width: "100%",
    height: 44,
    borderRadius: 12,
    borderWidth: 2.5,
    borderColor: "#333",
    backgroundColor: "#141414",
  },
  dot: { width: 10, height: 10, borderRadius: 5 },
  // h-4: held open when empty, so the keys do not move when an error comes.
  line: { minHeight: 16, textAlign: "center", fontFamily: family.semibold, fontSize: type.xs, lineHeight: 16 },
  keys: { width: "100%" },
  keysPlain: { maxWidth: 260 },
  row: { flexDirection: "row" },
  key: { flex: 1, alignItems: "center", justifyContent: "center" },
  keyPlain: { height: 56, borderRadius: 16, backgroundColor: palette.surface },
  keyCase: { height: 48, borderRadius: 12, borderWidth: 2.5, borderColor: "#333", backgroundColor: "#1c1c1c" },
  blank: { flex: 1 },
  pressed: { transform: [{ scale: 0.95 }] },
  off: { opacity: 0.4 },
  digitPlain: { color: palette.foreground, fontFamily: family.semibold, fontSize: 20 },
  digitCase: { color: "#d4d4d4", fontFamily: family.bold, fontSize: 18 },
  smallPlain: { color: palette.muted, fontFamily: family.bold, fontSize: type.xs },
  smallCase: { color: "#777", fontFamily: family.bold, fontSize: 11 },
});
