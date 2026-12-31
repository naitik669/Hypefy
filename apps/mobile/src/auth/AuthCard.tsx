import { useCallback, useState } from "react";
import { Linking, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { router } from "expo-router";
import { Check, Mail } from "lucide-react-native";
import { sendResetLink } from "@hypefy/core/password-reset";
import { justSentWait } from "@hypefy/core/step-up";
import {
  EMAIL_PROBLEM,
  MIN_AGE,
  MIN_PASSWORD,
  SHORT_PASSWORD,
  addressProblem,
  ageFromDob,
  googleMissing,
  looksLikeEmail,
  signupMissing,
} from "@hypefy/core/signup-check";
import { mailMember } from "@hypefy/core/member-code";
import { fitName } from "@hypefy/core/name-width";
import { NAME_RULES } from "@hypefy/core/signup-flow";
import { readSignInPerson, type PersonDb, type SignInPerson } from "@hypefy/core/sign-in-person";
import { owesConfirming, readSignInName, signInWithName, typedEmail } from "@hypefy/core/username-signin";
import { nativeReturnUrl } from "@hypefy/core/native-auth-link";
import { tolerate } from "@hypefy/core/query";
import { supabase } from "@/supabase";
import { routeAfterSignIn } from "@/auth/entry";
import { createSideClient } from "@/auth/side";
import { siteOrigin } from "@/site";
import { palette, family } from "@/theme";
import { GoogleGlyph } from "@/auth/GoogleGlyph";
import { DobField } from "@/auth/DobField";
import { Field } from "@/auth/flow/Field";
import { NameIdeas } from "@/auth/flow/NameIdeas";
import { Big, FlowScreen, Message, PhoneSoon, Sub, TextLink, Title, WayTabs } from "@/auth/flow/FlowScreen";
import { PersonName, PersonPhoto, personBanner } from "@/auth/flow/Person";
import { WallTop } from "@/auth/flow/PhotoWall";
import { keepBirthday, keepClaimedName } from "@/auth/signing-up";
import { Sheet } from "@/library/Sheet";
import { useUsernameCheck } from "@/onboarding/useUsernameCheck";

/**
 * Sign up (claim a name, then the account) and sign in (who you are, then
 * the password): the web's AuthCard on a phone, word for word.
 *
 * What is SHARED rather than reimplemented is the part that matters most:
 * `signupMissing`, `MIN_PASSWORD`, `MIN_AGE` and `ageFromDob` all come from
 * @hypefy/core, so the password floor and the age gate are one rule for
 * both clients rather than two that agree today.
 *
 * Google goes out through the SITE's callback, not straight to the app's
 * own scheme — `nativeReturnUrl` says why — and comes back as a deep link
 * carrying a code, which app/auth/callback.tsx exchanges. No new native
 * module: `Linking.openURL` hands the URL to the system browser, which is
 * also where any Google session the person already has lives.
 *
 * Deliberately NOT here:
 *
 *  - E2EE's recovery-code screen. The flag is off and parked.
 */

type Mode = "signin" | "signup";

/** `onExit` is where Back goes when this was opened from a list of accounts (AddAccount). */
export function AuthCard({ mode, onExit }: { mode: Mode; onExit?: () => void }) {
  const [step, setStep] = useState<"first" | "second">("first");
  const [way, setWay] = useState<"phone" | "name">("name");
  const claim = useUsernameCheck();
  const { width } = useWindowDimensions();
  const [person, setPerson] = useState<SignInPerson | null>(null);
  const [looking, setLooking] = useState(false);
  /** Asking for the email a code or a reset link goes to. */
  const [sheet, setSheet] = useState<"code" | "reset" | null>(null);
  const [mailTo, setMailTo] = useState("");

  // On sign-in this holds whatever is in "Username or email".
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  /** They have been in the email field and left it, so what is wrong with it can be said there. */
  const [emailLeft, setEmailLeft] = useState(false);
  const [passwordLeft, setPasswordLeft] = useState(false);
  const [dob, setDob] = useState("");
  const [consent, setConsent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [otpLoading, setOtpLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const age = ageFromDob(dob);
  const signupBlocked = mode === "signup" && (!consent || age === null || age < MIN_AGE);
  const missing = mode === "signup" ? signupMissing({ email, password, dob, age, consent }) : null;
  const emailBad = emailLeft && !!email.trim() && !looksLikeEmail(email);

  const submit = useCallback(async () => {
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      if (mode === "signin") {
        const { data: signedIn, error: err } = await signInWithName({
          auth: supabase.auth,
          transport: (url, init) => fetch(url, init),
          site: siteOrigin(),
          name: email,
          password,
        });
        if (err) {
          // A sign-up left before its code was typed. The password was right,
          // so send a new code and carry on from there.
          const address = typedEmail(email);
          if (address && owesConfirming(err)) {
            await supabase.auth.resend({ type: "signup", email: address, options: { emailRedirectTo: `${siteOrigin()}/auth/callback` } });
            router.push({ pathname: "/check-email", params: { email: address, kind: "signup" } });
            return;
          }
          setError(err.message);
          return;
        }
        // Spend the password and forget it.
        setPassword("");
        // A two-factor account is not signed in yet: the code comes first.
        router.replace(routeAfterSignIn(signedIn.session));
        return;
      }

      // The same three gates the web applies, in the same order, before an
      // account is created rather than after.
      if (age === null || age < MIN_AGE) {
        setError(`You must be at least ${MIN_AGE} years old to use Hypefy.`);
        return;
      }
      if (!consent) {
        setError("Please accept the Terms, Privacy Policy, and Community Guidelines.");
        return;
      }
      if (password.length < MIN_PASSWORD) {
        setError(`Use at least ${MIN_PASSWORD} characters for your password.`);
        return;
      }

      const { data, error: err } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: `${siteOrigin()}/auth/callback`,
          data: { date_of_birth: dob, age_confirmed: true, claimed_username: claim.username },
        },
      });
      if (err) {
        // Confirmations off: Supabase says so explicitly, and the web
        // sends the person to sign in with the address prefilled.
        if (/already registered|already exists|already in use/i.test(err.message)) {
          setError("That email is already registered. Sign in to continue.");
          return;
        }
        setError(err.message);
        return;
      }
      /*
       * The password stays in the field until this screen goes: "Wrong
       * address? Change it" comes back here, and typing it again was a surprise.
       *
       * Confirmations on: Supabase answers for an existing address exactly
       * as it would for a new one — a user with no identities and no email
       * sent — which is deliberate, so that typing an address cannot reveal
       * whether its owner is on Hypefy. Both outcomes get the same words
       * here for the same reason the web gives them the same screen.
       */
      if (data.session) {
        router.replace(routeAfterSignIn(data.session));
        return;
      }
      // Six digits really are sent, to the only person who can read them: a
      // code that signs the member in. The screen says the same to everyone.
      if (data.user && (data.user.identities?.length ?? 0) === 0) await mailMember(supabase.auth, email.trim());
      router.push({ pathname: "/check-email", params: { email: email.trim(), kind: "signup" } });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }, [mode, email, password, dob, age, consent, claim.username]);

  /** Who is signing in. An email is never looked up: the answer would say whether it has an account. */
  async function nextToPassword() {
    setError(null);
    const who = readSignInName(email);
    if (who.kind === "empty") {
      setError("Enter your username or email.");
      return;
    }
    let found: SignInPerson | null = null;
    if (who.kind === "username") {
      setLooking(true);
      found = await readSignInPerson(supabase as unknown as PersonDb, "username", who.username);
      setLooking(false);
    }
    setPerson(found);
    setStep("second");
  }

  function nextToAccount() {
    if (claim.status === "offline") claim.recheck();
    if (!claim.ready) return;
    keepClaimedName(claim.username);
    setError(null);
    setStep("second");
  }

  /** The email the sheet starts with: what they typed, unless that was a username. */
  function openSheet(which: "code" | "reset") {
    setError(null);
    setMailTo(typedEmail(email) ?? "");
    setSheet(which);
  }

  const emailCode = useCallback(async () => {
    const address = typedEmail(mailTo);
    const bad = addressProblem(address);
    if (bad) {
      setError(bad);
      return;
    }
    setError(null);
    setOtpLoading(true);
    try {
      const { error: err } = await supabase.auth.signInWithOtp({
        email: address,
        options: { shouldCreateUser: false },
      });
      // One that went out moments ago is still good: go and type it.
      if (err && justSentWait(err) === null) {
        setError(err.message);
        return;
      }
      setSheet(null);
      router.push({ pathname: "/check-email", params: { email: address, kind: "signin" } });
    } finally {
      setOtpLoading(false);
    }
  }, [mailTo]);

  const forgotPassword = useCallback(async () => {
    const address = typedEmail(mailTo);
    const bad = addressProblem(address);
    if (bad) {
      setError(bad);
      return;
    }
    setError(null);
    setOtpLoading(true);
    try {
      // The link opens the website, so the new password is set there.
      const problem = await sendResetLink(createSideClient().auth, siteOrigin(), address);
      if (problem) {
        setError(problem);
        return;
      }
      // The one that did not work.
      setPassword("");
      setSheet(null);
      setNotice(`Password reset link sent to ${address}. Nothing there? Look in spam.`);
    } finally {
      setOtpLoading(false);
    }
  }, [mailTo]);

  const google = useCallback(async () => {
    setError(null);
    /*
     * The same age and consent gate as the form, and said rather than
     * enforced by a dead button: the web's own comment makes the point
     * that a greyed-out Google button beside untouched fields reads as
     * "Google signup is broken".
     */
    if (mode === "signup") {
      const waiting = googleMissing({ age, consent });
      if (waiting) {
        setError(waiting);
        return;
      }
    }
    // The account comes back with neither of these; the callback puts them in.
    keepBirthday(mode === "signup" ? dob : "");
    setGoogleLoading(true);
    try {
      const { data, error: err } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: nativeReturnUrl(siteOrigin()),
          // The URL is wanted, not a navigation: there is no browser here
          // to redirect, and supabase-js would otherwise try.
          skipBrowserRedirect: true,
        },
      });
      if (err || !data?.url) {
        setError(err?.message ?? "Could not start Google sign-in.");
        return;
      }
      const opened = await Linking.canOpenURL(data.url);
      if (!opened) {
        setError("No browser is available to sign in with Google.");
        return;
      }
      await Linking.openURL(data.url);
      // The browser has it now. The deep link back into the app is what
      // finishes this, so nothing else happens here.
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start Google sign-in.");
    } finally {
      setGoogleLoading(false);
    }
  }, [mode, age, consent, dob]);

  const leave = useCallback(() => (onExit ? onExit() : router.canGoBack() ? router.back() : router.replace("/onboarding")), [onExit]);
  const toFirst = useCallback(() => {
    setError(null);
    setNotice(null);
    // Signing in as somebody else is another password. Signing up is not.
    if (mode === "signin") setPassword("");
    setStep("first");
  }, [mode]);

  const messages = (
    <>
      {notice && <Message good>{notice}</Message>}
      {error && !sheet && <Message>{error}</Message>}
    </>
  );
  const googleButton = (
    <Big kind="quiet" icon={<GoogleGlyph size={18} />} disabled={googleLoading} onPress={() => void google()}>
      {googleLoading ? "Redirecting…" : "Continue with Google"}
    </Big>
  );

  if (mode === "signup" && step === "first") {
    const offline = claim.status === "offline";
    const shown = `@${claim.username || "yourname"}`;
    const taken = claim.status === "taken" || claim.status === "invalid";
    return (
      <FlowScreen
        step="claim"
        onBack={leave}
        top={<WallTop />}
        footer={
          way === "phone" ? (
            <Big onPress={() => setWay("name")}>Use a username</Big>
          ) : (
            <>
              <Big disabled={!claim.ready && !offline} onPress={nextToAccount}>
                {offline ? "Check again" : "Next"}
              </Big>
              <TextLink strong="Sign in" onPress={() => router.replace("/signin")}>
                Have an account?
              </TextLink>
            </>
          )
        }
      >
        <View style={styles.wallGapSmall} />
        <Title>Claim your name.</Title>
        <Sub>How people find you, and how you sign in.</Sub>
        <WayTabs way={way} onChange={setWay} other="Username" />
        {way === "phone" ? (
          <PhoneSoon>Soon you can join with just your number. For now, start with a username.</PhoneSoon>
        ) : (
        <>
        {/* Lime is for a name they can have. */}
        <Text
          numberOfLines={1}
          allowFontScaling={false}
          importantForAccessibility="no"
          style={[styles.claimed, !claim.username ? styles.unclaimed : taken && styles.taken, { fontSize: fitName(shown, width - 54, 52, -0.05) }]}
        >
          {shown}
        </Text>
        <Field
          label="Username"
          prefix="@"
          value={claim.username}
          onChange={(v) => claim.change(v)}
          placeholder="@yourname"
          error={claim.problem}
          note={claim.lost ? NAME_RULES : claim.ready ? "It's yours if you want it." : claim.status === "checking" ? "Checking…" : null}
          ok={claim.ready}
          autoComplete="username-new"
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          returnKeyType="next"
          onSubmitEditing={nextToAccount}
        />
        <NameIdeas name={claim} />
        </>
        )}
      </FlowScreen>
    );
  }

  if (mode === "signup") {
    return (
      <FlowScreen
        step="account"
        onBack={toFirst}
        footer={
          <>
            {missing && !loading && <Text style={styles.missing}>{missing}</Text>}
            <Big disabled={loading || signupBlocked || !!missing} onPress={() => void submit()}>
              {loading ? "Please wait…" : "Create account"}
            </Big>
            <TextLink strong="Sign in" onPress={() => router.replace("/signin")}>
              Have an account?
            </TextLink>
          </>
        }
      >
        <Title>Now your account.</Title>
        <View style={styles.card}>
          <View style={styles.cardText}>
            <Text numberOfLines={1} style={styles.cardName}>@{claim.username}</Text>
            <Text style={styles.cardSub}>Yours once you finish</Text>
          </View>
          <Check size={22} strokeWidth={3} color={palette.accent} />
          <Pressable accessibilityRole="button" onPress={toFirst} style={styles.change}>
            <Text style={styles.changeText}>Change</Text>
          </Pressable>
        </View>
        {/* Not greyed out: a dead button beside an untouched birthday reads
            as "Google is broken", so pressing it says what is missing. */}
        {googleButton}
        {messages}
        <View style={styles.or}>
          <View style={styles.rule} />
          <Text style={styles.orText}>or use your email</Text>
          <View style={styles.rule} />
        </View>
        <Field
          label="Email"
          keyboardType="email-address"
          autoComplete="email"
          autoCapitalize="none"
          autoCorrect={false}
          editable={!loading}
          placeholder="you@example.com"
          value={email}
          onChange={setEmail}
          onBlur={() => setEmailLeft(true)}
          error={emailBad ? EMAIL_PROBLEM : null}
          ok={looksLikeEmail(email)}
        />
        <Field
          label="Password"
          secret
          autoComplete="new-password"
          autoCapitalize="none"
          editable={!loading}
          value={password}
          onChange={setPassword}
          onBlur={() => setPasswordLeft(true)}
          error={passwordLeft && password.length > 0 && password.length < MIN_PASSWORD ? SHORT_PASSWORD : null}
          note={`${MIN_PASSWORD} or more characters`}
          met={password.length >= MIN_PASSWORD}
        />
        <View>
          <DobField
            value={dob}
            onChange={(v) => {
              setDob(v);
              setError(null);
            }}
            editable={!loading}
          />
          {age !== null && age < MIN_AGE ? (
            <Text accessibilityLiveRegion="polite" style={[styles.why, styles.tooYoung]}>You must be at least {MIN_AGE} years old to use Hypefy.</Text>
          ) : (
            <Text style={styles.why}>Only you see it. It can{"'"}t be changed later.</Text>
          )}
        </View>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: consent }}
          accessibilityLabel="I agree to the Terms, Privacy Policy and Community Guidelines"
          onPress={() => {
            setConsent((v) => !v);
            setError(null);
          }}
          style={styles.consentRow}
        >
          <View style={[styles.box, consent && styles.boxOn]}>
            {consent && <Check size={16} strokeWidth={4} color={palette.accentInk} />}
          </View>
          <Text style={styles.consentText}>
            I agree to the{" "}
            <Text style={styles.doc} onPress={() => void Linking.openURL(`${siteOrigin()}/terms`)}>Terms</Text>,{" "}
            <Text style={styles.doc} onPress={() => void Linking.openURL(`${siteOrigin()}/privacy`)}>Privacy Policy</Text> and{" "}
            <Text style={styles.doc} onPress={() => void Linking.openURL(`${siteOrigin()}/guidelines`)}>Community Guidelines</Text>.
          </Text>
        </Pressable>
      </FlowScreen>
    );
  }

  if (step === "first") {
    return (
      <FlowScreen
        onBack={leave}
        top={<WallTop />}
        footer={
          <>
            {way === "phone" ? (
              <Big onPress={() => setWay("name")}>Use username or email</Big>
            ) : (
              <>
                <Big disabled={looking} onPress={() => void nextToPassword()}>
                  {looking ? "One moment…" : "Next"}
                </Big>
                {googleButton}
              </>
            )}
            <TextLink strong="Create your account" onPress={() => router.replace("/signup")}>
              New here?
            </TextLink>
          </>
        }
      >
        <View style={styles.wallGap} />
        <Title>Welcome back.</Title>
        <WayTabs way={way} onChange={setWay} other="Username or email" />
        {way === "phone" ? (
          <PhoneSoon>Soon you can sign in with a code sent to your phone. For now, use your username or email.</PhoneSoon>
        ) : (
        <>
        {messages}
        <Field
          label="Username or email"
          keyboardType="email-address"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          // No autoFocus: the keyboard would cover the photos before they were seen.
          placeholder="yourname or you@example.com"
          value={email}
          onChange={setEmail}
          returnKeyType="next"
          onSubmitEditing={() => void nextToPassword()}
        />
        </>
        )}
      </FlowScreen>
    );
  }

  const who = readSignInName(email);
  return (
    <>
      <FlowScreen
        onBack={toFirst}
        top={personBanner(person)}
        footer={
          <>
            <Big disabled={loading || !password} onPress={() => void submit()}>
              {loading ? "Please wait…" : "Sign in"}
            </Big>
          </>
        }
      >
        {person ? (
          <>
            <PersonPhoto person={person} onLeave={toFirst} />
            <View>
              <PersonName>{person.name}</PersonName>
              <Text style={styles.personUser}>@{person.username}</Text>
            </View>
          </>
        ) : (
          <>
            <View style={styles.wallGapSmall} />
            <Title>Your password.</Title>
            <View style={styles.card}>
              <Text numberOfLines={1} style={styles.cardWho}>
                {who.kind === "username" ? `@${who.username}` : email.trim()}
              </Text>
              <Pressable accessibilityRole="button" onPress={toFirst} style={styles.change}>
                <Text style={styles.changeText}>Change</Text>
              </Pressable>
            </View>
          </>
        )}
        {notice && <Message good>{notice}</Message>}
        <Field
          label="Password"
          secret
          autoFocus
          autoComplete="current-password"
          autoCapitalize="none"
          editable={!loading}
          placeholder="Your password"
          value={password}
          onChange={(v) => {
            setPassword(v);
            setError(null);
          }}
          error={sheet ? null : error}
          returnKeyType="go"
          onSubmitEditing={() => {
            if (password && !loading) void submit();
          }}
        />
        {/* Beside the field, so it is right there when the password is wrong. */}
        <View style={styles.forgot}>
          <TextLink strong="Forgot password?" onPress={() => openSheet("reset")} />
        </View>
        <Big kind="quiet" icon={<Mail size={20} color={palette.foreground} />} onPress={() => openSheet("code")}>
          Email me a code instead
        </Big>
      </FlowScreen>
      <Sheet
        open={sheet !== null}
        onClose={() => {
          setSheet(null);
          setError(null);
        }}
        title={sheet === "reset" ? "Reset your password" : "Get a code by email"}
        footer={
          <Big disabled={otpLoading} onPress={() => void (sheet === "reset" ? forgotPassword() : emailCode())}>
            {otpLoading ? "Sending…" : sheet === "reset" ? "Send reset link" : "Send my code"}
          </Big>
        }
      >
        <View style={styles.sheet}>
          <Sub>
            {sheet === "reset"
              ? "Type the email on your account and we'll send you a link."
              : "Type the email on your account. No password needed."}
          </Sub>
          <Field
            label="Email"
            keyboardType="email-address"
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="you@example.com"
            value={mailTo}
            onChange={setMailTo}
            error={error}
            returnKeyType="send"
            onSubmitEditing={() => void (sheet === "reset" ? forgotPassword() : emailCode())}
          />
        </View>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  claimed: { paddingTop: 16, color: palette.accent, fontFamily: family.extrabold, fontSize: 52, lineHeight: 68, letterSpacing: -2.6 },
  unclaimed: { color: "#3f3f3f" },
  taken: { color: "#8a8a8a" },

  wallGap: { height: 170 },
  wallGapSmall: { height: 140 },
  personUser: { marginTop: 2, color: "#b4b4b4", fontFamily: family.normal, fontSize: 16 },
  cardText: { flex: 1, minWidth: 0 },
  cardName: { color: palette.foreground, fontFamily: family.extrabold, fontSize: 18 },
  cardSub: { color: "#b4b4b4", fontFamily: family.normal, fontSize: 13 },
  or: { flexDirection: "row", alignItems: "center", gap: 12 },
  rule: { flex: 1, height: 1, backgroundColor: "#2e2e2e" },
  orText: { color: "#cfcfcf", fontFamily: family.semibold, fontSize: 14 },
  why: { paddingTop: 7, color: "#b4b4b4", fontFamily: family.semibold, fontSize: 14, lineHeight: 19 },
  tooYoung: { color: "#fca5a5" },
  consentRow: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  box: { width: 24, height: 24, alignItems: "center", justifyContent: "center", borderRadius: 7, borderWidth: 1, borderColor: "#6b6b6b" },
  boxOn: { backgroundColor: palette.accent, borderColor: palette.accent },
  consentText: { flex: 1, color: "#b4b4b4", fontFamily: family.normal, fontSize: 14, lineHeight: 21 },
  doc: { color: palette.foreground, fontFamily: family.bold },
  missing: { paddingBottom: 6, color: "#b4b4b4", fontFamily: family.normal, fontSize: 14, textAlign: "center" },

  card: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 64, borderRadius: 20, backgroundColor: "#161616", paddingVertical: 10, paddingLeft: 16, paddingRight: 6 },
  cardWho: { flex: 1, minWidth: 0, color: palette.foreground, fontFamily: family.bold, fontSize: 16 },
  change: { height: 44, justifyContent: "center", paddingHorizontal: 10 },
  changeText: { color: palette.foreground, fontFamily: family.bold, fontSize: 14 },
  forgot: { alignSelf: "flex-start", marginVertical: -8 },
  sheet: { gap: 16, paddingTop: 8, paddingBottom: 8 },
});
