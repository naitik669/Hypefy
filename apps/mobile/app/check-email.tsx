import { useEffect, useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { justSentWait } from "@hypefy/core/step-up";
import { cleanCode, codeBoxes, CODE_LENGTH, countdown, RESEND_SECONDS } from "@hypefy/core/signup-flow";
import { supabase } from "@/supabase";
import { siteOrigin } from "@/site";
import { routeAfterSignIn } from "@/auth/entry";
import { Big, FlowScreen, TextLink, Title } from "@/auth/flow/FlowScreen";
import { palette, family } from "@/theme";

/**
 * "Check your email": the code that finishes a sign-up, or signs someone in
 * without a password. The web's /check-email and /verify-2step, which are
 * one screen there too (CodeScreen).
 *
 * One line differs, forced by the platform. The sign-up email also has a
 * button, and it opens the website in a browser: that confirms the address
 * but cannot sign this app in, so the line says to come back and sign in.
 * On the web the same button finishes the sign-up by itself.
 */
export default function CheckEmail() {
  const params = useLocalSearchParams<{ email?: string; kind?: string }>();
  const email = params.email ?? "";
  const kind = params.kind === "signin" ? "signin" : "signup";
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // One was sent on the way here.
  const [wait, setWait] = useState(RESEND_SECONDS);

  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  function back() {
    if (router.canGoBack()) router.back();
    else router.replace(kind === "signup" ? "/signup" : "/signin");
  }

  async function verify() {
    if (busy || code.length < CODE_LENGTH) return;
    setBusy(true);
    setError(null);
    try {
      const { data, error: err } = await supabase.auth.verifyOtp({ email, token: code, type: "email" });
      if (err) {
        setError(
          err.code === "otp_expired" || /expired|invalid/i.test(err.message)
            ? "That code isn't right. Try the newest email."
            : err.message,
        );
        return;
      }
      router.dismissAll();
      router.replace(routeAfterSignIn(data.session));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    if (wait > 0) return;
    setError(null);
    setNotice(null);
    const { error: err } =
      kind === "signup"
        ? await supabase.auth.resend({ type: "signup", email, options: { emailRedirectTo: `${siteOrigin()}/auth/callback` } })
        : await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
    // One went out moments ago: it is in the inbox, so nothing failed.
    const early = justSentWait(err);
    if (early !== null) {
      setNotice("We just sent one. Use the newest email.");
      setWait(early);
      return;
    }
    if (err) {
      setError(err.message);
      return;
    }
    setCode("");
    setNotice("Sent. Use the newest email.");
    setWait(RESEND_SECONDS);
  }

  return (
    <FlowScreen
      step={kind === "signup" ? "verify" : undefined}
      onBack={back}
      footer={
        <>
          {/* Said to everyone, so it tells nobody whether the address was
              already registered: sign-up answers the same either way. */}
          <Text style={styles.help}>
            Nothing there? Look in spam.
            {kind === "signup" && (
              <>
                {" "}If the email only has a button, tap it, then come back and{" "}
                <Text accessibilityRole="link" onPress={() => router.replace("/signin")} style={styles.strong}>
                  sign in
                </Text>
                .
              </>
            )}
          </Text>
          <Big disabled={busy || code.length < CODE_LENGTH} onPress={() => void verify()}>
            {busy ? "Checking…" : "Verify"}
          </Big>
        </>
      }
    >
      <Title>Check your email</Title>
      <Text style={styles.sent}>
        We sent a code to <Text style={styles.strong}>{email}</Text>
      </Text>
      <View style={styles.boxes}>
        {codeBoxes(code).map((digit, i) => (
          <View key={i} style={[styles.box, i === code.length && styles.next, !!error && styles.bad]}>
            <Text style={styles.digit}>{digit}</Text>
          </View>
        ))}
        {/* One real field over the boxes, so pasting and the keyboard's own
            code suggestion both work. */}
        <TextInput
          accessibilityLabel="Code from the email"
          autoFocus
          keyboardType="number-pad"
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          caretHidden
          value={code}
          onChangeText={(t) => {
            setCode(cleanCode(t));
            setError(null);
          }}
          onSubmitEditing={() => void verify()}
          style={styles.field}
        />
      </View>
      {error ? (
        <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>
      ) : notice ? (
        <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text>
      ) : null}
      <View style={styles.links}>
        <TextLink strong="Change email" onPress={back} />
        <TextLink strong={wait > 0 ? undefined : "Send again"} disabled={wait > 0} onPress={() => void resend()}>
          {wait > 0 ? `Send again in ${countdown(wait)}` : undefined}
        </TextLink>
      </View>
    </FlowScreen>
  );
}

const styles = StyleSheet.create({
  sent: { color: "#b4b4b4", fontFamily: family.normal, fontSize: 16, lineHeight: 24 },
  strong: { color: palette.foreground, fontFamily: family.bold },
  boxes: { flexDirection: "row", gap: 8 },
  box: { flex: 1, height: 64, alignItems: "center", justifyContent: "center", borderRadius: 16, borderWidth: 2, borderColor: "#1a1a1a", backgroundColor: "#1a1a1a" },
  next: { borderColor: "#ffffff" },
  bad: { borderColor: "#f87171" },
  digit: { color: palette.foreground, fontFamily: family.extrabold, fontSize: 28 },
  field: { ...StyleSheet.absoluteFill, opacity: 0 },
  error: { color: "#fca5a5", fontFamily: family.semibold, fontSize: 14 },
  notice: { color: palette.accent, fontFamily: family.semibold, fontSize: 14 },
  links: { marginTop: -4, flexDirection: "row", justifyContent: "space-between" },
  help: { paddingBottom: 10, color: "#b4b4b4", fontFamily: family.normal, fontSize: 14, lineHeight: 21, textAlign: "center" },
});
