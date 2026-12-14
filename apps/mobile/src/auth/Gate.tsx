import { useEffect, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import * as SecureStore from "expo-secure-store";
import { siteOrigin } from "@/site";
import { checkInviteCode, hasPass, rememberPass, type PassStore } from "@/auth/gate";
import { base, palette, type, family } from "@/theme";

/** expo-secure-store as the pass store. */
const store: PassStore = {
  get: (k) => SecureStore.getItemAsync(k),
  set: (k, v) => SecureStore.setItemAsync(k, v),
};

/**
 * Stands in front of sign-in and sign-up until a code has been accepted,
 * as the web's proxy rewrites both to /gate. Wrapping rather than
 * redirecting is the web's reasoning too: the screen that was asked for is
 * the one that appears once the code is in.
 *
 * The card is the web's GateCard: the wordmark, "Invite only.", the same
 * copy, one field, Continue, "No code?", and Join the waitlist, which opens
 * hypefy.chat in the browser (the web's own comment says leaving the app
 * is the right outcome there). The frosted glass is the AuthCard's, which
 * this app does not draw yet either; see AuthCard.
 */
export function Gate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<"reading" | "wall" | "open">("reading");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void hasPass(store).then((pass) => {
      if (!cancelled) setState(pass ? "open" : "wall");
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function submit() {
    if (busy || !code.trim()) return;
    setBusy(true);
    setError(null);
    const result = await checkInviteCode(fetch as never, siteOrigin(), code);
    if (!result.ok) {
      setError(result.error);
      setBusy(false);
      return;
    }
    await rememberPass(store);
    setBusy(false);
    setState("open");
  }

  if (state === "open") return <>{children}</>;
  if (state === "reading") {
    return (
      <View style={[base.screen, base.centre]}>
        <ActivityIndicator color={palette.accent} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={[styles.page]}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <View style={styles.card}>
        <Text style={styles.wordmark}>
          Hypefy<Text style={styles.dot}>.</Text>
        </Text>
        <Text style={styles.title}>
          Invite only<Text style={styles.dot}>.</Text>
        </Text>
        <Text style={styles.body}>
          Hypefy isn{"’"}t open to everyone yet. Enter your invite code to get in, or join the
          waitlist and we{"’"}ll email you the day it opens.
        </Text>

        <TextInput
          accessibilityLabel="Invite code"
          autoFocus
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          placeholder="Invite code"
          placeholderTextColor={palette.faint}
          value={code}
          onChangeText={setCode}
          onSubmitEditing={() => void submit()}
          style={[styles.input, code.length > 0 && styles.inputSpaced]}
        />

        {error ? (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Continue"
          accessibilityState={{ disabled: busy || !code.trim(), busy }}
          disabled={busy || !code.trim()}
          onPress={() => void submit()}
          style={[styles.primary, (busy || !code.trim()) && styles.off]}
        >
          <Text style={styles.primaryText}>{busy ? "Checking…" : "Continue"}</Text>
        </Pressable>

        <View style={styles.divider}>
          <View style={styles.rule} />
          <Text style={styles.noCode}>NO CODE?</Text>
          <View style={styles.rule} />
        </View>

        <Pressable
          accessibilityRole="link"
          accessibilityLabel="Join the waitlist"
          onPress={() => void Linking.openURL("https://hypefy.chat")}
          style={styles.secondary}
        >
          <Text style={styles.secondaryText}>Join the waitlist</Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: "#000000", justifyContent: "center", paddingHorizontal: 20 },
  card: {
    borderRadius: 28,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.10)",
    backgroundColor: "rgba(255,255,255,0.04)",
    padding: 28,
  },
  wordmark: { color: "rgba(255,255,255,0.6)", fontFamily: family.extrabold, fontSize: 15, letterSpacing: -0.3 },
  dot: { color: palette.accent },
  title: { marginTop: 20, color: palette.foreground, fontFamily: family.extrabold, fontSize: 22, letterSpacing: -0.4 },
  body: { marginTop: 8, color: palette.muted, fontFamily: family.normal, fontSize: type.sm, lineHeight: 21 },
  input: {
    marginTop: 24,
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.05)",
    backgroundColor: "rgba(255,255,255,0.06)",
    paddingHorizontal: 16,
    color: palette.foreground,
    fontFamily: family.normal,
    fontSize: type.base,
  },
  // tracking-widest on the typed code, normal on the placeholder.
  inputSpaced: { letterSpacing: 1.6 },
  error: {
    marginTop: 12,
    borderRadius: 8,
    backgroundColor: "rgba(255,69,69,0.1)",
    paddingHorizontal: 12,
    paddingVertical: 8,
    color: palette.danger,
    fontFamily: family.normal,
    fontSize: type.xs,
  },
  primary: {
    marginTop: 16,
    height: 48,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#ffffff",
  },
  off: { opacity: 0.6 },
  primaryText: { color: "#000000", fontFamily: family.semibold, fontSize: type.sm },
  divider: { marginVertical: 20, flexDirection: "row", alignItems: "center", gap: 12 },
  rule: { flex: 1, height: 1, backgroundColor: "rgba(255,255,255,0.10)" },
  noCode: { color: palette.faint, fontFamily: family.semibold, fontSize: 11, letterSpacing: 1.6 },
  secondary: {
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.15)",
    backgroundColor: "rgba(255,255,255,0.03)",
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryText: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm },
});
