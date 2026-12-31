"use client";

import { sendResetLink } from "@hypefy/core/password-reset";
import { justSentWait } from "@hypefy/core/step-up";
import { tolerate } from "@hypefy/core/query";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { takeReturnPath } from "@/lib/return-path";
import { Check, Mail } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { createSideClient } from "@/lib/supabase/side";
import { saveSession, SAVED_PROFILE_COLUMNS } from "@/lib/saved-accounts";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { DateOfBirthPicker } from "@/components/ui/DateOfBirthPicker";
import { NameIdeas } from "@/components/auth/flow/NameIdeas";
import { Field } from "@/components/auth/flow/Field";
import { FlowScreen, PhoneSoon, PRIMARY, QUIET, SideWall, TEXT_LINK, Title, WayTabs } from "@/components/auth/flow/FlowScreen";
import { PersonName, PersonPhoto, personPictures } from "@/components/auth/flow/Person";
import { WallTop } from "@/components/auth/flow/PhotoWall";
import { GoogleGlyph } from "@/components/ui/GoogleGlyph";
import { keepClaimedName, keepSignupForm, keepSignupPassword, readClaimedName, readSignupForm, readSignupPassword } from "@/lib/claimed-name";
import { useFlowStep } from "@/lib/useFlowStep";
import { useUsernameCheck } from "@/lib/useUsernameCheck";
import { isNative } from "@/lib/native";
import { startNativeGoogleSignIn } from "@/lib/native-auth";
import { stashPendingOAuth } from "@/lib/pending-oauth";
import { confirmRecovery, ensureEncryption } from "@/lib/e2ee/vault";
import { E2EE_ENABLED } from "@/lib/e2ee/flag";
import { RecoveryCodeScreen } from "@/components/e2ee/RecoveryCodeScreen";
import { mailMember } from "@hypefy/core/member-code";
import { nameWidth } from "@hypefy/core/name-width";
import { NAME_RULES } from "@hypefy/core/signup-flow";
import { readSignInPerson, type PersonDb, type SignInPerson } from "@hypefy/core/sign-in-person";
import { owesConfirming, readSignInName, signInWithName, typedEmail } from "@hypefy/core/username-signin";
import { EMAIL_PROBLEM, MIN_AGE, MIN_PASSWORD, SHORT_PASSWORD, addressProblem, ageFromDob, googleMissing, looksLikeEmail, signupMissing } from "@/lib/signup-check";

type Mode = "signin" | "signup";

/**
 * Signing up (claim a name, then the account) and signing in (who, then the
 * password), a screen at a time. Drawn on the "Main flow" page of the canvas,
 * approved 23 Dec 2026. The next screens are /check-email, /setup-profile and
 * /onboarding/follow.
 */
export function AuthCard({ mode, onExit }: { mode: Mode; onExit?: () => void }) {
  const router = useRouter();
  const supabase = createClient();
  /**
   * A freshly made recovery code, and where to go once it has been kept.
   *
   * Held here rather than passed through a route because it exists nowhere
   * else — not on the server, not in storage. Navigating first and showing
   * it after would mean routing a secret through somewhere it should never
   * be, and losing it on a refresh.
   */
  const [recovery, setRecovery] = useState<{ code: string; userId: string; next: () => void } | null>(null);

  /**
   * Set encryption up, or unlock it, using the password they just typed.
   *
   * The only moment the plaintext password exists in this browser, and so
   * the only moment a key can be derived from it without asking for
   * anything. Nothing here can stop a sign-in: a new identity shows its
   * recovery code, and every other outcome — including failure — simply
   * continues.
   */
  async function readyEncryption(userId: string, secret: string, go: () => void) {
    // Parked: signing in does nothing about encryption at all.
    if (!E2EE_ENABLED) {
      go();
      return;
    }
    const result = await ensureEncryption(userId, secret);
    if (result.state === "created") {
      setRecovery({ code: result.recoveryCode, userId, next: go });
      return;
    }
    // "needs-recovery" lands here too. Asking for a recovery code in the
    // middle of signing in would be the wrong moment; the chat screen asks
    // when there is actually something encrypted to read.
    go();
  }

  // On sign-in this holds whatever is in "Username or email".
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  /** They have been in the email field and left it, so what is wrong with it can be said there. */
  const [emailLeft, setEmailLeft] = useState(false);
  const [passwordLeft, setPasswordLeft] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [otpLoading, setOtpLoading] = useState(false);
  const [step, goTo, goBack] = useFlowStep<"first" | "second">("first");
  const [way, setWay] = useState<"phone" | "name">("name");
  const claim = useUsernameCheck();
  /** The photo and name beside the password, when a username was typed. */
  const [person, setPerson] = useState<SignInPerson | null>(null);
  const [looking, setLooking] = useState(false);
  /** Asking for the email a code or a reset link goes to. */
  const [sheet, setSheet] = useState<"code" | "reset" | null>(null);
  const [mailTo, setMailTo] = useState("");
  // Signup-only: age gate + explicit consent (both required to create an account)
  const [dob, setDob] = useState("");
  const [consent, setConsent] = useState(false);
  // ?add=1 — reached via Settings → "Add account". Keeps the existing
  // session saved in the switcher instead of just discarding it.
  const [addMode, setAddMode] = useState(false);

  // Prefill email + show a notice when redirected here (e.g. from signup
  // because the email is already registered). Read from the URL directly
  // so the page can stay static (no useSearchParams Suspense boundary).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const prefill = params.get("email");
    if (prefill) setEmail(prefill);
    if (mode === "signup") {
      const kept = readClaimedName();
      if (kept) claim.change(kept, 0);
      // Back from "Check your email", by its own link or the browser's: it is
      // all as they left it, on the screen that asks for it.
      const form = readSignupForm();
      if (form && kept) {
        setEmail(form.email);
        setPassword(readSignupPassword());
        setDob(form.dob);
        setConsent(true);
        goTo("second");
      }
    }
    if (mode === "signin" && params.get("exists") === "1") {
      setNotice("That email is already registered. Sign in to continue.");
    }
    if (params.get("add") === "1") setAddMode(true);
    // Both OAuth failure paths redirect here with this, and until now
    // nothing read it — two producers, zero consumers — so every
    // failed Google sign-in was a silent round trip back to a blank
    // card. That is what "the Google button does nothing" was.
    if (params.get("error") === "auth_failed") {
      setError("That didn't finish. Try again.");
    }
    // Arrived from the intro's "Continue with Google": the age and consent
    // answers are still required before Google can create the account, so
    // say why this form is in the way.
    if (mode === "signup" && params.get("via") === "google") {
      setNotice("Add your birthday and agree to the terms, then continue with Google.");
    }
    // Once per screen: `claim` is new on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  /**
   * Coming back to a sign-in that never happened.
   *
   * Pressing Back from Google's consent screen restores this page from
   * the back-forward cache exactly as it was left — which is with the
   * Google button disabled and reading "Redirecting…", because nothing
   * after the redirect ever ran. The page looks broken and only a
   * reload fixes it. A bfcache restore is the one reliable signal that
   * we are back without having gone anywhere.
   */
  useEffect(() => {
    function onShow(e: PageTransitionEvent) {
      if (e.persisted) setGoogleLoading(false);
    }
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  // Age from the entered date of birth (null if unset/invalid). The
  // calculation is shared with the phone — see @hypefy/core/signup-check.
  const age = ageFromDob(dob);
  // Signup can't proceed until the user is old enough and has accepted the
  // policies.
  const signupBlocked =
    mode === "signup" && (!consent || age === null || age < MIN_AGE);
  /** Which part is missing, said under the button instead of only greying it. */
  const missing = mode === "signup" ? signupMissing({ email, password, dob, age, consent }) : null;
  const emailBad = emailLeft && !!email.trim() && !looksLikeEmail(email);

  async function saveSessionAsAccount(session: {
    user: { id: string; email?: string | null };
    access_token: string;
    refresh_token: string;
  }) {
    const { data: profile } = await supabase
      .from("profiles")
      .select(SAVED_PROFILE_COLUMNS)
      .eq("id", session.user.id)
      .maybeSingle();
    saveSession(session, profile);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    // Adding another account: snapshot whoever's currently signed in
    // before we overwrite the client's active session below.
    const prevSession = addMode
      ? (await supabase.auth.getSession()).data.session
      : null;

    try {
      if (mode === "signin") {
        const { data, error } = await signInWithName({
          auth: supabase.auth,
          transport: (url, init) => fetch(url, init),
          site: "",
          name: email,
          password,
        });
        if (error) {
          // A sign-up left before its code was typed. The password was right,
          // so send a new code and carry on from there.
          const address = typedEmail(email);
          if (address && owesConfirming(error)) {
            await supabase.auth.resend({ type: "signup", email: address, options: { emailRedirectTo: `${window.location.origin}/auth/callback` } });
            router.push(`/check-email?email=${encodeURIComponent(address)}`);
            return;
          }
          throw error;
        }

        // Past the invite wall, on a browser that never had the code.
        await fetch("/api/gate/member", { method: "POST" }).catch(() => null);

        // The old opt-in "two-step" gate used to live here: read a boolean,
        // email a code, sign out, redirect. It is gone, and not because
        // two-factor went away — because a check in this handler was never a
        // check at all. Google sign-in, the account switcher, ?add=1, a curl
        // password grant and even a failed code-send all reached /home without
        // passing it.
        //
        // The real one is in the middleware, which sees every route this
        // session will ever ask for, and it needs nothing from this file.

        if (addMode) {
          if (prevSession) await saveSessionAsAccount(prevSession);
          if (data.session) await saveSessionAsAccount(data.session);

          // Hard navigation, matching switchTo. router.push keeps Next's
          // router cache, whose /home payload was rendered for the account
          // being switched away from — so a freshly added account landed on
          // the previous user's feed and looked like it had not worked.
          if (data.user) {
            await readyEncryption(data.user.id, password, () => {
              window.location.href = "/home";
            });
            return;
          }
          window.location.href = "/home";
          return;
        }
        // Where they were going before they were asked to sign in, if anywhere.
        const dest = takeReturnPath() ?? "/home";
        if (data.user) {
          await readyEncryption(data.user.id, password, () => {
            router.push(dest);
            router.refresh();
          });
          return;
        }
        router.push(dest);
        router.refresh();
      } else {
        // Age gate + consent — must pass before we create the account.
        if (age === null || age < MIN_AGE) {
          setError(`You must be at least ${MIN_AGE} years old to use Hypefy.`);
          setLoading(false);
          return;
        }
        if (!consent) {
          setError(
            "Please accept the Terms, Privacy Policy, and Community Guidelines."
          );
          setLoading(false);
          return;
        }
        // The same floor as changing or resetting one.
        if (password.length < MIN_PASSWORD) {
          setError(`Use at least ${MIN_PASSWORD} characters for your password.`);
          setLoading(false);
          return;
        }
        keepSignupForm({ email, dob });
        keepSignupPassword(password);
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/auth/callback`,
            data: { date_of_birth: dob, age_confirmed: true, claimed_username: claim.username },
          },
        });
        if (error) {
          // Confirmations off: Supabase returns an explicit error.
          if (
            /already registered|already exists|already in use/i.test(
              error.message
            )
          ) {
            router.push(
              `/signin?exists=1&email=${encodeURIComponent(email)}${
                addMode ? "&add=1&view=form" : ""
              }`
            );
            return;
          }
          throw error;
        }
        // Confirmations on: Supabase hides whether the email already has an
        // account, by answering exactly as it would for a new one (a user
        // with no identities, and no email sent). This used to read that
        // signal and say "That email is already registered", which undid the
        // protection: anyone could type an address and learn whether its
        // owner is on Hypefy. It goes to the same "check your inbox" screen
        // either way now, and that screen points an existing member at
        // signing in.
        if (data.user && (data.user.identities?.length ?? 0) === 0) {
          if (addMode && prevSession) {
            await supabase.auth.setSession({
              access_token: prevSession.access_token,
              refresh_token: prevSession.refresh_token,
            });
          }
          // Six digits really are sent, to the only person who can read
          // them: a code that signs the member in. The screen says the same
          // to everyone. Its answer is not shown, for the same reason.
          await mailMember(supabase.auth, email);
          router.push(`/check-email?email=${encodeURIComponent(email)}`);
          return;
        }
        // New account. If a session exists, go straight to setup; otherwise
        // confirmation is required — show the branded "check your inbox" screen.
        if (data.session) {
          if (addMode) {
            if (prevSession) await saveSessionAsAccount(prevSession);
            await saveSessionAsAccount(data.session);
          }

          // Hard navigation. router.push issues an RSC request that can
          // still carry the outgoing session, and /setup-profile redirects
          // to /signin when getUser() comes back null — so a brand new
          // account was thrown back to the sign-in form it had just left,
          // with the account created and its profile never built.
          if (data.user) {
            await readyEncryption(data.user.id, password, () => {
              window.location.href = "/setup-profile";
            });
            return;
          }
          window.location.href = "/setup-profile";
          return;
        } else {
          // No session yet (email confirmation pending) — restore whoever
          // was signed in so they aren't logged out while waiting.
          if (addMode && prevSession) {
            await supabase.auth.setSession({
              access_token: prevSession.access_token,
              refresh_token: prevSession.refresh_token,
            });
          }
          router.push(`/check-email?email=${encodeURIComponent(email)}`);
        }
      }
    } catch (err) {
      // Read, not tested for being an Error: signing in with a username
      // answers with a plain { message }, and its words were lost here.
      const words = (err as { message?: unknown } | null)?.message;
      setError(typeof words === "string" && words ? words : "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  /**
   * Passwordless sign-in: email a one-time code instead of asking for a
   * password. Shares the verify screen with two-step, since from that
   * screen on the two flows are identical — enter the code, get a session.
   *
   * shouldCreateUser stays false so this cannot quietly mint an account
   * for a mistyped address; unknown emails are turned away by Supabase.
   */
  async function handleEmailCode() {
    setError(null);
    const address = typedEmail(mailTo);
    const bad = addressProblem(address);
    if (bad) {
      setError(bad);
      return;
    }

    setOtpLoading(true);
    const { error } = await supabase.auth.signInWithOtp({
      email: address,
      options: { shouldCreateUser: false },
    });
    setOtpLoading(false);

    // One that went out moments ago is still good: go and type it.
    if (error && justSentWait(error) === null) {
      setError(error.message);
      return;
    }
    router.push(
      `/verify-2step?email=${encodeURIComponent(address)}&reason=otp`
    );
  }

  async function handleForgotPassword() {
    setError(null);
    const address = typedEmail(mailTo);
    const bad = addressProblem(address);
    if (bad) {
      setError(bad);
      return;
    }
    setOtpLoading(true);
    const problem = await sendResetLink(createSideClient().auth, window.location.origin, address);
    setOtpLoading(false);
    if (problem) {
      setError(problem);
      return;
    }
    // The one that did not work.
    setPassword("");
    setSheet(null);
    setNotice(`Password reset link sent to ${address}. Nothing there? Look in spam.`);
  }

  function openSheet(which: "code" | "reset") {
    setError(null);
    setNotice(null);
    // Filled in only from an email they typed. A username says nothing here
    // about the address behind it.
    setMailTo(typedEmail(email));
    setSheet(which);
  }

  /**
   * On to the password.
   *
   * A username brings its public photo and name along, the same as its
   * profile page shows anyone. An email brings only itself: a face here
   * would tell a stranger whose address it is, so nothing is looked up. A
   * username nobody has goes on too, and is refused with the password.
   */
  async function nextToPassword(e: React.FormEvent) {
    e.preventDefault();
    if (looking) return;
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
    goTo("second");
  }

  function nextToAccount(e: React.FormEvent) {
    e.preventDefault();
    if (claim.status === "offline") claim.recheck();
    if (!claim.ready) return;
    keepClaimedName(claim.username);
    setError(null);
    goTo("second");
  }

  async function handleGoogle() {
    setError(null);
    // Same age + consent gate applies to Google sign-up.
    if (mode === "signup") {
      const waiting = googleMissing({ age, consent });
      if (waiting) {
        setError(waiting);
        return;
      }
    }
    setGoogleLoading(true);

    // Everything below this line is lost the moment the browser navigates
    // to Google, so park it first and let PostAuthTasks finish on return.
    if (addMode) {
      const { data } = await supabase.auth.getSession();
      if (data.session) await saveSessionAsAccount(data.session);
    }
    stashPendingOAuth({
      dob: mode === "signup" ? dob : null,
      addAccount: addMode,
    });

    // In the native shell Google rejects the WebView, so the consent screen
    // has to open in a real browser and come back via a deep link.
    if (isNative()) {
      const message = await startNativeGoogleSignIn(supabase);
      if (message) {
        setError(message);
        setGoogleLoading(false);
      }
      // Otherwise NativeAuthLink finishes the flow when the deep link
      // arrives. Clear the pending state regardless: the Custom Tab is
      // a separate window, so if the user backs out of it nothing else
      // ever runs here, and the button would stay on "Redirecting…"
      // until the app was killed.
      setGoogleLoading(false);
      return;
    }

    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
      },
    });
    if (error) {
      setError(error.message);
      setGoogleLoading(false);
    }
    // On success the browser redirects to Google; no further action here.
  }

  // The recovery screen takes the whole view while it is up. This is the
  // only time the code is ever shown, so nothing may navigate past it.
  if (recovery) {
    return (
      <RecoveryCodeScreen
        code={recovery.code}
        onDone={async () => {
          // Recording the confirmation is what lets anyone encrypt to this
          // account. If it fails, stay here — carrying on would leave a
          // vault nobody may rely on while the person believes it is done.
          if (!(await confirmRecovery(recovery.userId))) throw new Error("not confirmed");
          recovery.next();
        }}
      />
    );
  }

  const other = mode === "signin" ? "/signup" : "/signin";
  const otherHref = `${other}${addMode ? "?add=1&view=form" : ""}`;
  // Adding an account comes from Settings and goes back to the list of
  // accounts; everyone else came from the front door.
  const leave = onExit ? { onBack: onExit } : { backHref: "/onboarding" };
  const google = (
    <button type="button" onClick={handleGoogle} disabled={googleLoading} className={QUIET}>
      <GoogleGlyph className="h-[18px] w-[18px]" />
      {googleLoading ? "Redirecting…" : "Continue with Google"}
    </button>
  );
  const messages = (
    <>
      {notice && <p role="status" className="rounded-2xl bg-accent/10 px-4 py-3 text-sm font-medium text-accent">{notice}</p>}
      {error && !sheet && <p role="alert" className="rounded-2xl bg-danger/10 px-4 py-3 text-sm font-medium text-[#fca5a5]">{error}</p>}
    </>
  );

  if (mode === "signup" && step === "first") {
    const taken = claim.status === "taken" || claim.status === "invalid";
    const shown = `@${claim.username || "yourname"}`;
    return (
      <form onSubmit={nextToAccount}>
        <FlowScreen
          step="claim"
          {...leave}
          side={<SideWall name={claim.username || "yourname"} />}
          footer={
            // Keyed apart from Next: sharing one <button>, this tap turned it
            // into the submit button mid-click and sent the form.
            way === "phone" ? (
              <button key="back" type="button" onClick={() => setWay("name")} className={PRIMARY}>
                Use a username
              </button>
            ) : (
              <>
                <button type="submit" disabled={!claim.ready && claim.status !== "offline"} className={PRIMARY}>
                  {claim.status === "offline" ? "Check again" : "Next"}
                </button>
                <Link href={otherHref} className={`${TEXT_LINK} text-[#b4b4b4]`}>
                  <span>Have an account? <span className="font-bold text-foreground">Sign in</span></span>
                </Link>
              </>
            )
          }
          top={<WallTop />}
        >
          <div className="h-[140px] shrink-0 lg:hidden" />
          <Title>Claim your name.</Title>
          <p className="-mt-1 text-[15px] leading-normal text-[#b4b4b4]">How people find you, and how you sign in.</p>
          <WayTabs way={way} onChange={setWay} other="Username" />
          {way === "phone" ? (
            <PhoneSoon>Soon you can join with just your number. For now, start with a username.</PhoneSoon>
          ) : (
          <>
          {/* Lime is for a name they can have. */}
          <div
            aria-hidden
            data-claimed={claim.username && !taken ? "" : undefined}
            className={`truncate pt-4 font-extrabold leading-[1.3] tracking-[-0.05em] lg:hidden ${!claim.username ? "text-[#3f3f3f]" : taken ? "text-[#8a8a8a]" : "text-accent"}`}
            style={{ fontSize: `min(52px, calc((min(100vw, 460px) - 54px) / ${nameWidth(shown, -0.05).toFixed(2)}))` }}
          >
            {shown}
          </div>
          <Field
            label="Username"
            prefix="@"
            value={claim.username}
            onChange={(v) => claim.change(v)}
            placeholder="@yourname"
            error={claim.problem}
            note={claim.lost ? NAME_RULES : claim.ready ? "It's yours if you want it." : claim.status === "checking" ? "Checking…" : null}
            ok={claim.ready}
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
          />
          <NameIdeas name={claim} />
          </>
          )}
        </FlowScreen>
      </form>
    );
  }

  if (mode === "signup") {
    return (
      <form onSubmit={handleSubmit}>
        <FlowScreen
          step="account"
          onBack={goBack}
          side={<SideWall name={claim.username} />}
          footer={
            <>
              {missing && !loading && <p data-missing className="pb-1.5 text-center text-sm text-[#b4b4b4]">{missing}</p>}
              <button type="submit" disabled={loading || signupBlocked || !!missing} className={PRIMARY}>
                {loading ? "Please wait…" : "Create account"}
              </button>
              <Link href={otherHref} className={`${TEXT_LINK} text-[#b4b4b4]`}>
                <span>Have an account? <span className="font-bold text-foreground">Sign in</span></span>
              </Link>
            </>
          }
        >
          <Title>Now your account.</Title>
          <div className="flex items-center gap-3 rounded-[20px] bg-[#161616] py-3 pl-4 pr-1.5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-lg font-extrabold">@{claim.username}</p>
              <p className="text-[13px] text-[#b4b4b4]">Yours once you finish</p>
            </div>
            <Check size={22} strokeWidth={3} aria-hidden className="text-accent" />
            <button type="button" onClick={goBack} className={`${TEXT_LINK} px-2.5 font-bold`}>Change</button>
          </div>
          {/* Not greyed out: a dead button beside an untouched birthday reads
              as "Google is broken", so pressing it says what is missing. */}
          {google}
          {messages}
          <div className="flex items-center gap-3 text-sm font-semibold text-[#cfcfcf]">
            <span aria-hidden className="h-px flex-1 bg-[#2e2e2e]" />
            or use your email
            <span aria-hidden className="h-px flex-1 bg-[#2e2e2e]" />
          </div>
          <Field
            label="Email"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            required
            placeholder="you@example.com"
            value={email}
            onChange={setEmail}
            onBlur={() => setEmailLeft(true)}
            error={emailBad ? EMAIL_PROBLEM : null}
            ok={looksLikeEmail(email)}
          />
          <Field
            label="Password"
            type="password"
            autoComplete="new-password"
            required
            minLength={MIN_PASSWORD}
            value={password}
            onChange={setPassword}
            onBlur={() => setPasswordLeft(true)}
            error={passwordLeft && password.length > 0 && password.length < MIN_PASSWORD ? SHORT_PASSWORD : null}
            note={`${MIN_PASSWORD} or more characters`}
            met={password.length >= MIN_PASSWORD}
          />
          <div>
            <DateOfBirthPicker
              value={dob}
              onChange={(v) => {
                setDob(v);
                setError(null);
              }}
            />
            {age !== null && age < MIN_AGE ? (
              <p role="alert" className="pt-[7px] text-sm font-semibold text-[#fca5a5]">
                You must be at least {MIN_AGE} years old to use Hypefy.
              </p>
            ) : (
              <p className="pt-[7px] text-sm font-semibold text-[#b4b4b4]">Only you see it. It can&apos;t be changed later.</p>
            )}
          </div>
          <label className="flex items-start gap-3 text-sm leading-normal text-[#b4b4b4]">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => {
                setConsent(e.target.checked);
                setError(null);
              }}
              className="flow-check"
            />
            <span>
              I agree to the{" "}
              <Link href="/terms" target="_blank" className="font-bold text-foreground">Terms</Link>,{" "}
              <Link href="/privacy" target="_blank" className="font-bold text-foreground">Privacy Policy</Link> and{" "}
              <Link href="/guidelines" target="_blank" className="font-bold text-foreground">Community Guidelines</Link>.
            </span>
          </label>
        </FlowScreen>
      </form>
    );
  }

  if (step === "first") {
    return (
      <form onSubmit={nextToPassword}>
        <FlowScreen
          {...leave}
          top={<WallTop />}
          footer={
            <>
              {way === "phone" ? (
                <button key="back" type="button" onClick={() => setWay("name")} className={PRIMARY}>
                  Use username or email
                </button>
              ) : (
                <>
                  <button type="submit" disabled={looking} className={PRIMARY}>
                    {looking ? "One moment…" : "Next"}
                  </button>
                  {google}
                </>
              )}
              <Link href={otherHref} className={`${TEXT_LINK} text-[#b4b4b4]`}>
                <span>New here? <span className="font-bold text-foreground">Create your account</span></span>
              </Link>
            </>
          }
        >
          <div className="h-[170px] shrink-0 lg:hidden" />
          <Title>Welcome back.</Title>
          <WayTabs way={way} onChange={setWay} other="Username or email" />
          {way === "phone" ? (
            <PhoneSoon>Soon you can sign in with a code sent to your phone. For now, use your username or email.</PhoneSoon>
          ) : (
          <>
          {messages}
          <Field
            label="Username or email"
            // A username is not a valid type="email", so the browser would
            // refuse to submit one. The keyboard keeps its @ either way.
            type="text"
            inputMode="email"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            // No autoFocus: the keyboard would cover the photos before they were seen.
            placeholder="yourname or you@example.com"
            value={email}
            onChange={setEmail}
          />
          </>
          )}
        </FlowScreen>
      </form>
    );
  }

  const who = readSignInName(email);
  return (
    <>
      <form onSubmit={handleSubmit}>
        <FlowScreen
          onBack={goBack}
          top={<WallTop />}
          {...personPictures(person)}
          footer={
            <>
              <button type="submit" disabled={loading || !password} className={PRIMARY}>
                {loading ? "Please wait…" : "Sign in"}
              </button>
            </>
          }
        >
          {person ? (
            <>
              <PersonPhoto person={person} onLeave={goBack} />
              <div>
                <PersonName>{person.name}</PersonName>
                <p className="mt-0.5 text-base text-[#b4b4b4]">@{person.username}</p>
              </div>
            </>
          ) : (
            <>
              <div className="h-[140px] shrink-0 lg:hidden" />
              <Title>Your password.</Title>
              <div className="flex items-center rounded-[20px] bg-[#161616] py-2.5 pl-4 pr-2">
                <p className="min-w-0 flex-1 truncate text-base font-bold">{who.kind === "username" ? `@${who.username}` : email.trim()}</p>
                <button type="button" onClick={goBack} className={`${TEXT_LINK} px-2.5 font-bold`}>Change</button>
              </div>
            </>
          )}
          {notice && <p role="status" className="rounded-2xl bg-accent/10 px-4 py-3 text-sm font-medium text-accent">{notice}</p>}
          {/* For a password manager, which pairs a password with a name on the same form. */}
          <input type="text" autoComplete="username" value={email} readOnly hidden />
          <Field
            label="Password"
            type="password"
            autoComplete="current-password"
            autoFocus
            placeholder="Your password"
            value={password}
            onChange={(v) => {
              setPassword(v);
              setError(null);
            }}
            error={sheet ? null : error}
          />
          {/* Beside the field, so it is right there when the password is wrong. */}
          <button type="button" onClick={() => openSheet("reset")} className={`${TEXT_LINK} -my-2 self-start text-foreground`}>Forgot password?</button>
          <button type="button" onClick={() => openSheet("code")} className={QUIET}>
            <Mail size={20} aria-hidden />
            Email me a code instead
          </button>
          {person && (
            <button type="button" onClick={goBack} className={`${TEXT_LINK} hidden lg:flex`}>Not you?</button>
          )}
        </FlowScreen>
      </form>
      <BottomSheet
        open={sheet !== null}
        onClose={() => {
          setSheet(null);
          setError(null);
        }}
        title={sheet === "reset" ? "Reset your password" : "Get a code by email"}
      >
        <form
          className="flex flex-col gap-4 pb-2"
          // Ours says what is wrong, not the browser's own bubble.
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void (sheet === "reset" ? handleForgotPassword() : handleEmailCode());
          }}
        >
          <p className="text-[15px] leading-normal text-[#b4b4b4]">
            {sheet === "reset"
              ? "Type the email on your account and we'll send you a link."
              : "Type the email on your account. No password needed."}
          </p>
          <Field
            label="Email"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            placeholder="you@example.com"
            value={mailTo}
            onChange={setMailTo}
            error={error}
          />
          <button type="submit" disabled={otpLoading} className={PRIMARY}>
            {otpLoading ? "Sending…" : sheet === "reset" ? "Send reset link" : "Send my code"}
          </button>
        </form>
      </BottomSheet>
    </>
  );
}
