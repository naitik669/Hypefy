import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from "react-native";
import { Check, Eye, EyeOff } from "lucide-react-native";
import { supabase } from "@/supabase";
import {
  canChangeEmail,
  canSavePassword,
  changeEmail,
  readHasPassword,
  savePassword,
  type AccountAuth,
  type AccountDb,
  type Said,
} from "@/settings/account";
import type { ProofSide } from "@hypefy/core/session-proofs";
import { createSideClient } from "@/auth/side";
import { useStepUp } from "@/settings/StepUp";
import { palette, type, family } from "@/theme";

/**
 * Email and password: the web's AccountForms.tsx, the same two cards. The
 * deciding is in ./account.
 */
const auth = supabase.auth as unknown as AccountAuth;
const db = supabase as unknown as AccountDb;

export function AccountForms({ currentEmail }: { currentEmail: string }) {
  return (
    <>
      <EmailCard currentEmail={currentEmail} />
      <PasswordCard email={currentEmail} />
    </>
  );
}

function EmailCard({ currentEmail }: { currentEmail: string }) {
  const { ask, stepUp } = useStepUp();
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said>(null);

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setSaid(null);
    const result = await changeEmail(auth, ask, next, currentEmail);
    setBusy(false);
    setSaid(result);
    if (result?.ok) setNext("");
  };

  return (
    <View style={styles.card}>
      <Text style={styles.kicker}>Email</Text>
      <Text style={styles.current}>{currentEmail}</Text>
      <Input
        accessibilityLabel="New email address"
        value={next}
        onChangeText={setNext}
        placeholder="New email address"
        keyboardType="email-address"
        autoComplete="email"
        editable={!busy}
      />
      {stepUp ?? (
        <Submit label="Change email" busy={busy} disabled={!canChangeEmail(next, currentEmail)} onPress={submit} />
      )}
      <Answer said={said} />
    </View>
  );
}

function PasswordCard({ email }: { email: string }) {
  const { ask, stepUp } = useStepUp();
  // An account made with Google has no password, so there is no current one
  // to ask for. null until that has been read.
  // Keeps no session: see @hypefy/core/session-proofs.
  const [side] = useState(() => createSideClient() as unknown as ProofSide);
  const [hasPassword, setHasPassword] = useState<boolean | null>(null);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said>(null);

  useEffect(() => {
    let live = true;
    void readHasPassword(auth).then((has) => {
      if (live) setHasPassword(has);
    });
    return () => {
      live = false;
    };
  }, []);

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setSaid(null);
    const result = await savePassword(auth, db, ask, side, { hasPassword, current, next, email });
    setBusy(false);
    setSaid(result);
    if (result?.ok) {
      setHasPassword(true);
      setCurrent("");
      setNext("");
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.kicker}>Password</Text>
      {hasPassword === false ? (
        <Text style={styles.note}>
          You sign in with Google, so there&apos;s no password yet. Set one and you can sign in with either.
        </Text>
      ) : (
        <Input
          accessibilityLabel="Current password"
          value={current}
          onChangeText={setCurrent}
          placeholder="Current password"
          secureTextEntry
          autoComplete="current-password"
          editable={!busy}
        />
      )}
      <View>
        <Input
          accessibilityLabel="New password"
          value={next}
          onChangeText={setNext}
          placeholder="New password (min 8 characters)"
          secureTextEntry={!shown}
          autoComplete="new-password"
          editable={!busy}
          style={styles.withEye}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={shown ? "Hide password" : "Show password"}
          onPress={() => setShown((v) => !v)}
          style={styles.eye}
        >
          {shown ? <EyeOff size={16} color={palette.faint} /> : <Eye size={16} color={palette.faint} />}
        </Pressable>
      </View>
      {stepUp ?? (
        <Submit
          label={hasPassword === false ? "Set password" : "Change password"}
          busy={busy}
          disabled={!canSavePassword(hasPassword, current, next)}
          onPress={submit}
        />
      )}
      <Answer said={said} />
    </View>
  );
}

function Input({ style, ...rest }: TextInputProps) {
  const [using, setUsing] = useState(false);
  return (
    <TextInput
      {...rest}
      autoCapitalize="none"
      autoCorrect={false}
      placeholderTextColor={palette.faint}
      onFocus={() => setUsing(true)}
      onBlur={() => setUsing(false)}
      style={[styles.input, using && styles.inputUsing, style]}
    />
  );
}

function Submit({
  label,
  busy,
  disabled,
  onPress,
}: {
  label: string;
  busy: boolean;
  disabled: boolean;
  onPress: () => Promise<void>;
}) {
  const off = busy || disabled;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off, busy }}
      disabled={off}
      onPress={() => void onPress()}
      style={[styles.submit, off && styles.dim]}
    >
      {busy ? <ActivityIndicator color={palette.accentInk} /> : <Text style={styles.submitText}>{label}</Text>}
    </Pressable>
  );
}

function Answer({ said }: { said: Said }) {
  if (!said) return null;
  return (
    <View accessibilityLiveRegion="polite" style={styles.answer}>
      {said.ok ? <Check size={13} color={palette.accent} style={styles.tick} /> : null}
      <Text style={[styles.answerText, { color: said.ok ? palette.accent : palette.danger }]}>{said.text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 8,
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
  current: { marginBottom: 4, color: palette.foreground, fontFamily: family.normal, fontSize: type.sm },
  note: { color: palette.muted, fontFamily: family.normal, fontSize: type.xs, lineHeight: 16 },
  input: {
    minHeight: 48,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingHorizontal: 16,
    color: palette.foreground,
    fontFamily: family.normal,
    fontSize: type.sm,
  },
  inputUsing: { borderColor: "rgba(255,255,255,0.22)" },
  withEye: { paddingRight: 48 },
  eye: { position: "absolute", right: 0, top: 0, width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  submit: {
    minHeight: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    backgroundColor: palette.accent,
  },
  submitText: { color: palette.accentInk, fontFamily: family.bold, fontSize: type.sm },
  dim: { opacity: 0.5 },
  answer: { flexDirection: "row", alignItems: "flex-start", gap: 6 },
  tick: { marginTop: 1 },
  answerText: { flex: 1, fontFamily: family.normal, fontSize: type.xs, lineHeight: 16 },
});
