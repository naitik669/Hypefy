import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { createClient } from "@supabase/supabase-js";
import {
  finishEmailStep,
  startEmailStep,
  type EmailStepAuth,
  type EmailStepDb,
  type SideClient,
} from "@hypefy/core/email-step";
import { resendLabel, type SendResult } from "@hypefy/core/step-up";
import { useCountdown } from "@/auth/useCountdown";
import { supabase, supabaseAnonKey, supabaseUrl } from "@/supabase";
import { palette, type, family } from "@/theme";

/**
 * The steps under the Email switch: a code is on its way, type it, Done.
 * The web's src/components/settings/EmailStepSetup.tsx.
 */
const auth = supabase.auth as unknown as EmailStepAuth;
const db = supabase as unknown as EmailStepDb;
const OFFLINE = "Couldn't reach Hypefy. Check your connection and try again.";

export function EmailStepSetup({
  hasAuthenticator,
  onCancel,
  onDone,
}: {
  hasAuthenticator: boolean;
  onCancel: () => void;
  onDone: () => void;
}) {
  // Keeps no session: see @hypefy/core/email-step.
  const [side] = useState(
    () =>
      createClient(supabaseUrl, supabaseAnonKey, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      }) as unknown as SideClient,
  );
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [wait, startWait] = useCountdown();

  useEffect(() => {
    let live = true;
    void (async () => {
      let result: SendResult = { ok: false, error: OFFLINE };
      try {
        const who = await supabase.auth.getUser();
        const address = who.data.user?.email ?? "";
        if (!live) return;
        setEmail(address);
        if (!who.error) result = await startEmailStep(db, side, address);
      } catch {
        /* offline: said below */
      }
      if (!live) return;
      setBusy(false);
      setSent(result.ok);
      if (result.ok) startWait(result.wait);
      else setError(result.error);
    })();
    return () => {
      live = false;
    };
  }, [side, startWait]);

  const resend = async () => {
    setBusy(true);
    const result = await startEmailStep(db, side, email).catch((): SendResult => ({ ok: false, error: OFFLINE }));
    setBusy(false);
    setError(result.ok ? null : result.error);
    if (!result.ok) return;
    setSent(true);
    startWait(result.wait);
  };

  const finish = async () => {
    if (busy || code.length < 6) return;
    setBusy(true);
    setError(null);
    const problem = await finishEmailStep({ auth, db, side, email, code, hasAuthenticator }).catch(() => OFFLINE);
    setBusy(false);
    if (problem) {
      setError(problem);
      setCode("");
      return;
    }
    onDone();
  };

  const off = busy || code.length < 6;
  return (
    <>
      <Text style={styles.para}>
        {sent ? `We sent a code to ${email}.` : busy ? "Sending you a code…" : "The code didn't go out."}
      </Text>
      <Text style={styles.label}>Type the code from the email</Text>
      <TextInput
        accessibilityLabel="Type the code from the email"
        value={code}
        onChangeText={(v) => setCode(v.replace(/\D/g, ""))}
        keyboardType="number-pad"
        autoComplete="one-time-code"
        // Supabase email codes are 6 digits by default and can be set to 8.
        maxLength={8}
        placeholder="000000"
        placeholderTextColor={palette.faint}
        onSubmitEditing={() => void finish()}
        style={styles.code}
      />
      {error ? (
        <Text accessibilityLiveRegion="polite" style={styles.error}>
          {error}
        </Text>
      ) : null}
      <Pressable accessibilityRole="button" disabled={busy || wait > 0} onPress={() => void resend()} style={[styles.again, (busy || wait > 0) && styles.dim]}>
        <Text style={styles.againText}>{resendLabel(wait)}</Text>
      </Pressable>
      <Text style={styles.sub}>Your other devices will be asked for a code too.</Text>
      <View style={styles.pair}>
        <Pressable accessibilityRole="button" onPress={onCancel} style={[styles.button, styles.plain]}>
          <Text style={styles.plainText}>Cancel</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: off }}
          disabled={off}
          onPress={() => void finish()}
          style={[styles.button, off ? styles.limeOff : styles.lime]}
        >
          <Text style={off ? styles.limeOffText : styles.limeText}>{busy && code ? "Checking…" : "Done"}</Text>
        </Pressable>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  para: { color: palette.muted, fontFamily: family.normal, fontSize: 13, lineHeight: 19 },
  label: { color: palette.muted, fontFamily: family.semibold, fontSize: 13 },
  code: {
    marginTop: -4,
    minHeight: 54,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingHorizontal: 16,
    color: palette.foreground,
    fontFamily: family.normal,
    fontSize: type.lg,
    letterSpacing: 5,
    textAlign: "center",
  },
  error: { color: palette.danger, fontFamily: family.normal, fontSize: type.xs },
  again: { minHeight: 44, marginVertical: -8, alignSelf: "flex-start", justifyContent: "center" },
  againText: { color: palette.foreground, fontFamily: family.bold, fontSize: 13 },
  dim: { opacity: 0.5 },
  sub: { color: palette.muted, fontFamily: family.normal, fontSize: type.xs, lineHeight: 16 },
  pair: { flexDirection: "row", gap: 10 },
  button: { flex: 1, minHeight: 46, alignItems: "center", justifyContent: "center", borderRadius: 12 },
  plain: { borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface },
  plainText: { color: palette.foreground, fontFamily: family.bold, fontSize: type.sm },
  lime: { backgroundColor: palette.accent },
  limeText: { color: palette.accentInk, fontFamily: family.bold, fontSize: type.sm },
  limeOff: { backgroundColor: "#333333" },
  limeOffText: { color: "#b4b4b4", fontFamily: family.bold, fontSize: type.sm },
});
