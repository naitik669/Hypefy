import { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { router } from "expo-router";
import { CalendarDays } from "lucide-react-native";
import { MIN_AGE, ageFromDob } from "@hypefy/core/signup-check";
import { supabase } from "@/supabase";
import { DobField } from "@/auth/DobField";
import { SignOutRow } from "@/auth/SignOutRow";
import { submitDob } from "@/onboarding/age";
import { base, palette, type, family } from "@/theme";

/**
 * /age-check, as the web has it: the one-time date-of-birth prompt for an
 * account that arrived without one. On the phone that is a Google sign-in,
 * which carries no date (a password sign-up sends it in the account
 * metadata, which 0053's trigger copies). The launch router sends such an
 * account here before profile setup, the web's order, so an under-13
 * account never gets as far as a username.
 *
 * The value goes through set_date_of_birth (0053), which is write-once and
 * rejects under-13 in the database. This screen is the prompt, not the gate.
 *
 * The web's footer links to Account settings for "signed in as the wrong
 * person?"; that screen needs a profile here, so the phone offers sign-out
 * directly instead.
 */
export default function AgeCheck() {
  const [dob, setDob] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const age = dob ? ageFromDob(dob) : null;
  const blocked = age === null || age < MIN_AGE || !consent;

  async function submit() {
    if (blocked || busy) return;
    setBusy(true);
    setError(null);
    const result = await submitDob(supabase as never, dob);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    // Back through the entry router: setup comes next if it is owed.
    router.replace("/");
  }

  return (
    <KeyboardAvoidingView
      style={[base.screen, styles.page]}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <View style={styles.mark}>
        <CalendarDays size={22} color={palette.accent} />
      </View>
      <View>
        <Text style={styles.title}>One thing before you carry on</Text>
        <Text style={styles.sub}>
          We need your date of birth on file. We ask once, we don{"’"}t show it on your profile,
          and it can{"’"}t be changed afterwards.
        </Text>
      </View>

      <View>
        <Text style={styles.label}>Date of birth</Text>
        <DobField value={dob} onChange={(v) => { setDob(v); setError(null); }} editable={!busy} />
      </View>

      {age !== null && age < MIN_AGE && (
        <Text style={styles.error}>You must be at least {MIN_AGE} years old to use Hypefy.</Text>
      )}

      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: consent }}
        accessibilityLabel="I accept the Terms, Privacy Policy and Community Guidelines"
        onPress={() => setConsent((v) => !v)}
        style={styles.consentRow}
      >
        <View style={[styles.box, consent && styles.boxOn]}>
          {consent && <Text style={styles.tick}>✓</Text>}
        </View>
        <Text style={styles.consentText}>
          I accept the Terms, Privacy Policy and Community Guidelines.
        </Text>
      </Pressable>

      {error && <Text style={styles.error}>{error}</Text>}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Continue"
        accessibilityState={{ disabled: blocked || busy, busy }}
        disabled={blocked || busy}
        onPress={() => void submit()}
        style={[styles.primary, (blocked || busy) && styles.off]}
      >
        {busy && <ActivityIndicator color={palette.accentInk} />}
        <Text style={styles.primaryText}>Continue</Text>
      </Pressable>

      <SignOutRow />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  page: { justifyContent: "center", paddingHorizontal: 24, paddingVertical: 40, gap: 24 },
  mark: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.surface,
  },
  title: { color: palette.foreground, fontFamily: family.bold, fontSize: type.xl, letterSpacing: -0.3 },
  sub: { marginTop: 6, color: palette.muted, fontFamily: family.normal, fontSize: type.sm, lineHeight: 21 },
  label: { marginBottom: 6, color: palette.muted, fontFamily: family.semibold, fontSize: type.xs },
  error: { color: palette.danger, fontFamily: family.semibold, fontSize: type.xs },
  consentRow: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  box: {
    marginTop: 2,
    height: 16,
    width: 16,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: palette.border,
    alignItems: "center",
    justifyContent: "center",
  },
  boxOn: { backgroundColor: palette.accent, borderColor: palette.accent },
  tick: { color: palette.accentInk, fontFamily: family.bold, fontSize: 11 },
  consentText: { flex: 1, color: palette.muted, fontFamily: family.normal, fontSize: type.xs, lineHeight: 18 },
  primary: {
    height: 48,
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    backgroundColor: palette.accent,
  },
  off: { opacity: 0.5 },
  primaryText: { color: palette.accentInk, fontFamily: family.bold, fontSize: type.sm },
});
