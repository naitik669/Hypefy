import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Animated, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from "react-native";
import { Check, Eye, EyeOff } from "lucide-react-native";
import { family } from "@/theme";

/**
 * The text fields of sign-up and sign-in, as the web's flow/Field.tsx and
 * flow.css: the label rests inside at reading size and floats up once the
 * field is in use, and the field turns white while it is being typed in.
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
};

export type FieldProps = Common &
  Omit<TextInputProps, "value" | "onChange" | "placeholder" | "style"> & {
    /** Typed in front of the value and not part of it, like the @ of a username. */
    prefix?: string;
    /** A password: hidden, with a button that shows it. */
    secret?: boolean;
    /** A code: the digits large and spaced out. */
    code?: boolean;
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

function Note({ error, note }: { error?: string | null; note?: string | null }) {
  const words = error || note;
  if (!words) return null;
  return (
    <Text accessibilityLiveRegion="polite" style={[styles.note, !!error && styles.noteBad]}>
      {words}
    </Text>
  );
}

/** One text field. */
export function Field({ label, value, onChange, placeholder, error, note, ok, prefix = "", secret, code, onFocus, onBlur, ...input }: FieldProps) {
  const [using, setUsing] = useState(false);
  const [shown, setShown] = useState(false);
  const ref = useRef<ComponentRef<typeof TextInput>>(null);
  const bad = !!error && !using;
  return (
    <View style={styles.field}>
      <Pressable accessible={false} onPress={() => ref.current?.focus()} style={[styles.box, code && styles.code, using && styles.using, bad && styles.bad]}>
        <View style={styles.text}>
          <Label text={label} up={using || !!value} colour={using ? "#5c5c5c" : bad ? "#fca5a5" : "#b4b4b4"} restY={code ? 16 : undefined} />
          <TextInput
            {...input}
            ref={ref}
            accessibilityLabel={label}
            secureTextEntry={secret && !shown}
            placeholder={using ? placeholder : undefined}
            placeholderTextColor="#737373"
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
            cursorColor="#0a0a0a"
            selectionColor="#a3e635"
            style={[styles.input, code && styles.codeInput, using && styles.inputUsing]}
          />
        </View>
        {ok && !error && !using && <Check size={22} strokeWidth={3} color="#a3e635" accessibilityLabel="Looks good" />}
        {secret && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={shown ? "Hide password" : "Show password"}
            onPress={() => setShown((v) => !v)}
            style={styles.eye}
          >
            {shown ? <EyeOff size={20} color={using ? "#5c5c5c" : "#b4b4b4"} /> : <Eye size={20} color={using ? "#5c5c5c" : "#b4b4b4"} />}
          </Pressable>
        )}
      </Pressable>
      <Note error={error} note={note} />
    </View>
  );
}

/** A few lines of text, with how many characters are left. */
export function LongField({ label, value, onChange, placeholder, max }: Common & { max: number }) {
  const [using, setUsing] = useState(false);
  return (
    <View style={[styles.box, styles.long, using && styles.using]}>
      <View style={styles.text}>
        <Label text={label} up={using || !!value} colour={using ? "#5c5c5c" : "#b4b4b4"} restY={5} />
        <Text style={[styles.count, using && styles.countUsing]}>{max - value.length} left</Text>
        <TextInput
          accessibilityLabel={label}
          multiline
          maxLength={max}
          placeholder={using ? placeholder : undefined}
          placeholderTextColor="#737373"
          value={value}
          onChangeText={(t) => onChange(t.slice(0, max))}
          onFocus={() => setUsing(true)}
          onBlur={() => setUsing(false)}
          cursorColor="#0a0a0a"
          selectionColor="#a3e635"
          style={[styles.input, styles.longInput, using && styles.inputUsing]}
        />
      </View>
    </View>
  );
}

/** The same box as a button, for a value picked in a sheet. */
export function ChoiceField({ label, value, icon, onPress }: { label: string; value: string; icon?: ReactNode; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={value ? `${label}, ${value}` : label} onPress={onPress} style={styles.box}>
      <View style={styles.text}>
        <Label text={label} up={!!value} colour="#b4b4b4" />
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
    paddingHorizontal: 16,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#343434",
    backgroundColor: "#1c1c1c",
  },
  using: { backgroundColor: "#ffffff", borderColor: "#ffffff", transform: [{ scale: 1.02 }] },
  bad: { backgroundColor: "#2b1717", borderColor: "#f87171", borderWidth: 2, paddingHorizontal: 15 },
  text: { flex: 1, minWidth: 0, height: "100%" },
  label: { position: "absolute", left: 0, top: 10, fontFamily: family.semibold, fontSize: 13, lineHeight: 18 },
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
  code: { height: 72 },
  codeInput: { paddingTop: 24, fontFamily: family.extrabold, fontSize: 26, letterSpacing: 2.6 },
  inputUsing: { color: "#0a0a0a" },
  choice: { paddingTop: 30, textAlignVertical: "top" },
  long: { height: 102 },
  longInput: { paddingTop: 32, lineHeight: 23, textAlignVertical: "top" },
  count: { position: "absolute", right: 0, top: 10, color: "#b4b4b4", fontFamily: family.semibold, fontSize: 13, lineHeight: 18 },
  countUsing: { color: "#5c5c5c" },
  eye: { width: 44, height: 44, marginRight: -8, alignItems: "center", justifyContent: "center" },
  note: { paddingTop: 7, color: "#b4b4b4", fontFamily: family.semibold, fontSize: 14, lineHeight: 19 },
  noteBad: { color: "#fca5a5" },
});
