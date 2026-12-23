import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { supabase } from "@/supabase";
import { cleanCode, findTotpFactor, verifyCode } from "@/auth/second-factor";
import { passEmailStep, type EmailStepAuth, type EmailStepDb } from "@hypefy/core/email-step";
import { emailStepOn } from "@hypefy/core/mfa-gate";
import { spendBackupCode, type ProofDb } from "@hypefy/core/session-proofs";
import { resendLabel, sendStepUpCode } from "@hypefy/core/step-up";
import { useCountdown } from "@/auth/useCountdown";
import { readSignInPerson, type PersonDb, type SignInPerson } from "@hypefy/core/sign-in-person";
import { createSideClient } from "@/auth/side";
import { Field } from "@/auth/flow/Field";
import { Big, FlowScreen, Message, TextLink } from "@/auth/flow/FlowScreen";
import { PersonName, PersonPhoto, personBanner } from "@/auth/flow/Person";
import { palette, family } from "@/theme";

/**
 * /verify-2fa, as the web has it: where a session that has not cleared its
 * second factor lands, after a password or Google sign-in and at launch
 * (src/auth/entry.ts decides). It carries on from the password page: the same
 * banner, photo and name, and one lit field. "Not you?" signs out, because this
 * session cannot reach Settings. Back does nothing special until a backup code
 * is being typed: a slip on Android's Back must not sign anyone out.
 *
 * A backup code works here too: it lets this session in, and two-step stays on.
 *
 * Not here: a guard on every screen. The web checks each request;
 * the phone checks at launch and at every sign-in, which are the only ways
 * an aal1 session reaches the app. A push notification tapped while this
 * screen is up could still open a screen behind it. The
 * database is what enforces it (0241): it refuses this session either way.
 */
export default function Verify2fa() {
  const [factorId, setFactorId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [misses, setMisses] = useState(0);
  /** Null until it is known which code to ask for. */
  const [mode, setMode] = useState<"totp" | "email" | "recovery" | null>(null);
  const [person, setPerson] = useState<SignInPerson | null>(null);
  /** Counts up to ask again which codes there are, after that failed. */
  const [tries, setTries] = useState(0);
  const [recoveryCode, setRecoveryCode] = useState("");

  /** The address codes go to, when they are on for this account. */
  const [email, setEmail] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [wait, startWait] = useCountdown();

  const sendCode = useCallback(async (address: string) => {
    setError(null);
    const result = await sendStepUpCode(supabase.auth, address).catch(() => ({
      ok: false as const,
      error: "Couldn't send the code. Try again in a minute.",
    }));
    setSent(result.ok);
    if (result.ok) startWait(result.wait);
    else setError(result.error);
  }, [startWait]);

  useEffect(() => {
    let cancelled = false;
    /*
     * Their photo and name, as the password page had them. Asked as nobody:
     * until the code is in, the database refuses this session everything,
     * their own profile included.
     */
    void supabase.auth.getSession().then(async (here) => {
      const id = here.data.session?.user?.id;
      const found = id ? await readSignInPerson(createSideClient() as unknown as PersonDb, "id", id) : null;
      if (!cancelled) setPerson(found);
    }).catch(() => {});
    // Which ways in there are could not be read. Say so, rather than show a
    // screen that asks for a code nobody was sent.
    const unknown = () => {
      if (!cancelled) setError("Couldn't reach Hypefy. Check your connection and try again.");
    };
    void Promise.all([findTotpFactor(supabase.auth), supabase.auth.getUser()])
      .then(([id, who]) => {
        if (cancelled) return;
        if (who.error) return unknown();
        setFactorId(id);
        const address = emailStepOn(who.data.user) ? (who.data.user?.email ?? null) : null;
        setEmail(address);
        // The only way in is the email, so it goes at once. With an
        // authenticator as well, it waits to be asked for.
        const byEmail = !!address && !id;
        setMode(byEmail ? "email" : "totp");
        if (byEmail) void sendCode(address);
      })
      .catch(unknown);
    return () => {
      cancelled = true;
    };
  }, [sendCode, tries]);

  async function verifyEmail() {
    if (!email || code.length < 6 || busy) return;
    setBusy(true);
    setError(null);
    const problem = await passEmailStep(
      supabase.auth as unknown as EmailStepAuth,
      supabase as unknown as EmailStepDb,
      email,
      code,
    ).catch(() => "Couldn't reach Hypefy. Check your connection and try again.");
    setBusy(false);
    if (problem) {
      setError(problem);
      setCode("");
      return;
    }
    router.replace("/");
  }

  function show(next: "totp" | "email" | "recovery") {
    setMode(next);
    setError(null);
    setCode("");
    if (next === "email" && email && !sent) void sendCode(email);
  }

  async function verify() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await verifyCode(supabase.auth, factorId, code, misses);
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
    const problem = await spendBackupCode(supabase as unknown as ProofDb, recoveryCode);
    setBusy(false);
    if (problem) {
      setError(problem);
      return;
    }
    // Two-step stays on. The entry router asks the database, which knows.
    router.replace("/");
  }

  async function signOut() {
    await supabase.auth.signOut().catch(() => {});
    router.replace("/onboarding");
  }

  const ready =
    mode === "recovery" ? !!recoveryCode.trim() : mode === "email" ? code.length >= 6 && !!email : code.length === 6 && !!factorId;

  function submit() {
    if (busy || !ready) return;
    void (mode === "recovery" ? recover() : mode === "email" ? verifyEmail() : verify());
  }

  const typed = (next: string) => {
    setCode(next);
    setError(null);
  };
  const backToCode = () => show(factorId ? "totp" : "email");

  return (
    <FlowScreen
      onBack={mode === "recovery" ? backToCode : undefined}
      top={personBanner(person)}
      footer={
        mode ? (
          <Big disabled={busy || !ready} onPress={submit}>{busy ? "Checking…" : "Continue"}</Big>
        ) : error ? (
          <Big
            onPress={() => {
              setError(null);
              setTries((n) => n + 1);
            }}
          >
            Try again
          </Big>
        ) : undefined
      }
    >
      {person && <PersonPhoto person={person} onLeave={() => void signOut()} />}
      <View>
        <PersonName>{person ? `Hi, ${person.name}` : "One more step"}</PersonName>
        <Text style={styles.sub}>
          {mode === "totp" ? (
            "Open your authenticator app and type the code for Hypefy."
          ) : mode === "recovery" ? (
            "Enter one of your backup codes. Each one works once."
          ) : mode === "email" && sent ? (
            <>
              We sent a code to <Text style={styles.strong}>{email}</Text>.
            </>
          ) : mode === "email" && !error ? (
            "We're emailing you a code."
          ) : null}
        </Text>
      </View>

      {mode === "email" && (
        <Field
          key="email"
          code
          label="Code from your email"
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="one-time-code"
          autoFocus
          // Eight on live. Six is let through too: it is a setting in Supabase.
          placeholder="8 digits"
          value={code}
          onChange={(t) => typed(t.replace(/\D/g, "").slice(0, 8))}
          onSubmitEditing={submit}
          error={error}
        />
      )}
      {mode === "totp" && (
        <Field
          key="totp"
          code
          label="Code from your app"
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="one-time-code"
          autoFocus
          placeholder="6 digits"
          value={code}
          onChange={(t) => typed(cleanCode(t))}
          onSubmitEditing={submit}
          error={error}
        />
      )}
      {mode === "recovery" && (
        <Field
          key="recovery"
          code
          label="Backup code"
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus
          placeholder="xxxxx-xxxxx"
          value={recoveryCode}
          onChange={(t) => {
            setRecoveryCode(t);
            setError(null);
          }}
          onSubmitEditing={submit}
          error={error}
        />
      )}
      {!mode && error && <Message>{error}</Message>}

      {mode && (
        <View style={styles.links}>
          {mode === "recovery" ? (
            <TextLink strong="Back to entering a code" onPress={backToCode} />
          ) : (
            <TextLink strong="Use a backup code" onPress={() => show("recovery")} />
          )}
          {mode === "email" && (
            <TextLink disabled={wait > 0} strong={resendLabel(wait)} onPress={() => email && void sendCode(email)} />
          )}
          {mode === "totp" && email && <TextLink strong="Email me a code instead" onPress={() => show("email")} />}
          {mode === "email" && factorId && <TextLink strong="Use your authenticator app instead" onPress={() => show("totp")} />}
        </View>
      )}
      {!person && <TextLink strong="Not you?" onPress={() => void signOut()} />}
    </FlowScreen>
  );
}

const styles = StyleSheet.create({
  sub: { marginTop: 6, color: "#b4b4b4", fontFamily: family.normal, fontSize: 16, lineHeight: 24 },
  strong: { color: palette.foreground, fontFamily: family.bold },
  links: { marginTop: -8, flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", columnGap: 16 },
});
