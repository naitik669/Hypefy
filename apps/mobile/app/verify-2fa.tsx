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
import { ArrowLeft, ShieldCheck } from "lucide-react-native";
import { supabase } from "@/supabase";
import { cleanCode, findTotpFactor, verifyCode } from "@/auth/second-factor";
import { base, palette, type, family, radius } from "@/theme";

/**
 * /verify-2fa, as the web has it: where a session that has not cleared its
 * second factor lands, after a password or Google sign-in and at launch
 * (src/auth/entry.ts decides). Same heading, same copy, same miss messages,
 * and its own sign-out, because this session cannot reach Settings.
 *
 * **Not here: the recovery code.** The web's "Lost your authenticator?"
 * posts to /api/mfa/recover, which is open on the invite gate but reads the
 * session only from a cookie (createClient on the server), so a phone,
 * which sends a Bearer token, gets 401. (13 Dec this said the route was
 * gated; it is not, see OPEN_PATHS in src/lib/invite-gate.ts.) The
 * backend is not changed for phone work, so this screen says where the
 * recovery code works instead. It is words, not a link: /signin IS behind
 * the gate, and tests/relays-open.test.ts refuses a gated website path
 * opened from the phone. A porting gap, not a platform reason.
 *
 * Also not here: a guard on every screen. The web checks each request;
 * the phone checks at launch and at every sign-in, which are the only ways
 * an aal1 session reaches the app. A push notification tapped while this
 * screen is up could still open a screen behind it. RLS does not check aal
 * on either client, so neither gate is the enforcement boundary.
 */
export default function Verify2fa() {
  const [factorId, setFactorId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [misses, setMisses] = useState(0);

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

  async function signOut() {
    await supabase.auth.signOut().catch(() => {});
    router.replace("/onboarding");
  }

  const ready = code.length === 6 && !!factorId && !busy;

  return (
    <KeyboardAvoidingView
      style={[base.screen, styles.page]}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <View style={styles.mark}>
        <ShieldCheck size={24} color={palette.accent} />
      </View>
      <Text style={styles.title}>Enter your code</Text>
      <Text style={styles.sub}>
        Open your authenticator app and type the 6-digit code for Hypefy.
      </Text>

      <TextInput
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
      {error && <Text style={styles.error}>{error}</Text>}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Continue"
        accessibilityState={{ disabled: !ready, busy }}
        disabled={!ready}
        onPress={() => void verify()}
        style={[styles.primary, !ready && styles.off]}
      >
        {!loaded ? (
          <ActivityIndicator color={palette.accentInk} />
        ) : (
          <Text style={styles.primaryText}>{busy ? "Checking…" : "Continue"}</Text>
        )}
      </Pressable>

      <View style={styles.links}>
        <Text style={styles.note}>
          Lost your authenticator? Use a recovery code at app.hypefy.chat.
        </Text>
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
  },
  signOut: { flexDirection: "row", alignItems: "center", gap: 6 },
  signOutText: { color: palette.faint, fontFamily: family.semibold, fontSize: type.xs },
});
