import { useEffect, useState, type ReactNode } from "react";
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { router } from "expo-router";
import { Check } from "lucide-react-native";
import * as SecureStore from "expo-secure-store";
import { siteOrigin } from "@/site";
import { supabase } from "@/supabase";
import { Big, FlowScreen, Title } from "@/auth/flow/FlowScreen";
import { checkInviteCode, hasPass, passedBefore, rememberPass, type PassStore } from "@/auth/gate";
import { base, palette, family } from "@/theme";

/** How long the ticket says "You're in" before the screen opens. */
const WELCOME_MS = 800;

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
 * The ticket is the web's GateCard, word for word: the code is typed on the
 * ticket itself, which turns pink for a wrong one.
 */
export function Gate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<"reading" | "wall" | "open">("reading");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [welcome, setWelcome] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      let pass = await hasPass(store);
      if (!pass) {
        const { data, error: unread } = await supabase.auth.getUser();
        pass = !unread && passedBefore(data.user);
        if (pass) await rememberPass(store);
      }
      if (!cancelled) setState(pass ? "open" : "wall");
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function submit() {
    if (busy || welcome || !code.trim()) return;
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
    setWelcome(true);
    setTimeout(() => setState("open"), WELCOME_MS);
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
    <FlowScreen
      onBack={() => (router.canGoBack() ? router.back() : router.replace("/onboarding"))}
      footer={
        <>
          {!welcome && (
            <View style={styles.others}>
              {/* Leaves the app for the browser: without a code there is nothing here to come back to until launch. */}
              <Pressable accessibilityRole="link" onPress={() => void Linking.openURL("https://hypefy.chat").catch(() => {})} style={styles.other}>
                <Text style={styles.otherText}>Join the waitlist</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={() => router.replace("/signin")} style={styles.other}>
                <Text style={styles.otherText}>Sign in</Text>
              </Pressable>
            </View>
          )}
          <Big disabled={busy || !code.trim()} onPress={() => void submit()}>
            {busy ? "Checking…" : "Continue"}
          </Big>
        </>
      }
    >
      <Title>Got an invite?</Title>
      <View style={styles.around}>
        <View style={[styles.ticket, !!error && styles.wrong]}>
          <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={styles.top}>
            <Text style={styles.small}>Hypefy.</Text>
            <Text style={styles.small}>Admit one</Text>
          </View>
          <Text style={styles.saved}>Someone saved{"\n"}you a spot.</Text>
          <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={styles.tear}>
            <View style={styles.dashes} />
            <View style={[styles.hole, styles.holeLeft]} />
            <View style={[styles.hole, styles.holeRight]} />
          </View>
          <Text importantForAccessibility="no" accessibilityElementsHidden style={styles.small}>Your code</Text>
          <TextInput
            accessibilityLabel="Your code"
            autoFocus
            autoComplete="off"
            autoCapitalize="characters"
            autoCorrect={false}
            spellCheck={false}
            editable={!welcome}
            value={code}
            onChangeText={(t) => {
              setCode(t.toUpperCase());
              setError(null);
            }}
            onSubmitEditing={() => void submit()}
            returnKeyType="go"
            placeholder="Type it here"
            placeholderTextColor="rgba(10, 10, 10, 0.69)"
            cursorColor="#0a0a0a"
            selectionColor="#0a0a0a"
            underlineColorAndroid="transparent"
            style={[styles.code, code.length > 10 && styles.longCode, !code && styles.noCode]}
          />
          <Text accessibilityLiveRegion="polite" style={styles.says}>
            {error ?? (welcome ? "You're in. Welcome." : "Capitals or not, it works")}
          </Text>
          {welcome && (
            <View style={styles.in}>
              <Check size={24} strokeWidth={3.4} color={palette.accent} />
            </View>
          )}
        </View>
      </View>
    </FlowScreen>
  );
}

const INK = "#0a0a0a";
const styles = StyleSheet.create({
  others: { flexDirection: "row", gap: 12, paddingBottom: 6 },
  other: { flex: 1, height: 48, alignItems: "center", justifyContent: "center", borderRadius: 15, backgroundColor: "#1e1e1e" },
  otherText: { color: palette.foreground, fontFamily: family.bold, fontSize: 14 },
  around: { paddingHorizontal: 6, paddingVertical: 10 },
  ticket: { borderRadius: 28, backgroundColor: palette.accent, paddingHorizontal: 24, paddingVertical: 20, transform: [{ rotate: "-2deg" }] },
  wrong: { backgroundColor: "#f3a6a6" },
  top: { flexDirection: "row", justifyContent: "space-between" },
  small: { color: INK, fontFamily: family.bold, fontSize: 14, lineHeight: 20 },
  saved: { marginTop: 12, color: INK, fontFamily: family.extrabold, fontSize: 30, lineHeight: 35, letterSpacing: -1 },
  tear: { height: 3, marginHorizontal: -24, marginTop: 18, marginBottom: 16 },
  // Android draws a dashed line only as a whole border, so the rest of it is cut off.
  dashes: { height: 3, borderWidth: 3, borderStyle: "dashed", borderColor: "rgba(10, 10, 10, 0.4)" },
  hole: { position: "absolute", top: -12, width: 28, height: 28, borderRadius: 14, backgroundColor: palette.background },
  holeLeft: { left: -14 },
  holeRight: { right: -14 },
  code: { height: 44, margin: 0, padding: 0, color: INK, fontFamily: family.extrabold, fontSize: 34, letterSpacing: 2, includeFontPadding: false },
  longCode: { fontSize: 24, letterSpacing: 0 },
  noCode: { letterSpacing: 0 },
  says: { marginTop: 4, color: INK, fontFamily: family.semibold, fontSize: 14, lineHeight: 20 },
  in: { position: "absolute", right: 24, bottom: 48, width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 14, backgroundColor: INK },
});
