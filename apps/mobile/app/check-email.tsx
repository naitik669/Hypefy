import { useEffect, useState } from "react";
import { Linking, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Check, Mail } from "lucide-react-native";
import { isMember } from "@hypefy/core/member-code";
import { justSentWait } from "@hypefy/core/step-up";
import { CODE_LENGTH, countdown, inboxFor, RESEND_SECONDS } from "@hypefy/core/signup-flow";
import { supabase } from "@/supabase";
import { siteOrigin } from "@/site";
import { routeAfterSignIn } from "@/auth/entry";
import { CodeBoxes } from "@/auth/flow/CodeBoxes";
import { Postcard } from "@/auth/flow/Postcard";
import { readClaimedName } from "@/auth/signing-up";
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
  const [name] = useState(() => (kind === "signup" ? readClaimedName() : ""));
  const [code, setCode] = useState("");
  /** Where to go once the code is right: they see their card stamped first. */
  const [next, setNext] = useState<ReturnType<typeof routeAfterSignIn> | null>(null);
  const done = next !== null;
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

  function onward(to: ReturnType<typeof routeAfterSignIn>) {
    router.dismissAll();
    router.replace(to);
  }

  /** Runs by itself on the sixth digit, and from the button after a refusal. */
  async function verify(code: string) {
    if (busy || done || code.length < CODE_LENGTH) return;
    setBusy(true);
    setError(null);
    try {
      const { data, error: err } = await supabase.auth.verifyOtp({ email, token: code, type: "email" });
      if (err) {
        const wrong = err.code === "otp_expired" || /expired|invalid/i.test(err.message);
        // Emptied, so the next digit starts the right one. After anything else
        // the code may be fine, and stays for the button.
        if (wrong) setCode("");
        setError(wrong ? "That code isn't right. Try the newest email." : err.message);
        return;
      }
      const to = routeAfterSignIn(data.session);
      // A sign-up gets to see its card stamped. Signing in just goes in.
      if (kind === "signin") onward(to);
      else setNext(to);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    if (wait > 0 || done) return;
    setError(null);
    setNotice(null);
    const { error: err } =
      kind === "signup" && !isMember(email)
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

  // Only whoever could read the email gets this far, so now it can be said.
  const confirmed = isMember(email) ? "This email already has an account. You're back in it." : "That's it. Email confirmed.";
  const inbox = inboxFor(email);
  return (
    <FlowScreen
      step={kind === "signup" ? "verify" : undefined}
      onBack={back}
      footer={
        next ? (
          <View style={styles.done}>
            <View accessible accessibilityLiveRegion="polite" accessibilityLabel={confirmed} style={styles.confirmed}>
              <Check size={20} strokeWidth={3.4} color={palette.accent} />
              <Text style={styles.confirmedText}>{confirmed}</Text>
            </View>
            <Big onPress={() => onward(next)}>{isMember(email) ? "Go to Home" : "Make your profile"}</Big>
          </View>
        ) : (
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
            {code.length === CODE_LENGTH ? (
              <Big disabled={busy} onPress={() => void verify(code)}>
                {busy ? "Checking…" : "Verify"}
              </Big>
            ) : (
              inbox && (
                <Big
                  kind="quiet"
                  icon={<Mail size={20} color={palette.foreground} />}
                  onPress={() => void Linking.openURL(inbox).catch(() => setError("Couldn't open that. Open your email app instead."))}
                >
                  Open my email
                </Big>
              )
            )}
            <TextLink strong="Change it" onPress={back}>
              Wrong address?
            </TextLink>
          </>
        )
      }
    >
      <Title>Check your email.</Title>
      <Text style={styles.sent}>
        We sent six digits to <Text style={styles.strong}>{email}</Text>
      </Text>
      <CodeBoxes
        label="Code from the email"
        value={code}
        onChange={(digits) => {
          if (done || busy) return;
          setCode(digits);
          setError(null);
          void verify(digits);
        }}
        onEnter={() => void verify(code)}
        error={error}
        done={done}
        aside={
          <TextLink strong={wait > 0 ? undefined : "Send again"} disabled={wait > 0 || done} onPress={() => void resend()}>
            {wait > 0 ? `Send again in ${countdown(wait)}` : undefined}
          </TextLink>
        }
      />
      {!!notice && !error && !done && (
        <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text>
      )}
      <View style={styles.picture}>
        <Postcard name={done && isMember(email) ? "" : name} digits={code.length} done={done} />
      </View>
    </FlowScreen>
  );
}

const styles = StyleSheet.create({
  sent: { marginTop: -4, color: "#b4b4b4", fontFamily: family.normal, fontSize: 15, lineHeight: 22 },
  strong: { color: palette.foreground, fontFamily: family.bold },
  notice: { marginTop: -4, color: "#d4d4d4", fontFamily: family.semibold, fontSize: 14 },
  picture: { alignItems: "center", paddingVertical: 24 },
  done: { gap: 12 },
  confirmed: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  confirmedText: { flexShrink: 1, color: palette.foreground, fontFamily: family.extrabold, fontSize: 17 },
  help: { paddingBottom: 10, color: "#b4b4b4", fontFamily: family.normal, fontSize: 14, lineHeight: 21, textAlign: "center" },
});
