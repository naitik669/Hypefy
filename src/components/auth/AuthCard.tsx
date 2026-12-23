"use client";

import { askAgainWords, justSentWait } from "@hypefy/core/step-up";
import { tolerate } from "@hypefy/core/query";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { takeReturnPath } from "@/lib/return-path";
import { Check } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { upsertSavedAccount } from "@/lib/saved-accounts";
import { Avatar } from "@/components/ui/Avatar";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { DateOfBirthPicker } from "@/components/ui/DateOfBirthPicker";
import { Field } from "@/components/auth/flow/Field";
import { FlowScreen, PhoneSoon, PRIMARY, QUIET, SideWall, TEXT_LINK, Title, WayTabs } from "@/components/auth/flow/FlowScreen";
import { PhotoWall } from "@/components/auth/flow/PhotoWall";
import { GoogleGlyph } from "@/components/ui/GoogleGlyph";
import { keepClaimedName, readClaimedName } from "@/lib/claimed-name";
import { useFlowStep } from "@/lib/useFlowStep";
import { useUsernameCheck } from "@/lib/useUsernameCheck";
import { hueFromId } from "@/lib/profile";
import { avatarFullUrl } from "@hypefy/core/avatar-variants";
import { isNative } from "@/lib/native";
import { startNativeGoogleSignIn } from "@/lib/native-auth";
import { stashPendingOAuth } from "@/lib/pending-oauth";
import { confirmRecovery, ensureEncryption } from "@/lib/e2ee/vault";
import { E2EE_ENABLED } from "@/lib/e2ee/flag";
import { RecoveryCodeScreen } from "@/components/e2ee/RecoveryCodeScreen";
import { readSignInName, signInWithName, typedEmail } from "@hypefy/core/username-signin";
import { MIN_AGE, MIN_PASSWORD, ageFromDob, signupMissing } from "@/lib/signup-check";

type Mode = "signin" | "signup";

/** Who is signing in, as far as anyone may know before the password. */
type Person = { name: string; username: string; avatarUrl: string | null; avatarHue: number; bannerUrl: string | null };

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
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [otpLoading, setOtpLoading] = useState(false);
  const [step, goTo, goBack] = useFlowStep<"first" | "second">("first");
  const [way, setWay] = useState<"phone" | "name">("name");
  const claim = useUsernameCheck();
  /** The photo and name beside the password, when a username was typed. */
  const [person, setPerson] = useState<Person | null>(null);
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
      setError("That didn't finish. Try signing in with Google again.");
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

  async function saveSessionAsAccount(session: {
    user: { id: string; email?: string | null };
    access_token: string;
    refresh_token: string;
  }) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("id, display_name, username, avatar_hue, avatar_url")
      .eq("id", session.user.id)
      .maybeSingle();
    upsertSavedAccount({
      userId: session.user.id,
      email: session.user.email ?? "",
      displayName: (profile as any)?.display_name ?? null,
      username: (profile as any)?.username ?? null,
      avatarHue: (profile as any)?.avatar_hue ?? null,
      avatarUrl: (profile as any)?.avatar_url ?? null,
      accessToken: session.access_token,
      refreshToken: session.refresh_token,
    });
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
        if (error) throw error;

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
      setError(err instanceof Error ? err.message : "Something went wrong.");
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
    if (!address) {
      setError("Type the email on your account.");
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
    if (!address) {
      setError("Type the email on your account.");
      return;
    }
    setOtpLoading(true);
    // The callback exchanges the recovery code and then forwards to `next`.
    // Without it the link lands on "/" — signed in, password unchanged,
    // which is the whole reason reset appeared to do nothing.
    const { error } = await supabase.auth.resetPasswordForEmail(address, {
      redirectTo: `${window.location.origin}/auth/callback?next=/reset-password`,
    });
    setOtpLoading(false);
    if (error) {
      const wait = justSentWait(error);
      setError(wait === null ? error.message : askAgainWords(wait));
      return;
    }
    setSheet(null);
    setNotice("Password reset link sent, check your inbox.");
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
    let found: Person | null = null;
    if (who.kind === "username") {
      setLooking(true);
      // Only decoration: without it the password step shows the name alone.
      const data = tolerate(
        await supabase
          .from("profiles")
          .select("id, display_name, username, avatar_url, avatar_hue, banner_url")
          .eq("username", who.username)
          .maybeSingle(),
        "who is signing in",
      );
      setLooking(false);
      const p = data as { id: string; display_name: string | null; username: string; avatar_url: string | null; avatar_hue: number | null; banner_url: string | null } | null;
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
      if (age === null || age < MIN_AGE) {
        setError(`You must be at least ${MIN_AGE} years old to use Hypefy.`);
        return;
      }
      if (!consent) {
        setError(
          "Please accept the Terms, Privacy Policy, and Community Guidelines."
        );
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
        >
          <Title>Claim your name.</Title>
          <p className="-mt-1 text-[15px] leading-normal text-[#b4b4b4]">How people find you, and how you sign in.</p>
          <WayTabs way={way} onChange={setWay} other="Username" />
          {way === "phone" ? (
            <PhoneSoon>Soon you can join with just your number. For now, start with a username.</PhoneSoon>
          ) : (
            <>
              <div
                aria-hidden
                className={`truncate pt-2 text-[52px] font-extrabold leading-[1.3] tracking-[-0.05em] lg:hidden ${claim.username ? "text-accent" : "text-[#3f3f3f]"}`}
              >
                @{claim.username || "yourname"}
              </div>
              <Field
                label="Username"
                prefix="@"
                value={claim.username}
                onChange={(v) => claim.change(v)}
                placeholder="@yourname"
                error={claim.problem}
                note={claim.ready ? `@${claim.username} is free.` : claim.status === "checking" ? "Checking…" : null}
                ok={claim.ready}
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
              />
              {claim.ideas.length > 0 && (
                <div data-ideas className="flex flex-wrap gap-2">
                  {claim.ideas.map((idea) => (
                    <button
                      key={idea}
                      type="button"
                      onClick={() => claim.change(idea, 0)}
                      className="h-11 rounded-[14px] bg-[#1e1e1e] px-3.5 text-sm font-bold"
                    >
                      @{idea}
                    </button>
                  ))}
                </div>
              )}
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
              <button type="submit" disabled={loading || signupBlocked} className={PRIMARY}>
                {loading ? "Please wait…" : "Create account"}
              </button>
              {/* Not greyed out with the button above: a dead button beside an
                  untouched birthday reads as "Google is broken", so pressing
                  it says what is missing. */}
              {google}
            </>
          }
        >
          <Title>Now your account</Title>
          <div className="flex items-center gap-3 rounded-[20px] bg-[#161616] py-3 pl-4 pr-1.5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-lg font-extrabold">@{claim.username}</p>
              <p className="text-[13px] text-[#b4b4b4]">Yours once you finish</p>
            </div>
            <Check size={22} strokeWidth={3} aria-hidden className="text-accent" />
            <button type="button" onClick={goBack} className={`${TEXT_LINK} px-2.5 font-bold`}>Change</button>
          </div>
          {messages}
          <div className="flex flex-col gap-3">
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
            />
            <Field
              label="Password"
              type="password"
              autoComplete="new-password"
              required
              minLength={MIN_PASSWORD}
              placeholder={`${MIN_PASSWORD} characters or more`}
              value={password}
              onChange={setPassword}
            />
          </div>
          <div className="flex flex-col gap-2">
            <p className="text-[15px] font-bold">Your birthday</p>
            <p className="-mt-1 text-[13px] text-[#b4b4b4]">Only you can see it. It can&apos;t be changed later.</p>
            <DateOfBirthPicker value={dob} onChange={setDob} />
            {age !== null && age < MIN_AGE && (
              <p role="alert" className="text-sm font-semibold text-[#fca5a5]">
                You must be at least {MIN_AGE} years old to use Hypefy.
              </p>
            )}
          </div>
          <label className="flex items-start gap-3 text-[13px] leading-normal text-[#b4b4b4]">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              className="h-5 w-5 shrink-0 accent-accent"
            />
            <span>
              I agree to the{" "}
              <Link href="/terms" target="_blank" className="text-foreground underline">Terms</Link>,{" "}
              <Link href="/privacy" target="_blank" className="text-foreground underline">Privacy Policy</Link> and{" "}
              <Link href="/guidelines" target="_blank" className="text-foreground underline">Community Guidelines</Link>.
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
          top={
            <div className="relative h-[380px] overflow-hidden">
              <PhotoWall className="-left-[50px] -top-[70px] w-[490px]" />
              <div className="absolute inset-0 bg-[linear-gradient(to_bottom,#0a0a0a40,#0a0a0a4d_40%,#0a0a0a)]" />
            </div>
          }
          footer={
            <>
              {way === "phone" ? (
                <button type="button" onClick={() => setWay("name")} className={PRIMARY}>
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
                <span>New to Hypefy? <span className="font-bold text-foreground">Create an account</span></span>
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
          top={person?.bannerUrl ? <Banner url={person.bannerUrl} className="h-[220px]" /> : undefined}
          side={
            person ? (
              <>
                {person.bannerUrl ? <Banner url={person.bannerUrl} className="h-full" /> : <SideWall />}
                <div className="absolute inset-0 flex items-center justify-center">
                  <div className="rounded-[80px] bg-background p-2">
                    <Avatar name={person.name} hue={person.avatarHue} src={avatarFullUrl(person.avatarUrl) ?? undefined} size={240} />
                  </div>
                </div>
              </>
            ) : undefined
          }
          footer={
            <button type="submit" disabled={loading || !password} className={PRIMARY}>
              {loading ? "Please wait…" : "Sign in"}
            </button>
          }
        >
          {person ? (
            <>
              <div className={`flex items-end justify-between lg:hidden ${person.bannerUrl ? "pt-[60px]" : ""}`}>
                <div className="-ml-[5px] rounded-[39px] bg-background p-[5px]">
                  <Avatar name={person.name} hue={person.avatarHue} src={person.avatarUrl ?? undefined} size={112} />
                </div>
                <button type="button" onClick={goBack} className={TEXT_LINK}>Not you?</button>
              </div>
              <div>
                <h1 className="truncate text-4xl font-extrabold leading-[1.1] tracking-[-0.04em] lg:text-[52px]">{person.name}</h1>
                <p className="mt-0.5 text-base text-[#b4b4b4]">@{person.username}</p>
              </div>
            </>
          ) : (
            <>
              <Title>Your password</Title>
              <div className="flex items-center rounded-[20px] bg-[#161616] py-2.5 pl-4 pr-2">
                <p className="min-w-0 flex-1 truncate text-base font-bold">{who.kind === "username" ? `@${who.username}` : email.trim()}</p>
                <button type="button" onClick={goBack} className={`${TEXT_LINK} px-2.5 font-bold`}>Change</button>
              </div>
            </>
          )}
          {messages}
          {/* For a password manager, which pairs a password with a name on the same form. */}
          <input type="text" autoComplete="username" value={email} readOnly hidden />
          <Field
            label="Password"
            type="password"
            autoComplete="current-password"
            autoFocus
            placeholder="Your password"
            value={password}
            onChange={setPassword}
          />
          <div className="-mt-2 flex justify-between">
            <button type="button" onClick={() => openSheet("code")} className={TEXT_LINK}>Email me a code</button>
            <button type="button" onClick={() => openSheet("reset")} className={`${TEXT_LINK} text-[#b4b4b4]`}>Forgot password?</button>
          </div>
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

function Banner({ url, className }: { url: string; className: string }) {
  return (
    <div className={`relative w-full overflow-hidden ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="" className="h-full w-full object-cover" />
      <div className="absolute inset-0 bg-gradient-to-b from-black/35 to-transparent to-30%" />
    </div>
  );
}
