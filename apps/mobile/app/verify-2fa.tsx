import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { router } from "expo-router";
import { ArrowLeft, KeyRound, ShieldCheck } from "lucide-react-native";
import { supabase } from "@/supabase";
import { cleanCode, findTotpFactor, spendRecoveryCode, verifyCode } from "@/auth/second-factor";
import { siteOrigin } from "@/site";
import { base, palette, type, family, radius } from "@/theme";

/**
 * /verify-2fa, as the web has it: where a session that has not cleared its
 * second factor lands, after a password or Google sign-in and at launch
 * (src/auth/entry.ts decides). Same heading, same copy, same miss messages,
 * and its own sign-out, because this session cannot reach Settings.
 *
 * A recovery code works here too. It goes to the site's /api/mfa/recover
 * with this session's access token, because the phone has no cookie, and it
 * turns two-factor off rather than signing in.
 *
 * Not here: a guard on every screen. The web checks each request;
 * the phone checks at launch and at every sign-in, which are the only ways
 * an aal1 session reaches the app. A push notification tapped while this
 * screen is up could still open a screen behind it. The
 * database is what enforces it (0241): it refuses this session either way.
 */
export default function Verify2fa() {
  const [factorId, setFactorId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [misses, setMisses] = useState(0);
  const [mode, setMode] = useState<"totp" | "recovery">("totp");
  const [recoveryCode, setRecoveryCode] = useState("");

  useEffect(() => {
    let cancelled = false;
    void findTotpFactor(supabase as never)
      .then((id) => {
        if (!cancelled) setFactorId(id);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function verify() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await verifyCode(supabase as never, factorId, code, misses);
    setBusy(false);
    if (!result.ok) {
      if (result.missed) {
        setMisses((m) => m + 1);
        setCode("");
      }
      setError(result.error);
      return;
    }
    // Through the entry router, which still owes the age check and setup.
    router.replace("/");
  }

  async function recover() {
    if (busy || !recoveryCode.trim()) return;
    setBusy(true);
    setError(null);
    const stored = await supabase.auth.getSession().catch(() => null);
    const result = await spendRecoveryCode(
      (url, init) => fetch(url, init),
      siteOrigin(),
      stored?.data.session?.access_token ?? null,
      recoveryCode,
    );
    if (!result.ok) {
      setBusy(false);
      setError(result.error);
      return;
    }
    // Two-factor is off. Signed out everywhere, as the words above promise.
    await supabase.auth.signOut().catch(() => {});
    router.replace("/signin");
  }

  async function signOut() {
    await supabase.auth.signOut().catch(() => {});
    router.replace("/onboarding");
  }

  const ready = !busy && (mode === "totp" ? code.length === 6 && !!factorId : !!recoveryCode.trim());

  return (
    <KeyboardAvoidingView
      style={[base.screen, styles.page]}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <View style={styles.mark}>
        {mode === "totp" ? <ShieldCheck size={24} color={palette.accent} /> : <KeyRound size={24} color={palette.accent} />}
      </View>
      <Text style={styles.title}>{mode === "totp" ? "Enter your code" : "Lost your authenticator?"}</Text>
      <Text style={styles.sub}>
        {mode === "totp" ? (
          "Open your authenticator app and type the 6-digit code for Hypefy."
        ) : (
          <>
            Enter one of your recovery codes to <Text style={styles.strong}>turn two-factor off</Text>. You{"'"}ll be signed out everywhere and can sign in with just your password, then set up a new authenticator.
          </>
        )}
      </Text>

      {mode === "totp" ? (
        <TextInput
          key="totp"
          accessibilityLabel="6-digit code"
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="one-time-code"
          autoFocus
          maxLength={6}
          value={code}
          onChangeText={(t) => setCode(cleanCode(t))}
          onSubmitEditing={() => void verify()}
          placeholder="000000"
          placeholderTextColor={palette.faint}
          style={styles.input}
        />
      ) : (
        <TextInput
          key="recovery"
          accessibilityLabel="Recovery code"
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus
          value={recoveryCode}
          onChangeText={setRecoveryCode}
          onSubmitEditing={() => void recover()}
          placeholder="xxxxx-xxxxx"
          placeholderTextColor={palette.faint}
          style={[styles.input, styles.recoveryInput]}
        />
      )}
      {error && <Text style={styles.error}>{error}</Text>}

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: !ready, busy }}
        disabled={!ready}
        onPress={() => void (mode === "totp" ? verify() : recover())}
        style={[styles.primary, !ready && styles.off]}
      >
        {!loaded && mode === "totp" ? (
          <ActivityIndicator color={palette.accentInk} />
        ) : (
          <Text style={styles.primaryText}>{busy ? "Checking…" : mode === "totp" ? "Continue" : "Turn off two-factor"}</Text>
        )}
      </Pressable>

      <View style={styles.links}>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setMode(mode === "totp" ? "recovery" : "totp");
            setError(null);
          }}
          hitSlop={8}
        >
          <Text style={styles.note}>
            {mode === "totp" ? "Lost your authenticator? Use a recovery code" : "Back to entering a code"}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Sign out and use a different account"
          onPress={() => void signOut()}
          hitSlop={6}
          style={styles.signOut}
        >
          <ArrowLeft size={13} color={palette.faint} />
          <Text style={styles.signOutText}>Sign out and use a different account</Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  page: { justifyContent: "center", paddingHorizontal: 24, gap: 0 },
  mark: {
    width: 48,
    height: 48,
    borderRadius: 16,
    marginBottom: 16,
    alignItems: "center",
    justifyContent: "center",
    // The web's bg-accent/15: accent #a3e635 at 15%.
    backgroundColor: "rgba(163,230,53,0.15)",
  },
  title: {
    color: palette.foreground,
    fontFamily: family.extrabold,
    fontSize: type.xxl,
    letterSpacing: -0.5,
  },
  sub: {
    marginTop: 6,
    color: palette.muted,
    fontFamily: family.normal,
    fontSize: type.sm,
  },
  input: {
    marginTop: 20,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingVertical: 16,
    textAlign: "center",
    color: palette.foreground,
    fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
    fontSize: type.xxl,
    letterSpacing: 8,
  },
  recoveryInput: { fontSize: type.lg, letterSpacing: 0 },
  strong: { color: palette.foreground },
  error: { marginTop: 10, color: palette.danger, fontFamily: family.normal, fontSize: type.xs },
  primary: {
    marginTop: 20,
    minHeight: 48,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.accent,
  },
  off: { opacity: 0.4 },
  primaryText: { color: palette.accentInk, fontFamily: family.bold, fontSize: type.sm },
  links: { marginTop: 20, alignItems: "center", gap: 12 },
  note: {
    color: palette.muted,
    fontFamily: family.semibold,
    fontSize: type.xs,
    textAlign: "center",
    textDecorationLine: "underline",
  },
  signOut: { flexDirection: "row", alignItems: "center", gap: 6 },
  signOutText: { color: palette.faint, fontFamily: family.semibold, fontSize: type.xs },
});
