import { useRef, useState, type ComponentRef } from "react";
import { Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Check, ChevronDown, X } from "lucide-react-native";
import { matchOptions, togglePick } from "@hypefy/core/signup-flow";
import { palette, family } from "@/theme";

/**
 * A dropdown you can type into (the web's flow/PickField.tsx): what is picked
 * sits in the box, the list opens under it. `max` of 1 closes on a pick.
 */
export function PickField({
  label,
  options,
  picked,
  onChange,
  max = Infinity,
  open,
  onOpen,
}: {
  label: string;
  options: readonly string[];
  picked: string[];
  onChange: (picked: string[]) => void;
  max?: number;
  open: boolean;
  onOpen: (open: boolean) => void;
}) {
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const [typed, setTyped] = useState("");
  const [using, setUsing] = useState(false);
  const one = max === 1;
  const full = !one && picked.length >= max;
  const rows = matchOptions(options, typed);

  function close() {
    setTyped("");
    Keyboard.dismiss();
    onOpen(false);
  }
  function tap(option: string) {
    const next = togglePick(picked, option, max);
    onChange(next);
    setTyped("");
    if (one && next.length) close();
  }

  const count = one ? "" : Number.isFinite(max) ? `${picked.length} of ${max}` : picked.length ? `${picked.length} picked` : "";
  const hint = full ? "Remove one to swap" : one && picked.length ? "Change" : open ? "Type to search" : one ? "Pick one" : "Search or pick";
  const quiet = using ? "#5c5c5c" : "#b4b4b4";

  return (
    <View>
      <Pressable
        accessible={false}
        onPress={() => {
          onOpen(true);
          input.current?.focus();
        }}
        style={[styles.box, using && styles.using]}
      >
        <View style={styles.text}>
          <View style={styles.head}>
            <Text style={[styles.label, { color: quiet }]}>{label}</Text>
            <Text style={[styles.label, { color: quiet }]}>{count}</Text>
          </View>
          {picked.length > 0 && (
            <View style={styles.chips}>
              {picked.map((p) => (
                <Pressable key={p} accessibilityRole="button" accessibilityLabel={`Remove ${p}`} onPress={() => onChange(togglePick(picked, p, max))} style={styles.chip}>
                  <Text style={styles.chipText}>{p}</Text>
                  <X size={14} strokeWidth={3} color={palette.accentInk} />
                </Pressable>
              ))}
            </View>
          )}
          <TextInput
            ref={input}
            accessibilityLabel={label}
            accessibilityState={{ expanded: open }}
            autoCorrect={false}
            returnKeyType="done"
            placeholder={hint}
            placeholderTextColor={using ? "#6b6b6b" : "#a0a0a0"}
            value={typed}
            onFocus={() => {
              setUsing(true);
              onOpen(true);
            }}
            onBlur={() => setUsing(false)}
            onChangeText={(t) => {
              setTyped(t);
              onOpen(true);
            }}
            // Done takes the only row left, and otherwise nothing.
            onSubmitEditing={() => {
              if (typed && rows.length === 1) tap(rows[0]);
            }}
            submitBehavior="submit"
            cursorColor="#0a0a0a"
            selectionColor="#a3e635"
            style={[styles.input, using && styles.inputUsing]}
          />
        </View>
        {open ? (
          <Pressable accessibilityRole="button" onPress={close} style={styles.done}>
            <Text style={[styles.doneText, using && styles.inputUsing]}>Done</Text>
          </Pressable>
        ) : (
          <View style={styles.chevron}>
            <ChevronDown size={22} color="#b4b4b4" />
          </View>
        )}
      </Pressable>
      {open && (
        // Scrolls inside the page's own scroll view, which Android only
        // allows when asked.
        <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={styles.list} contentContainerStyle={styles.listInner}>
          {rows.map((o) => {
            const on = picked.includes(o);
            const off = full && !on;
            return (
              <Pressable
                key={o}
                accessibilityRole="button"
                accessibilityState={{ selected: on, disabled: off }}
                disabled={off}
                onPress={() => tap(o)}
                style={({ pressed }) => [styles.row, (on || pressed) && styles.rowOn]}
              >
                <Text style={[styles.rowText, off && styles.rowOff]}>{o}</Text>
                {on && <Check size={21} strokeWidth={3} color={palette.accent} />}
              </Pressable>
            );
          })}
          {rows.length === 0 && <Text style={styles.none}>Nothing matches. Try a shorter word.</Text>}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#343434",
    backgroundColor: "#1c1c1c",
    paddingVertical: 9,
    paddingLeft: 15,
    paddingRight: 7,
  },
  using: { backgroundColor: "#ffffff", borderColor: "#ffffff" },
  text: { flex: 1, minWidth: 0, gap: 8 },
  head: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  label: { fontFamily: family.semibold, fontSize: 13, lineHeight: 18 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { height: 36, flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 12, backgroundColor: palette.accent, paddingLeft: 12, paddingRight: 8 },
  chipText: { color: palette.accentInk, fontFamily: family.bold, fontSize: 14 },
  input: { height: 22, margin: 0, padding: 0, color: "#ffffff", fontFamily: family.bold, fontSize: 17, includeFontPadding: false },
  inputUsing: { color: "#0a0a0a" },
  done: { height: 44, justifyContent: "center", paddingHorizontal: 8 },
  doneText: { color: palette.foreground, fontFamily: family.bold, fontSize: 14 },
  chevron: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  list: { marginTop: 8, maxHeight: 252, borderRadius: 18, borderWidth: 1, borderColor: "#343434", backgroundColor: "#1c1c1c" },
  listInner: { padding: 5 },
  row: { height: 48, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderRadius: 13, paddingHorizontal: 12 },
  rowOn: { backgroundColor: "#262626" },
  rowText: { color: palette.foreground, fontFamily: family.bold, fontSize: 16 },
  rowOff: { color: "#8f8f8f" },
  none: { paddingHorizontal: 12, paddingVertical: 14, color: "#b4b4b4", fontFamily: family.normal, fontSize: 15 },
});
