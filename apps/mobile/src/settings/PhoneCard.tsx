import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from "react-native";
import {
  checkPhoneCode,
  loadPhone,
  PHONE_PREFIX,
  removePhone,
  sendPhoneCode,
  showPhone,
  type PhoneCaller,
  type PhoneState,
} from "@hypefy/core/phone-number";
import { CODE_LENGTH, RESEND_SECONDS } from "@hypefy/core/signup-flow";
import { resendLabel } from "@hypefy/core/step-up";
import { CodeBoxes } from "@/auth/flow/CodeBoxes";
import { Field } from "@/auth/flow/Field";
import { useCountdown } from "@/auth/useCountdown";
import { useStepUp } from "@/settings/StepUp";
import { siteOrigin } from "@/site";
import { supabase } from "@/supabase";
import { palette, type, family } from "@/theme";

/** Read for each request: "Confirm it's you" may have just changed it. */
async function here(): Promise<PhoneCaller> {
  const token = (await supabase.auth.getSession()).data.session?.access_token;
  return { site: siteOrigin(), token, transport: (url, init) => fetch(url, init) };
}

/**
 * The phone number on the account: the web's
 * src/components/settings/PhoneCard.tsx. "Confirm it's you" opens inside the
 * card and removing asks in the system's dialog, as everywhere in the phone's
 * settings.
 */
export function PhoneCard() {
  const { ask, stepUp } = useStepUp({ backup: true });
  const [state, setState] = useState<PhoneState>({ stage: "off" });
  const [editing, setEditing] = useState(false);
  const [typed, setTyped] = useState("");
  /** The number a code has gone to. */
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wait, startWait] = useCountdown();

  useEffect(() => {
    let live = true;
    void here()
      .then(loadPhone)
      .then((next) => {
        if (live) setState(next);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  if (state.stage === "off") return null;

  const close = () => {
    setEditing(false);
    setTyped("");
    setSentTo(null);
    setCode("");
    setError(null);
  };

  const send = async (number: string) => {
    if (busy || !(await ask())) return;
    setBusy(true);
    setError(null);
    const sent = await sendPhoneCode(await here(), number);
    setBusy(false);
    if (!sent.ok) {
      setError(sent.error);
      return;
    }
    setCode("");
    setSentTo(sent.phone);
    startWait(RESEND_SECONDS);
  };

  const check = async () => {
    if (busy || !sentTo || code.length < CODE_LENGTH) return;
    setBusy(true);
    setError(null);
    const checked = await checkPhoneCode(await here(), sentTo, code);
    setBusy(false);
    if (!checked.ok) {
      setError(checked.error);
      setCode("");
      return;
    }
    close();
    setState({ stage: "on", masked: checked.masked });
  };

  const remove = async () => {
    if (!(await ask())) return;
    setBusy(true);
    const problem = await removePhone(await here());
    setBusy(false);
    setError(problem);
    if (!problem) setState({ stage: "none" });
  };

  const sure = () =>
    Alert.alert("Remove your phone number?", "You can add it again whenever you like.", [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: () => void remove() },
    ]);

  return (
    <View style={styles.card}>
      <Text style={styles.kicker}>Phone number</Text>

      {state.stage === "on" && !editing ? (
        <>
          <View>
            <Text style={styles.current}>{state.masked}</Text>
            <Text style={styles.note}>Verified on WhatsApp</Text>
          </View>
          {stepUp ?? (
            <View style={styles.pair}>
              <Plain onPress={() => { setError(null); setEditing(true); }} disabled={busy}>Change number</Plain>
              <Plain onPress={sure} disabled={busy}>Remove</Plain>
            </View>
          )}
          {error ? <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text> : null}
        </>
      ) : sentTo ? (
        <>
          <Text style={styles.para}>
            We sent a code on WhatsApp to <Text style={styles.number}>{showPhone(sentTo)}</Text>
          </Text>
          <CodeBoxes
            label="Type the code"
            value={code}
            onChange={(next) => {
              setCode(next);
              setError(null);
            }}
            onEnter={() => void check()}
            error={error}
          />
          {stepUp ?? (
            <>
              <View style={styles.between}>
                <Quiet onPress={() => void send(sentTo)} disabled={busy || wait > 0}>{resendLabel(wait)}</Quiet>
                <Quiet
                  onPress={() => {
                    setSentTo(null);
                    setError(null);
                  }}
                  disabled={busy}
                >
                  Wrong number?
                </Quiet>
              </View>
              <View style={styles.pair}>
                <Plain onPress={close} disabled={busy}>Cancel</Plain>
                <Lime label="Done" busy={busy} disabled={code.length < CODE_LENGTH} onPress={() => void check()} />
              </View>
            </>
          )}
        </>
      ) : (
        <>
          <Field
            label={state.stage === "on" ? "New phone number" : "Phone number"}
            keyboardType="phone-pad"
            autoComplete="tel"
            prefix={PHONE_PREFIX}
            value={typed}
            onChange={(next) => {
              setTyped(next);
              setError(null);
            }}
            error={error}
            note="We'll send a code on WhatsApp to check it's yours. It never shows on your profile."
            editable={!busy}
          />
          {stepUp ?? (
            <View style={styles.pair}>
              {editing ? <Plain onPress={close} disabled={busy}>Cancel</Plain> : null}
              <Lime label="Send code" busy={busy} disabled={!typed.trim()} onPress={() => void send(typed)} />
            </View>
          )}
        </>
      )}
    </View>
  );
}

function Lime({ label, busy, disabled, onPress }: { label: string; busy: boolean; disabled: boolean; onPress: () => void }) {
  const off = busy || disabled;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off, busy }}
      disabled={off}
      onPress={onPress}
      style={[styles.button, styles.lime, off && styles.dim]}
    >
      {busy ? <ActivityIndicator color={palette.accentInk} /> : <Text style={styles.limeText}>{label}</Text>}
    </Pressable>
  );
}

function Plain({ children, onPress, disabled }: { children: string; onPress: () => void; disabled: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, styles.plain, disabled && styles.dim]}
    >
      <Text style={styles.plainText}>{children}</Text>
    </Pressable>
  );
}

function Quiet({ children, onPress, disabled }: { children: string; onPress: () => void; disabled: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.quiet, disabled && styles.dim]}
    >
      <Text style={styles.quietText}>{children}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    padding: 16,
  },
  kicker: {
    color: palette.muted,
    fontFamily: family.semibold,
    fontSize: type.xs,
    letterSpacing: 0.3,
    textTransform: "uppercase",
  },
  current: { color: palette.foreground, fontFamily: family.normal, fontSize: type.sm },
  note: { marginTop: 2, color: palette.muted, fontFamily: family.normal, fontSize: type.xs, lineHeight: 16 },
  para: { color: palette.muted, fontFamily: family.normal, fontSize: 13, lineHeight: 19 },
  number: { color: palette.foreground, fontFamily: family.semibold },
  error: { color: palette.danger, fontFamily: family.normal, fontSize: type.xs, lineHeight: 16 },
  pair: { flexDirection: "row", gap: 10 },
  between: { marginVertical: -8, flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", columnGap: 16 },
  button: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 12 },
  lime: { backgroundColor: palette.accent },
  limeText: { color: palette.accentInk, fontFamily: family.bold, fontSize: type.sm },
  plain: { borderWidth: 1, borderColor: palette.border, backgroundColor: palette.background },
  plainText: { color: palette.foreground, fontFamily: family.bold, fontSize: type.sm },
  dim: { opacity: 0.5 },
  quiet: { minHeight: 44, justifyContent: "center" },
  quietText: { color: palette.foreground, fontFamily: family.bold, fontSize: 13 },
});
