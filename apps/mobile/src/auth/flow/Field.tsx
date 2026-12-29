import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Animated, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from "react-native";
import { Check, Eye, EyeOff, X } from "lucide-react-native";
import { family } from "@/theme";

/**
 * The text fields of sign-up and sign-in, as the web's flow/Field.tsx and
 * flow.css: the label rests inside at reading size and floats up once the
 * field is in use. Dim glass while empty, a white outline while in use,
 * brighter glass once filled.
 *
 * One thing is missing because the platform has no equivalent: the web's
 * lime caret on a dark field that is not in use never shows here, since a
 * phone only draws a caret while typing.
 */

type Common = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Shown only while the field is empty and in use: the label stands in for it before that. */
  placeholder?: string;
  /** What is wrong, in words. Turns the field red. */
  error?: string | null;
  /** A quiet line under the field when nothing is wrong. */
  note?: string | null;
  /** The value is good: a lime tick. */
  ok?: boolean;
  /** The quiet line is a rule that has now been met: lime, with a tick. */
  met?: boolean;
};

export type FieldProps = Common &
  Omit<TextInputProps, "value" | "onChange" | "placeholder" | "style"> & {
    /** Typed in front of the value and not part of it, like the @ of a username. */
    prefix?: string;
    /** A password: hidden, with a button that shows it. */
    secret?: boolean;
  };

/** The resting label's size and place against the floated one's. */
const REST = { scale: 1.3, y: 12 };

/** The label, moving between its two places. */
function Label({ text, up, colour, restY = REST.y }: { text: string; up: boolean; colour: string; restY?: number }) {
  const [at] = useState(() => new Animated.Value(up ? 1 : 0));
  useEffect(() => {
    const move = Animated.timing(at, { toValue: up ? 1 : 0, duration: 180, useNativeDriver: true });
    move.start();
    return () => move.stop();
  }, [at, up]);
  return (
    <Animated.Text
      // The input carries the same words as its accessibility label.
      importantForAccessibility="no"
      accessibilityElementsHidden
      numberOfLines={1}
      style={[
        styles.label,
        {
          color: colour,
          transformOrigin: "left top",
          transform: [
            { translateY: at.interpolate({ inputRange: [0, 1], outputRange: [restY, 0] }) },
            { scale: at.interpolate({ inputRange: [0, 1], outputRange: [REST.scale, 1] }) },
          ],
        },
      ]}
    >
      {text}
    </Animated.Text>
  );
}

function Note({ error, note, met }: { error?: string | null; note?: string | null; met?: boolean }) {
  const words = error || note;
  if (!words) return null;
  const good = met && !error;
  return (
    <View style={styles.noteRow}>
      {good && <Check size={16} strokeWidth={3} color="#a3e635" />}
      <Text accessibilityLiveRegion="polite" style={[styles.note, !!error && styles.noteBad, good && styles.noteMet]}>
        {words}
      </Text>
    </View>
  );
}

/** One text field. */
export function Field({ label, value, onChange, placeholder, error, note, ok, met, prefix = "", secret, onFocus, onBlur, ...input }: FieldProps) {
  const [using, setUsing] = useState(false);
  const [shown, setShown] = useState(false);
  const ref = useRef<ComponentRef<typeof TextInput>>(null);
  const bad = !!error && !using;
  return (
    <View style={styles.field}>
      <Pressable accessible={false} onPress={() => ref.current?.focus()} style={[styles.box, !!value && styles.filled, using && styles.using, bad && styles.bad]}>
        <View style={styles.text}>
          <Label text={label} up={using || !!value} colour={bad ? "#fca5a5" : value ? "#e0e0e0" : "#b4b4b4"} />
          <TextInput
            {...input}
            ref={ref}
            accessibilityLabel={label}
            secureTextEntry={secret && !shown}
            placeholder={using ? placeholder : undefined}
            placeholderTextColor="#a0a0a0"
            value={value ? prefix + value : ""}
            onChangeText={(t) => onChange(t.startsWith(prefix) ? t.slice(prefix.length) : t)}
            onFocus={(e) => {
              setUsing(true);
              onFocus?.(e);
            }}
            onBlur={(e) => {
              setUsing(false);
              onBlur?.(e);
            }}
            cursorColor="#a3e635"
            selectionColor="#a3e635"
            style={styles.input}
          />
        </View>
        {ok && !error && <Check size={22} strokeWidth={3} color="#a3e635" accessibilityLabel="Looks good" />}
        {!!error && !!value && !secret && <X size={22} strokeWidth={3} color="#fca5a5" />}
        {secret && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={shown ? "Hide password" : "Show password"}
            onPress={() => setShown((v) => !v)}
            style={styles.eye}
          >
            {shown ? <EyeOff size={20} color={value ? "#e0e0e0" : "#b4b4b4"} /> : <Eye size={20} color={value ? "#e0e0e0" : "#b4b4b4"} />}
          </Pressable>
        )}
      </Pressable>
      <Note error={error} note={note} met={met} />
    </View>
  );
}

/** A few lines of text, with how many characters are left. */
export function LongField({ label, value, onChange, placeholder, max, autoFocus }: Common & { max: number; autoFocus?: boolean }) {
  const [using, setUsing] = useState(false);
  return (
    <View style={[styles.box, styles.long, !!value && styles.filled, using && styles.using]}>
      <View style={styles.text}>
        <Label text={label} up={using || !!value} colour={value ? "#e0e0e0" : "#b4b4b4"} restY={5} />
        <Text style={styles.count}>{max - value.length} left</Text>
        <TextInput
          accessibilityLabel={label}
          multiline
          autoFocus={autoFocus}
          maxLength={max}
          placeholder={using ? placeholder : undefined}
          placeholderTextColor="#a0a0a0"
          value={value}
          onChangeText={(t) => onChange(t.slice(0, max))}
          onFocus={() => setUsing(true)}
          onBlur={() => setUsing(false)}
          cursorColor="#a3e635"
          selectionColor="#a3e635"
          style={[styles.input, styles.longInput]}
        />
      </View>
    </View>
  );
}

/** The same box as a button, for a value picked in a sheet. */
export function ChoiceField({ label, value, icon, onPress }: { label: string; value: string; icon?: ReactNode; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={value ? `${label}, ${value}` : label} onPress={onPress} style={[styles.box, !!value && styles.filled]}>
      <View style={styles.text}>
        <Label text={label} up={!!value} colour={value ? "#e0e0e0" : "#b4b4b4"} />
        <Text numberOfLines={1} style={[styles.input, styles.choice]}>
          {value}
        </Text>
      </View>
      {icon}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  field: { minWidth: 0 },
  box: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    height: 64,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 2,
    borderColor: "transparent",
    backgroundColor: "rgba(255,255,255,0.12)",
  },
  filled: { backgroundColor: "rgba(255,255,255,0.24)" },
  using: { borderColor: "#ffffff" },
  bad: { backgroundColor: "#2b1717", borderColor: "#f87171" },
  text: { flex: 1, minWidth: 0, height: "100%" },
  label: { position: "absolute", left: 0, top: 9, fontFamily: family.semibold, fontSize: 13, lineHeight: 18 },
  input: {
    flex: 1,
    margin: 0,
    paddingTop: 20,
    paddingBottom: 0,
    paddingHorizontal: 0,
    color: "#ffffff",
    fontFamily: family.bold,
    fontSize: 17,
    includeFontPadding: false,
    textAlignVertical: "center",
  },
  choice: { paddingTop: 30, textAlignVertical: "top" },
  long: { height: 102 },
  longInput: { paddingTop: 32, lineHeight: 23, textAlignVertical: "top" },
  count: { position: "absolute", right: 0, top: 9, color: "#cfcfcf", fontFamily: family.semibold, fontSize: 13, lineHeight: 18 },
  eye: { width: 44, height: 44, marginRight: -8, alignItems: "center", justifyContent: "center" },
  noteRow: { flexDirection: "row", alignItems: "center", gap: 6, paddingTop: 7 },
  noteMet: { color: "#a3e635" },
  note: { flexShrink: 1, color: "#b4b4b4", fontFamily: family.semibold, fontSize: 14, lineHeight: 19 },
  noteBad: { color: "#fca5a5" },
});
