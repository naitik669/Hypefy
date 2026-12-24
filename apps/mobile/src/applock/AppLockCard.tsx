import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Lock, ShieldCheck } from "lucide-react-native";
import { Field } from "@/auth/flow/Field";
import { SectionLabel } from "@/settings/controls";
import type { NoticeKind } from "@/settings/notice";
import { supabase } from "@/supabase";
import { family, palette, type } from "@/theme";
import { PIN_MAX, PIN_MIN, clearAppPin, hasAppPin, pinStep, setAppPin, type Step } from "./lock";
import { appLock } from "./session";

/** Settings → Privacy → App lock: the web's AppLockSettings. The rules are in lock.ts. */
export function AppLockCard({ say }: { say: (text: string, kind?: NoticeKind) => void }) {
  const [has, setHas] = useState<boolean | null>(null);
  const [step, setStep] = useState<Step>("idle");
  const [pin, setPin] = useState("");
  const [first, setFirst] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    void hasAppPin(supabase as never).then(
      (yes) => live && setHas(yes),
      () => live && setHas(false),
    );
    return () => {
      live = false;
    };
  }, []);

  function reset() {
    setStep("idle");
    setPin("");
    setFirst("");
  }

  async function submit() {
    if (busy) return;
    const next = pinStep(step, first, pin);
    if (next.error) say(next.error, "error");
    if (!next.write) {
      if (next.step !== step) setPin("");
      setStep(next.step);
      setFirst(next.first);
      return;
    }
    const on = next.write === "set";
    setBusy(true);
    const problem = await (on ? setAppPin(supabase as never, pin) : clearAppPin(supabase as never, pin)).catch(
      () => "Couldn't change the PIN. Try again.",
    );
    setBusy(false);
    if (problem) {
      say(problem, "error");
      return;
    }
    appLock.changed(on);
    setHas(on);
    reset();
    say(on ? "App lock on" : "App lock off", "success");
  }

  if (has === null) return null;
  const short = busy || pin.length < PIN_MIN;

  return (
    <View>
      <SectionLabel gap={8}>App lock</SectionLabel>
      <View style={styles.card}>
        <View style={styles.top}>
          <View style={[styles.icon, has && styles.iconOn]}>
            {has ? <ShieldCheck size={19} color={palette.accent} /> : <Lock size={19} color={palette.muted} />}
          </View>
          <View style={styles.words}>
            <Text style={styles.title}>{has ? "PIN required to open Hypefy" : "No PIN set"}</Text>
            <Text style={styles.text}>
              Asks for a 4–6 digit PIN when you open the app, and again after it{"'"}s been in the background a while.
              This keeps someone holding your unlocked phone out — it is not encryption, and it doesn{"'"}t protect
              anything from us or from Hypefy{"'"}s servers.
            </Text>
          </View>
        </View>
        {step === "idle" ? (
          <View style={styles.row}>
            <Button lime onPress={() => setStep("set")}>
              {has ? "Change PIN" : "Set a PIN"}
            </Button>
            {has && <Button onPress={() => setStep("remove")}>Turn off</Button>}
          </View>
        ) : (
          <View style={styles.form}>
            <Field
              key={step}
              label={step === "set" ? "New PIN" : step === "confirm" ? "Confirm your new PIN" : "Enter your current PIN"}
              secureTextEntry
              keyboardType="number-pad"
              autoComplete="off"
              autoFocus
              maxLength={PIN_MAX}
              value={pin}
              onChange={(next) => setPin(next.replace(/\D/g, ""))}
              onSubmitEditing={() => void submit()}
            />
            <View style={styles.row}>
              <Button lime disabled={short} onPress={() => void submit()}>
                {step === "remove" ? "Turn off" : "Continue"}
              </Button>
              <Button onPress={reset}>Cancel</Button>
            </View>
          </View>
        )}
      </View>
    </View>
  );
}

function Button({ children, lime, disabled, onPress }: { children: string; lime?: boolean; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      hitSlop={4}
      onPress={onPress}
      style={({ pressed }) => [styles.button, lime ? styles.lime : styles.plain, pressed && styles.pressed, disabled && styles.off]}
    >
      <Text style={[styles.buttonText, { color: lime ? palette.accentInk : palette.muted }]}>{children}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 16, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface, padding: 16 },
  top: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  icon: { width: 40, height: 40, borderRadius: 20, backgroundColor: palette.elevated, alignItems: "center", justifyContent: "center" },
  iconOn: { backgroundColor: "rgba(163,230,53,0.15)" },
  words: { flex: 1, minWidth: 0 },
  title: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm },
  text: { marginTop: 2, color: palette.muted, fontFamily: family.normal, fontSize: type.xs, lineHeight: 19.5 },
  form: { marginTop: 12, gap: 8 },
  row: { flexDirection: "row", gap: 8, marginTop: 12 },
  button: { flex: 1, height: 36, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  lime: { backgroundColor: palette.accent },
  plain: { borderWidth: 1, borderColor: palette.border },
  buttonText: { fontFamily: family.bold, fontSize: type.xs },
  pressed: { transform: [{ scale: 0.98 }] },
  off: { opacity: 0.5 },
});
