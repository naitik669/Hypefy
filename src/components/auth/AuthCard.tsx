"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { takeReturnPath } from "@/lib/return-path";
import { Eye, EyeOff } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { upsertSavedAccount } from "@/lib/saved-accounts";
import { DateOfBirthPicker } from "@/components/ui/DateOfBirthPicker";
import { isNative } from "@/lib/native";
import { startNativeGoogleSignIn } from "@/lib/native-auth";
import { stashPendingOAuth } from "@/lib/pending-oauth";
import { confirmRecovery, ensureEncryption } from "@/lib/e2ee/vault";
import { E2EE_ENABLED } from "@/lib/e2ee/flag";
import { RecoveryCodeScreen } from "@/components/e2ee/RecoveryCodeScreen";
import { signInWithName, typedEmail } from "@hypefy/core/username-signin";
import { MIN_AGE, MIN_PASSWORD, ageFromDob, signupMissing } from "@/lib/signup-check";

type Mode = "signin" | "signup";

const copy = {
  signin: {
    title: "Sign In",
    subtitle: "Please enter your details to sign in.",
    cta: "Sign in",
    googleLabel: "Continue with Google",
    footerText: "Don't have an account?",
    footerLink: "Sign up",
    footerHref: "/signup",
  },
  signup: {
    title: "Create account",
    subtitle: "Join Hypefy, where your personality lives.",
    cta: "Sign up",
    googleLabel: "Continue with Google",
    footerText: "Already have an account?",
    footerLink: "Sign in",
    footerHref: "/signin",
  },
} as const;

export function AuthCard({ mode }: { mode: Mode }) {
  const t = copy[mode];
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
  const [showPassword, setShowPassword] = useState(false);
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
      setNotice("Add your date of birth and accept the terms, then continue with Google.");
    }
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
            data: { date_of_birth: dob, age_confirmed: true },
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
    setNotice(null);
    const address = typedEmail(email);
    if (!address) {
      setError("Enter your email above, then ask for a code.");
      return;
    }

    setOtpLoading(true);
    const { error } = await supabase.auth.signInWithOtp({
      email: address,
      options: { shouldCreateUser: false },
    });
    setOtpLoading(false);

    if (error) {
      setError(error.message);
      return;
    }
    router.push(
      `/verify-2step?email=${encodeURIComponent(address)}&reason=otp`
    );
  }

  async function handleForgotPassword() {
    setError(null);
    setNotice(null);
    const address = typedEmail(email);
    if (!address) {
      setError("Enter your email above, then tap Forgot Password.");
      return;
    }
    // The callback exchanges the recovery code and then forwards to `next`.
    // Without it the link lands on "/" — signed in, password unchanged,
    // which is the whole reason reset appeared to do nothing.
    const { error } = await supabase.auth.resetPasswordForEmail(address, {
      redirectTo: `${window.location.origin}/auth/callback?next=/reset-password`,
    });
    if (error) setError(error.message);
    else setNotice("Password reset link sent, check your inbox.");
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

  return (
    <div className="w-full max-w-[360px]">
      {/* Frosted glass card */}
      <div className="animate-rise relative overflow-hidden rounded-[28px] border border-white/10 bg-white/[0.04] p-7 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.8)] backdrop-blur-2xl">
        {/* top inner highlight */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/25 to-transparent"
        />

        {/* Header. The wordmark is a brand stamp, not a title — it stays small
            and recessive so the task ("Create account") is what reads first. */}
        <div className="flex flex-col items-center text-center">
          <span className="text-[15px] font-extrabold tracking-tight text-foreground/60">
            Hypefy<span className="text-accent">.</span>
          </span>
          <h1 className="mt-5 text-[26px] font-extrabold leading-none tracking-tight text-foreground">
            {t.title}
          </h1>
          <p className="mt-2 text-[13px] text-muted">
            {addMode
              ? mode === "signin"
                ? "Log in to an existing account to switch between profiles."
                : "Set up a new account to add to your switcher."
              : t.subtitle}
          </p>
        </div>

        {/* Notice (e.g. redirected from signup — email already registered) */}
        {notice && (
          <p className="mt-5 rounded-xl border border-accent/20 bg-accent/10 px-3 py-2.5 text-center text-xs font-medium text-accent">
            {notice}
          </p>
        )}

        {/* Form */}
        <form
          onSubmit={handleSubmit}
          className={`flex flex-col gap-3 ${notice ? "mt-3" : "mt-6"}`}
        >
          <input
            // A username is not a valid type="email", so the browser would
            // refuse to submit one. The keyboard keeps its @ either way.
            type={mode === "signin" ? "text" : "email"}
            inputMode="email"
            autoComplete={mode === "signin" ? "username" : "email"}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
            aria-label={mode === "signin" ? "Username or email" : "Email"}
            placeholder={mode === "signin" ? "Username or email" : "Enter your email address"}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="h-12 w-full rounded-xl border border-white/5 bg-white/[0.06] px-4 text-sm text-foreground placeholder:text-faint outline-none transition focus:border-white/25 focus:border-white/25"
          />
          <div className="relative">
            <input
              type={showPassword ? "text" : "password"}
              autoComplete={
                mode === "signin" ? "current-password" : "new-password"
              }
              required
              // New passwords meet the floor; an older, shorter one can still sign in.
              minLength={mode === "signup" ? MIN_PASSWORD : 6}
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="h-12 w-full rounded-xl border border-white/5 bg-white/[0.06] pl-4 pr-11 text-sm text-foreground placeholder:text-faint outline-none transition focus:border-white/25 focus:border-white/25"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              aria-pressed={showPassword}
              className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-faint transition-colors hover:text-foreground"
            >
              {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>

          {mode === "signin" && (
            <div className="-mt-1 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={handleEmailCode}
                disabled={otpLoading}
                className="text-xs text-muted transition-colors hover:text-foreground disabled:opacity-60"
              >
                {otpLoading ? "Sending code…" : "Email me a code instead"}
              </button>
              <button
                type="button"
                onClick={handleForgotPassword}
                className="text-xs text-muted transition-colors hover:text-foreground"
              >
                Forgot Password?
              </button>
            </div>
          )}

          {mode === "signup" && (
            <>
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="dob"
                  className="text-[11px] font-medium text-muted"
                >
                  Date of birth
                </label>
                <DateOfBirthPicker id="dob" value={dob} onChange={setDob} />
              </div>
              {age !== null && age < MIN_AGE && (
                <p className="text-[11px] text-danger">
                  You must be at least {MIN_AGE} years old to use Hypefy.
                </p>
              )}
              <label className="flex items-start gap-2 text-[11px] leading-relaxed text-faint">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-accent"
                />
                <span>
                  I am 13 or older and agree to the{" "}
                  <Link href="/terms" className="underline hover:text-muted">
                    Terms
                  </Link>
                  ,{" "}
                  <Link href="/privacy" className="underline hover:text-muted">
                    Privacy Policy
                  </Link>
                  , and{" "}
                  <Link
                    href="/guidelines"
                    className="underline hover:text-muted"
                  >
                    Community Guidelines
                  </Link>
                  .
                </span>
              </label>
            </>
          )}

          {error && (
            <p className="rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading || signupBlocked}
            className="mt-1 flex h-12 w-full items-center justify-center rounded-xl bg-white text-sm font-semibold text-black transition hover:bg-white/90 active:scale-[0.99] disabled:opacity-60"
          >
            {loading ? "Please wait…" : t.cta}
          </button>
          {missing && !loading && (
            <p data-missing className="-mt-1 text-center text-[11px] text-muted">
              {missing}
            </p>
          )}
        </form>

        {/* Google works when adding an account too. The redirect still
            cannot snapshot the outgoing session on its way out, so
            handleGoogle saves it before navigating. */}
        <>
          <div className="my-5 flex items-center gap-3">
            <span className="h-px flex-1 bg-white/10" />
            <span className="text-[11px] font-medium tracking-widest text-faint">
              OR
            </span>
            <span className="h-px flex-1 bg-white/10" />
          </div>
          <button
            type="button"
            onClick={handleGoogle}
            // Deliberately NOT disabled by signupBlocked. A dead button
            // beside untouched date-of-birth and consent fields reads as
            // "Google signup is broken"; handleGoogle says what is missing.
            disabled={googleLoading}
            className="flex h-12 w-full items-center justify-center gap-3 rounded-xl border border-white/5 bg-white/[0.06] text-sm font-medium text-foreground/90 transition hover:bg-white/[0.1] active:scale-[0.99] disabled:opacity-60"
          >
            <GoogleGlyph className="h-[18px] w-[18px]" />
            {googleLoading ? "Redirecting…" : t.googleLabel}
          </button>
        </>

        {/* Footer */}
        <p className="mt-6 text-center text-xs text-muted">
          {t.footerText}{" "}
          <Link
            href={`${t.footerHref}${addMode ? "?add=1&view=form" : ""}`}
            className="font-semibold text-foreground transition-colors hover:text-accent"
          >
            {t.footerLink}
          </Link>
        </p>
        {addMode && (
          <p className="mt-3 text-center text-xs text-muted">
            <Link href="/settings" className="hover:text-foreground">
              Cancel
            </Link>
          </p>
        )}
      </div>
    </div>
  );
}

function GoogleGlyph({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden>
      <path
        fill="#FFC107"
        d="M43.611 20.083H42V20H24v8h11.303c-1.649 4.657-6.08 8-11.303 8-6.627 0-12-5.373-12-12s5.373-12 12-12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 12.955 4 4 12.955 4 24s8.955 20 20 20 20-8.955 20-20c0-1.341-.138-2.65-.389-3.917z"
      />
      <path
        fill="#FF3D00"
        d="M6.306 14.691l6.571 4.819C14.655 15.108 18.961 12 24 12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 16.318 4 9.656 8.337 6.306 14.691z"
      />
      <path
        fill="#4CAF50"
        d="M24 44c5.166 0 9.86-1.977 13.409-5.192l-6.19-5.238C29.211 35.091 26.715 36 24 36c-5.202 0-9.619-3.317-11.283-7.946l-6.522 5.025C9.505 39.556 16.227 44 24 44z"
      />
      <path
        fill="#1976D2"
        d="M43.611 20.083H42V20H24v8h11.303c-.792 2.237-2.231 4.166-4.087 5.571.001-.001.002-.001.003-.002l6.19 5.238C36.971 39.205 44 34 44 24c0-1.341-.138-2.65-.389-3.917z"
      />
    </svg>
  );
}
