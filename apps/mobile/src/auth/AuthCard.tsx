import { useCallback, useState } from "react";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { Check } from "lucide-react-native";
import { askAgainWords, justSentWait } from "@hypefy/core/step-up";
import {
  MIN_AGE,
  MIN_PASSWORD,
  ageFromDob,
  signupMissing,
} from "@hypefy/core/signup-check";
import { readSignInName, signInWithName, typedEmail } from "@hypefy/core/username-signin";
import { nativeReturnUrl } from "@hypefy/core/native-auth-link";
import { avatarFullUrl } from "@hypefy/core/avatar-variants";
import { hueFromId } from "@hypefy/core/profile";
import { tolerate } from "@hypefy/core/query";
import { Image } from "expo-image";
import { supabase } from "@/supabase";
import { Avatar } from "@/avatar";
import { routeAfterSignIn } from "@/auth/entry";
import { siteOrigin } from "@/site";
import { palette, family } from "@/theme";
import { GoogleGlyph } from "@/auth/GoogleGlyph";
import { DobField } from "@/auth/DobField";
import { Field } from "@/auth/flow/Field";
import { Big, FlowScreen, Message, PhoneSoon, Sub, TextLink, Title, WayTabs } from "@/auth/flow/FlowScreen";
import { PhotoWall } from "@/auth/flow/PhotoWall";
import { keepBirthday, keepClaimedName } from "@/auth/signing-up";
import { Sheet } from "@/library/Sheet";
import { Gradient } from "@/onboarding/motion";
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
 *  - Adding a second account (`?add=1`). The account switcher keeps refresh
 *    tokens in web storage — a decision of its own before it is ported.
 *  - E2EE's recovery-code screen. The flag is off and parked.
 */

type Mode = "signin" | "signup";

/** Whose photo and name sit beside the password. */
type Person = { name: string; username: string; avatarUrl: string | null; avatarHue: number; bannerUrl: string | null };

export function AuthCard({ mode }: { mode: Mode }) {
  const [step, setStep] = useState<"first" | "second">("first");
  const [way, setWay] = useState<"phone" | "name">("name");
  const claim = useUsernameCheck();
  const [person, setPerson] = useState<Person | null>(null);
  const [looking, setLooking] = useState(false);
  /** Asking for the email a code or a reset link goes to. */
  const [sheet, setSheet] = useState<"code" | "reset" | null>(null);
  const [mailTo, setMailTo] = useState("");

  // On sign-in this holds whatever is in "Username or email".
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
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
      setPassword("");
      /*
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
    let found: Person | null = null;
    if (who.kind === "username") {
      setLooking(true);
      // Only decoration: without it the password step shows the name alone.
      const p = tolerate(
        await supabase
          .from("profiles")
          .select("id, display_name, username, avatar_url, avatar_hue, banner_url")
          .eq("username", who.username)
          .maybeSingle(),
        "who is signing in",
      ) as { id: string; display_name: string | null; username: string; avatar_url: string | null; avatar_hue: number | null; banner_url: string | null } | null;
      setLooking(false);
      if (p) {
        found = {
          name: p.display_name ?? p.username,
          username: p.username,
          avatarUrl: p.avatar_url,
          avatarHue: p.avatar_hue ?? hueFromId(p.id),
          bannerUrl: p.banner_url,
        };
      }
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
    if (!address) {
      setError("Type the email on your account.");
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
    if (!address) {
      setError("Type the email on your account.");
      return;
    }
    setError(null);
    setOtpLoading(true);
    try {
      const { error: err } = await supabase.auth.resetPasswordForEmail(address, {
        redirectTo: `${siteOrigin()}/auth/callback?next=/reset-password`,
      });
      if (err) {
        const wait = justSentWait(err);
        setError(wait === null ? err.message : askAgainWords(wait));
        return;
      }
      setSheet(null);
      setNotice("Password reset link sent, check your inbox.");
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
      if (age === null || age < MIN_AGE) {
        setError(`You must be at least ${MIN_AGE} years old to use Hypefy.`);
        return;
      }
      if (!consent) {
        setError("Please accept the Terms, Privacy Policy, and Community Guidelines.");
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

  const leave = useCallback(() => (router.canGoBack() ? router.back() : router.replace("/onboarding")), []);
  const toFirst = useCallback(() => {
    setError(null);
    setNotice(null);
    setPassword("");
    setStep("first");
  }, []);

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
    return (
      <FlowScreen
        step="claim"
        onBack={leave}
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
        <Title>Claim your name.</Title>
        <Sub>How people find you, and how you sign in.</Sub>
        <WayTabs way={way} onChange={setWay} other="Username" />
        {way === "phone" ? (
          <PhoneSoon>Soon you can join with just your number. For now, start with a username.</PhoneSoon>
        ) : (
          <>
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} importantForAccessibility="no" style={[styles.claimed, !claim.username && styles.unclaimed]}>
              @{claim.username || "yourname"}
            </Text>
            <Field
              label="Username"
              prefix="@"
              value={claim.username}
              onChange={(v) => claim.change(v)}
              placeholder="@yourname"
              error={claim.problem}
              note={claim.ready ? `@${claim.username} is free.` : claim.status === "checking" ? "Checking…" : null}
              ok={claim.ready}
              autoComplete="username-new"
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              returnKeyType="next"
              onSubmitEditing={nextToAccount}
            />
            {claim.ideas.length > 0 && (
              <View style={styles.ideas}>
                {claim.ideas.map((idea) => (
                  <Pressable key={idea} accessibilityRole="button" onPress={() => claim.change(idea, 0)} style={styles.idea}>
                    <Text style={styles.ideaText}>@{idea}</Text>
                  </Pressable>
                ))}
              </View>
            )}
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
            <Big disabled={loading || signupBlocked} onPress={() => void submit()}>
              {loading ? "Please wait…" : "Create account"}
            </Big>
            {/* Not greyed out with the button above: a dead button beside an
                untouched birthday reads as "Google is broken", so pressing
                it says what is missing. */}
            {googleButton}
          </>
        }
      >
        <Title>Now your account</Title>
        <View style={styles.card}>
          <View style={styles.cardText}>
            <Text numberOfLines={1} style={styles.cardName}>
              @{claim.username}
            </Text>
            <Text style={styles.cardSub}>Yours once you finish</Text>
          </View>
          <Check size={22} strokeWidth={3} color={palette.accent} />
          <Pressable accessibilityRole="button" onPress={toFirst} style={styles.change}>
            <Text style={styles.changeText}>Change</Text>
          </Pressable>
        </View>
        {messages}
        <View style={styles.fields}>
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
          />
          <Field
            label="Password"
            secret
            autoComplete="new-password"
            autoCapitalize="none"
            editable={!loading}
            placeholder={`At least ${MIN_PASSWORD} characters`}
            value={password}
            onChange={setPassword}
          />
        </View>
        <View>
          <Text style={styles.asked}>Your birthday</Text>
          <Text style={styles.why}>Only you can see it. It can{"'"}t be changed later.</Text>
          <DobField value={dob} onChange={setDob} editable={!loading} />
          {age !== null && age < MIN_AGE && (
            <Text style={styles.tooYoung}>You must be at least {MIN_AGE} years old to use Hypefy.</Text>
          )}
        </View>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: consent }}
          accessibilityLabel="I agree to the Terms, Privacy Policy and Community Guidelines"
          onPress={() => setConsent((v) => !v)}
          style={styles.consentRow}
        >
          <View style={[styles.box, consent && styles.boxOn]}>
            {consent && <Check size={14} strokeWidth={4} color={palette.accentInk} />}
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
        top={
          <View style={styles.wallTop}>
            <PhotoWall style={styles.wall} />
            <Gradient
              x2={0}
              y2={1}
              stops={[
                { offset: 0, color: "#0a0a0a", opacity: 0.25 },
                { offset: 0.4, color: "#0a0a0a", opacity: 0.3 },
                { offset: 1, color: "#0a0a0a", opacity: 1 },
              ]}
            />
          </View>
        }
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
            <TextLink strong="Create an account" onPress={() => router.replace("/signup")}>
              New to Hypefy?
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
        top={
          person?.bannerUrl ? (
            <View style={styles.banner}>
              <Image source={{ uri: person.bannerUrl }} contentFit="cover" cachePolicy="memory-disk" style={StyleSheet.absoluteFill} />
            </View>
          ) : undefined
        }
        footer={
          <Big disabled={loading || !password} onPress={() => void submit()}>
            {loading ? "Please wait…" : "Sign in"}
          </Big>
        }
      >
        {person ? (
          <>
            <View style={[styles.faceRow, !!person.bannerUrl && styles.faceOverBanner]}>
              <View style={styles.face}>
                <Avatar name={person.name} hue={person.avatarHue} src={avatarFullUrl(person.avatarUrl)} size={112} />
              </View>
              <TextLink strong="Not you?" onPress={toFirst} />
            </View>
            <View>
              <Text accessibilityRole="header" numberOfLines={1} style={styles.personName}>
                {person.name}
              </Text>
              <Text style={styles.personUser}>@{person.username}</Text>
            </View>
          </>
        ) : (
          <>
            <Title>Your password</Title>
            <View style={styles.card}>
              <Text numberOfLines={1} style={[styles.cardText, styles.cardWho]}>
                {who.kind === "username" ? `@${who.username}` : email.trim()}
              </Text>
              <Pressable accessibilityRole="button" onPress={toFirst} style={styles.change}>
                <Text style={styles.changeText}>Change</Text>
              </Pressable>
            </View>
          </>
        )}
        {messages}
        <Field
          label="Password"
          secret
          autoFocus
          autoComplete="current-password"
          autoCapitalize="none"
          editable={!loading}
          placeholder="Your password"
          value={password}
          onChange={setPassword}
          returnKeyType="go"
          onSubmitEditing={() => {
            if (password && !loading) void submit();
          }}
        />
        <View style={styles.helpers}>
          <TextLink strong="Email me a code" onPress={() => openSheet("code")} />
          <TextLink onPress={() => openSheet("reset")}>Forgot password?</TextLink>
        </View>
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
          />
        </View>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  claimed: { paddingTop: 8, color: palette.accent, fontFamily: family.extrabold, fontSize: 52, lineHeight: 68, letterSpacing: -2.6 },
  unclaimed: { color: "#3f3f3f" },
  ideas: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  idea: { height: 44, justifyContent: "center", borderRadius: 14, backgroundColor: "#1e1e1e", paddingHorizontal: 14 },
  ideaText: { color: palette.foreground, fontFamily: family.bold, fontSize: 14 },

  card: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 64, borderRadius: 20, backgroundColor: "#161616", paddingVertical: 10, paddingLeft: 16, paddingRight: 6 },
  cardText: { flex: 1, minWidth: 0 },
  cardName: { color: palette.foreground, fontFamily: family.extrabold, fontSize: 18 },
  cardWho: { color: palette.foreground, fontFamily: family.bold, fontSize: 16 },
  cardSub: { color: "#b4b4b4", fontFamily: family.normal, fontSize: 13 },
  change: { height: 44, justifyContent: "center", paddingHorizontal: 10 },
  changeText: { color: palette.foreground, fontFamily: family.bold, fontSize: 14 },

  fields: { gap: 12 },
  asked: { color: palette.foreground, fontFamily: family.bold, fontSize: 15 },
  why: { marginBottom: 10, color: "#b4b4b4", fontFamily: family.normal, fontSize: 13, lineHeight: 20 },
  tooYoung: { paddingTop: 8, color: "#fca5a5", fontFamily: family.semibold, fontSize: 14 },
  consentRow: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  box: { width: 20, height: 20, alignItems: "center", justifyContent: "center", borderRadius: 4, borderWidth: 1, borderColor: "#6b6b6b" },
  boxOn: { backgroundColor: palette.accent, borderColor: palette.accent },
  consentText: { flex: 1, color: "#b4b4b4", fontFamily: family.normal, fontSize: 13, lineHeight: 20 },
  doc: { color: palette.foreground, textDecorationLine: "underline" },
  missing: { paddingBottom: 6, color: "#b4b4b4", fontFamily: family.normal, fontSize: 14, textAlign: "center" },

  wallTop: { height: 380, overflow: "hidden" },
  wall: { left: -50, right: -50, top: -70 },
  wallGap: { height: 170 },
  banner: { height: 220 },
  faceRow: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between" },
  faceOverBanner: { paddingTop: 60 },
  face: { marginLeft: -5, borderRadius: 39, backgroundColor: palette.background, padding: 5 },
  personName: { color: palette.foreground, fontFamily: family.extrabold, fontSize: 36, lineHeight: 42, letterSpacing: -1.4 },
  personUser: { marginTop: 2, color: "#b4b4b4", fontFamily: family.normal, fontSize: 16 },
  helpers: { marginTop: -8, flexDirection: "row", justifyContent: "space-between" },
  sheet: { gap: 16, paddingTop: 8, paddingBottom: 8 },
});
