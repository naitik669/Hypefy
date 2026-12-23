"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck, Loader2, KeyRound, ArrowLeft, Mail } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { passEmailStep, type EmailStepAuth, type EmailStepDb } from "@hypefy/core/email-step";
import { emailStepOn } from "@hypefy/core/mfa-gate";
import { resendLabel, sendStepUpCode } from "@hypefy/core/step-up";
import { useCountdown } from "@/lib/useCountdown";

const LINK = "min-h-9 text-xs font-semibold text-muted underline transition-colors hover:text-foreground";

/**
 * The screen you land on when a session hasn't cleared its second factor.
 *
 * Deliberately in the (auth) group, not (app). Under (app) the layout would
 * redirect an account with no date_of_birth to /age-check, which the MFA gate
 * then bounces straight back here — an unrecoverable loop, and most accounts
 * created before the age-gate migration have no date on record.
 *
 * Carries its own sign-out, too: this session cannot reach /settings/account,
 * so without a button here the only ways out are clearing cookies or knowing
 * the code.
 */
export function Verify2faCard() {
  const [supabase] = useState(createClient);
  const router = useRouter();

  const [factorId, setFactorId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempts, setAttempts] = useState(0);
  const [mode, setMode] = useState<"totp" | "email" | "recovery">("totp");
  const [recoveryCode, setRecoveryCode] = useState("");
  /** The address codes go to, when they are on for this account. */
  const [email, setEmail] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [wait, startWait] = useCountdown();

  const sendCode = useCallback(
    async (address: string) => {
      setError(null);
      const result = await sendStepUpCode(supabase.auth, address).catch(() => ({
        ok: false as const,
        error: "Couldn't send the code. Try again in a minute.",
      }));
      setSent(result.ok);
      if (result.ok) startWait(result.wait);
      else setError(result.error);
    },
    [supabase, startWait],
  );

  useEffect(() => {
    let live = true;
    void Promise.all([supabase.auth.mfa.listFactors(), supabase.auth.getUser()]).then(([list, who]) => {
      if (!live) return;
      // Which ways in there are could not be read. Say so, rather than show a
      // screen that asks for a code nobody was sent.
      if (list.error || who.error) {
        setError("Couldn't reach Hypefy. Check your connection and try again.");
        return;
      }
      const verified = (list.data?.all ?? []).find(
        (f) => f.factor_type === "totp" && f.status === "verified",
      );
      setFactorId(verified?.id ?? null);
      const address = emailStepOn(who.data.user) ? (who.data.user?.email ?? null) : null;
      setEmail(address);
      // The only way in is the email, so it goes at once. With an
      // authenticator as well, it waits to be asked for.
      if (address && !verified) {
        setMode("email");
        void sendCode(address);
      }
    });
    return () => {
      live = false;
    };
  }, [supabase, sendCode]);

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
    if (problem) {
      setBusy(false);
      setError(problem);
      setCode("");
      return;
    }
    window.location.href = "/home";
  }

  function show(next: "totp" | "email" | "recovery") {
    setMode(next);
    setError(null);
    setCode("");
    if (next === "email" && email && !sent) void sendCode(email);
  }

  async function verify() {
    if (!factorId || code.length < 6) return;
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.auth.mfa.challengeAndVerify({
      factorId,
      code: code.trim(),
    });
    setBusy(false);
    if (err) {
      setAttempts((a) => a + 1);
      setError(
        attempts >= 2
          ? "Still no. If your phone's clock is set manually, switch it to automatic — these codes are time-based."
          : "That code didn't match. They change every 30 seconds.",
      );
      setCode("");
      return;
    }
    // The token now carries aal2, so the middleware gate stops firing.
    // A hard navigation, not router.push: the middleware has to re-read the
    // refreshed cookie, and a client-side transition can be served from a
    // payload prefetched while the session was still aal1.
    window.location.href = "/home";
  }

  async function recover() {
    if (!recoveryCode.trim()) return;
    setBusy(true);
    setError(null);
    const res = await fetch("/api/mfa/recover", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: recoveryCode.trim() }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setBusy(false);
      setError(body.error ?? "Couldn't use that code.");
      return;
    }
    // The factor is gone and every session with it. Signing out locally too,
    // so the next screen is a clean sign-in rather than a dead cookie.
    await supabase.auth.signOut();
    window.location.href = "/signin?recovered=1";
  }

  async function signOut() {
    await supabase.auth.signOut();
    window.location.href = "/";
  }

  return (
    <div className="mx-auto flex min-h-dvh w-full app-column flex-col justify-center px-6 py-10">
      <div className="flex flex-col gap-5">
        <div>
          <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-[16px] bg-accent/15 text-accent">
            {mode === "totp" ? <ShieldCheck size={24} /> : mode === "email" ? <Mail size={24} /> : <KeyRound size={24} />}
          </span>
          <h1 className="text-2xl font-extrabold leading-tight tracking-tight">
            {mode !== "recovery" ? "Enter your code" : factorId ? "Lost your authenticator?" : "Can't get the email?"}
          </h1>
          <p className="mt-1.5 text-sm leading-snug text-muted">
            {mode === "totp" ? (
              "Open your authenticator app and type the 6-digit code for Hypefy."
            ) : mode === "email" ? (
              sent ? `We sent a code to ${email}.` : "We're emailing you a code."
            ) : (
              <>
                Enter one of your backup codes to{" "}
                <strong className="text-foreground">turn two-factor off</strong>.
                You&apos;ll be signed out everywhere and can sign in with just
                your password, then turn it on again.
              </>
            )}
          </p>
        </div>

        {mode !== "recovery" ? (
          <>
            <input
              key={mode}
              aria-label="Code"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              // Supabase email codes are 6 digits by default and can be set to 8.
              maxLength={mode === "email" ? 8 : 6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              onKeyDown={(e) => {
                if (e.key === "Enter") void (mode === "email" ? verifyEmail() : verify());
              }}
              placeholder="000000"
              className="w-full rounded-2xl border border-border bg-surface px-4 py-4 text-center font-mono text-2xl tracking-[0.35em] outline-none focus:border-white/25"
            />
            {error && <p className="text-xs text-danger">{error}</p>}
            <button
              type="button"
              onClick={() => void (mode === "email" ? verifyEmail() : verify())}
              disabled={busy || code.length < 6 || !(mode === "email" ? email : factorId)}
              className="flex items-center justify-center gap-2 rounded-2xl bg-accent py-3.5 text-sm font-bold text-accent-ink transition-opacity disabled:opacity-40"
            >
              {busy && <Loader2 size={16} className="animate-spin" />}
              {busy ? "Checking…" : "Continue"}
            </button>
          </>
        ) : (
          <>
            <input
              autoFocus
              autoCapitalize="none"
              autoCorrect="off"
              value={recoveryCode}
              onChange={(e) => setRecoveryCode(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") recover();
              }}
              placeholder="xxxxx-xxxxx"
              className="w-full rounded-2xl border border-border bg-surface px-4 py-4 text-center font-mono text-lg outline-none focus:border-white/25"
            />
            {error && <p className="text-xs text-danger">{error}</p>}
            <button
              type="button"
              onClick={recover}
              disabled={busy || !recoveryCode.trim()}
              className="flex items-center justify-center gap-2 rounded-2xl bg-accent py-3.5 text-sm font-bold text-accent-ink transition-opacity disabled:opacity-40"
            >
              {busy && <Loader2 size={16} className="animate-spin" />}
              {busy ? "Checking…" : "Turn off two-factor"}
            </button>
          </>
        )}

        <div className="flex flex-col gap-2 pt-1 text-center">
          {mode === "email" && (
            <button
              type="button"
              onClick={() => email && void sendCode(email)}
              disabled={wait > 0}
              className={`${LINK} disabled:no-underline disabled:opacity-60`}
            >
              {resendLabel(wait)}
            </button>
          )}
          {mode === "totp" && email && (
            <button type="button" onClick={() => show("email")} className={LINK}>
              Email me a code instead
            </button>
          )}
          {mode === "email" && factorId && (
            <button type="button" onClick={() => show("totp")} className={LINK}>
              Use your authenticator app instead
            </button>
          )}
          <button
            type="button"
            onClick={() => show(mode !== "recovery" ? "recovery" : factorId ? "totp" : "email")}
            className={LINK}
          >
            {mode === "recovery"
              ? "Back to entering a code"
              : factorId
                ? "Lost your authenticator? Use a backup code"
                : "Can't get the email? Use a backup code"}
          </button>
          <button
            type="button"
            onClick={signOut}
            className="flex items-center justify-center gap-1.5 text-xs font-semibold text-faint transition-colors hover:text-muted"
          >
            <ArrowLeft size={13} />
            Sign out and use a different account
          </button>
        </div>
      </div>
    </div>
  );
}
