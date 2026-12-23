import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { ShieldCheck } from "lucide-react-native";
import { resendLabel, type SendResult } from "@hypefy/core/step-up";
import { LOST_APP, type ProofDb, type ProofSide } from "@hypefy/core/session-proofs";
import { createSideClient } from "@/auth/side";
import { useCountdown } from "@/auth/useCountdown";
import { supabase } from "@/supabase";
import { confirmIdentity, sendIdentityCode, stepUpFor, type DeleteAuth, type StepUp } from "@/settings/delete";
import { palette, type, family } from "@/theme";

/**
 * "Confirm it's you", for a settings form: the web's useStepUp
 * (src/components/auth/StepUpDialog.tsx).
 *
 * Two differences. It is a step inside the card that asked rather than a
 * dialog, for the reason DeleteAccount.tsx gives. And it always asks: the
 * web lets an answer from the last five minutes count again, remembered for
 * the life of the tab, and an app left open has no such end.
 */
const auth = supabase.auth as unknown as DeleteAuth;
const db = supabase as unknown as ProofDb;

/** `backup`: a backup code will do, because the change does not need the auth server's own second step. */
export function useStepUp({ backup = false }: { backup?: boolean } = {}) {
  const [open, setOpen] = useState(false);
  const waiting = useRef<((ok: boolean) => void) | null>(null);

  const finish = useCallback((ok: boolean) => {
    setOpen(false);
    waiting.current?.(ok);
    waiting.current = null;
  }, []);

  const ask = useCallback(() => {
    waiting.current?.(false);
    setOpen(true);
    return new Promise<boolean>((resolve) => {
      waiting.current = resolve;
    });
  }, []);

  // Leaving the screen is backing out, not a promise left hanging.
  useEffect(() => () => waiting.current?.(false), []);

  return { ask, stepUp: open ? <StepUpCard backup={backup} onDone={finish} /> : null };
}

function StepUpCard({ backup, onDone }: { backup: boolean; onDone: (ok: boolean) => void }) {
  // Keeps no session: see @hypefy/core/session-proofs.
  const [side] = useState(() => createSideClient() as unknown as ProofSide);
  const [step, setStep] = useState<StepUp | null>(null);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [wait, startWait] = useCountdown();

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const next = await stepUpFor(auth);
        if (!live) return;
        setStep(next);
        if (next.mode !== "email_code") return;
        const sent = await sendIdentityCode(side.auth, next.email);
        if (!live) return;
        if (sent.ok) {
          setNote(`We sent a code to ${next.email}.`);
          startWait(sent.wait);
        } else setError(sent.error);
      } catch {
        if (live) setError("Couldn't reach Hypefy. Check your connection and try again.");
      }
    })();
    return () => {
      live = false;
    };
  }, [side, startWait]);

  const resend = async (email: string) => {
    setError(null);
    const sent = await sendIdentityCode(side.auth, email).catch(
      (): SendResult => ({ ok: false, error: "Couldn't send the code. Try again in a minute." }),
    );
    if (sent.ok) {
      setNote(`New code sent to ${email}.`);
      startWait(sent.wait);
    } else setError(sent.error);
  };

  const submit = async () => {
    if (!step || busy || !value.trim()) return;
    setBusy(true);
    setError(null);
    const problem = await confirmIdentity(auth, step, value, side, db).catch(
      () => "Couldn't reach Hypefy. Check your connection and try again.",
    );
    setBusy(false);
    if (problem) {
      setError(problem);
      setValue("");
      return;
    }
    onDone(true);
  };

  const isCode = step?.mode === "totp" || step?.mode === "email_code";
  const off = !step || busy || !value.trim();

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <ShieldCheck size={18} color={palette.accent} />
        <Text style={styles.title}>Confirm it&apos;s you</Text>
      </View>
      {step ? (
        <>
          <Text style={styles.sub}>
            {step.mode === "totp"
              ? "Enter the current code from your authenticator app."
              : step.mode === "email_code"
                ? "Enter the code we emailed you."
                : "Enter your password to continue."}
          </Text>
          <TextInput
            key={step.mode}
            accessibilityLabel={isCode ? "Code" : step.mode === "backup" ? "Backup code" : "Password"}
            value={value}
            onChangeText={(v) => setValue(isCode ? v.replace(/\D/g, "") : v)}
            placeholder={isCode ? "000000" : step.mode === "backup" ? "xxxxx-xxxxx" : "Your password"}
            placeholderTextColor={palette.faint}
            secureTextEntry={step.mode === "password"}
            keyboardType={isCode ? "number-pad" : "default"}
            // Supabase email codes are 6 digits by default and can be set to 8.
            maxLength={step.mode === "totp" ? 6 : step.mode === "email_code" ? 8 : undefined}
            autoComplete={isCode ? "one-time-code" : step.mode === "backup" ? "off" : "current-password"}
            autoCapitalize="none"
            autoCorrect={false}
            autoFocus
            onSubmitEditing={() => void submit()}
            style={[styles.input, isCode && styles.code]}
          />
        </>
      ) : error ? null : (
        <ActivityIndicator color={palette.muted} style={styles.wait} />
      )}
      {note && !error ? <Text style={styles.sub}>{note}</Text> : null}
      {error ? (
        <Text accessibilityLiveRegion="polite" style={styles.error}>
          {error}
        </Text>
      ) : null}
      {step?.mode === "email_code" ? (
        <Pressable accessibilityRole="button" disabled={wait > 0} hitSlop={8} onPress={() => void resend(step.email)}>
          <Text style={wait > 0 ? styles.sub : styles.resend}>{resendLabel(wait)}</Text>
        </Pressable>
      ) : null}
      {isCode && backup ? (
        <Pressable
          accessibilityRole="button"
          hitSlop={8}
          onPress={() => {
            setStep({ mode: "backup" });
            setValue("");
            setError(null);
            setNote(null);
          }}
        >
          <Text style={[styles.sub, styles.link]}>Use a backup code instead</Text>
        </Pressable>
      ) : null}
      {step?.mode === "totp" && !backup ? <Text style={styles.sub}>{LOST_APP}</Text> : null}
      <View style={styles.pair}>
        <Pressable accessibilityRole="button" onPress={() => onDone(false)} style={[styles.half, styles.cancel]}>
          <Text style={styles.cancelText}>Cancel</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: off, busy }}
          disabled={off}
          onPress={() => void submit()}
          style={[styles.half, styles.confirm, off && styles.dim]}
        >
          {busy ? <ActivityIndicator color={palette.accentInk} /> : <Text style={styles.confirmText}>Confirm</Text>}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  link: { textDecorationLine: "underline" },
  card: {
    gap: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.elevated,
    padding: 14,
  },
  head: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { color: palette.foreground, fontFamily: family.bold, fontSize: type.sm },
  sub: { color: palette.muted, fontFamily: family.normal, fontSize: type.xs, lineHeight: 16 },
  wait: { alignSelf: "flex-start" },
  input: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingHorizontal: 16,
    color: palette.foreground,
    fontFamily: family.normal,
    fontSize: type.sm,
  },
  code: { textAlign: "center", fontSize: type.lg, letterSpacing: 5 },
  error: { color: palette.danger, fontFamily: family.normal, fontSize: type.xs },
  resend: { color: palette.accent, fontFamily: family.semibold, fontSize: type.xs },
  pair: { flexDirection: "row", gap: 8 },
  half: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 12 },
  cancel: { borderWidth: 1, borderColor: palette.border },
  cancelText: { color: palette.foreground, fontFamily: family.bold, fontSize: type.sm },
  confirm: { backgroundColor: palette.accent },
  confirmText: { color: palette.accentInk, fontFamily: family.bold, fontSize: type.sm },
  dim: { opacity: 0.4 },
});
