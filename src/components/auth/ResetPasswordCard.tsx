"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { KeyRound } from "lucide-react";
import { needsAuthenticator, readRecoveryLink, type RecoveryLink } from "@hypefy/core/password-reset";
import { CodeBoxes } from "@/components/auth/flow/CodeBoxes";
import { Field } from "@/components/auth/flow/Field";
import { TEXT_LINK } from "@/components/auth/flow/FlowScreen";
import { createClient } from "@/lib/supabase/client";
import { afterPasswordReset } from "@/lib/e2ee/vault";
import { E2EE_ENABLED } from "@/lib/e2ee/flag";

/**
 * Sets a new password at the end of the recovery flow.
 *
 * The reset email used to point straight at /auth/callback, which exchanged
 * the code and forwarded to "/". That signed the person in — with the old
 * password still in place and no screen anywhere that could change it. The
 * link "worked" and the password never moved, which is exactly what a
 * broken reset feels like from the outside.
 *
 * The link brings its session after the # of the address, so it opens on any
 * device (@hypefy/core/password-reset). Links sent before 25 Dec 2026 were
 * exchanged by the callback instead and arrive already signed in. With
 * neither, the link was stale or already used, and saying so is more useful
 * than a failing form.
 *
 * An account with an authenticator is asked for its code once the password is
 * typed: the auth server refuses the change until then, and this page used to
 * show that refusal with nowhere to type one.
 */
export function ResetPasswordCard() {
  const supabase = createClient();
  const router = useRouter();

  const [checking, setChecking] = useState(true);
  const [authed, setAuthed] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  /** Set when the reset left encrypted messages reachable only by recovery code. */
  const [recoveryOnly, setRecoveryOnly] = useState(false);
  /** Whose password this is: the link may not be for whoever was signed in here. */
  const [email, setEmail] = useState<string | null>(null);
  /** Set while the authenticator's code is being asked for. */
  const [factorId, setFactorId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  /** Read once: an effect may run twice, and the first run wipes the address. */
  const link = useRef<RecoveryLink | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!link.current) {
        const refused = new URLSearchParams(window.location.search).get("link") === "refused";
        link.current = refused ? { kind: "refused" } : readRecoveryLink(window.location.hash);
        // The session is a key to the account: out of the address bar and history.
        if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
      }
      const arrived = link.current;
      const { data, error } =
        arrived.kind === "tokens"
          ? await supabase.auth.setSession({
              access_token: arrived.access_token,
              refresh_token: arrived.refresh_token,
            })
          : await supabase.auth.getSession();
      if (cancelled) return;
      // A refused link must not fall back on whoever is signed in here.
      const session = error || arrived.kind === "refused" ? null : data.session;
      setAuthed(!!session);
      setEmail(session?.user?.email ?? null);
      setChecking(false);
      // This browser may never have had the invite code, and Home is behind it.
      if (session) void fetch("/api/gate/member", { method: "POST" }).catch(() => {});
    })();
    return () => {
      cancelled = true;
    };
  }, [supabase]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;

    if (password.length < 8) {
      setError("Use at least 8 characters.");
      return;
    }
    if (password !== confirm) {
      setError("Those passwords don't match.");
      return;
    }

    setSaving(true);
    setError(null);

    if (factorId) {
      const { error: wrong } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
      if (wrong) {
        setError("That code didn't match. They change every 30 seconds.");
        setCode("");
        setSaving(false);
        return;
      }
    }

    const { error } = await supabase.auth.updateUser({ password });

    if (error && needsAuthenticator(error) && !factorId) {
      const { data: factors } = await supabase.auth.mfa.listFactors();
      const app = factors?.all.find((f) => f.factor_type === "totp" && f.status === "verified");
      if (app) setFactorId(app.id);
      else setError("Couldn't reach Hypefy. Check your connection and try again.");
      setSaving(false);
      return;
    }
    if (error) {
      // Back to the password, which is what was refused. The code is spent.
      setFactorId(null);
      setCode("");
      setError(error.message);
      setSaving(false);
      return;
    }

    // What a reset does to encrypted messages depends on whether this browser
    // ever held the key. If it did, the new password is wrapped around it and
    // nothing changes. If not — the usual case, since the link is opened
    // wherever the email is — the old password wrapper opens nothing now and
    // the recovery code is the only way in. That has to be said before the
    // person is whisked away, not discovered on their next phone.
    const { data: { user } } = await supabase.auth.getUser();
    const vault = user && E2EE_ENABLED ? await afterPasswordReset(user.id, password) : "none";
    const needsCode = vault === "recovery-only" || vault === "failed";
    if (needsCode) setRecoveryOnly(true);

    setDone(true);
    // Straight into the app — updateUser leaves the session signed in, so
    // bouncing back to /signin would only ask for the password just set.
    setTimeout(() => {
      router.push("/home");
      router.refresh();
    }, needsCode ? 7000 : 2500);
  }

  const shell =
    "animate-rise relative overflow-hidden rounded-[28px] border border-white/10 bg-white/[0.04] p-7 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.8)] backdrop-blur-2xl";

  if (checking) {
    return (
      <div className={shell}>
        <p className="text-center text-sm text-muted">Checking your link…</p>
      </div>
    );
  }

  if (!authed) {
    return (
      <div className={shell}>
        <h1 className="text-[22px] font-extrabold tracking-tight">
          Link expired<span className="text-accent">.</span>
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Reset links can only be opened once, and they run out after an hour.
          Ask for a fresh one and it&rsquo;ll work.
        </p>
        <Link
          href="/signin"
          className="mt-6 flex h-12 w-full items-center justify-center rounded-xl bg-white text-sm font-semibold text-black transition hover:bg-white/90"
        >
          Back to sign in
        </Link>
      </div>
    );
  }

  return (
    <div className={shell}>
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/25 to-transparent"
      />

      <div className="flex flex-col items-center text-center">
        <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent/15 text-accent">
          <KeyRound size={22} />
        </span>
        <h1 className="mt-3 text-2xl font-bold tracking-tight text-foreground">
          {factorId && !done ? "One more step" : "Set a new password"}
        </h1>
        <p className="mt-1 max-w-full break-words text-[13px] text-muted">
          {factorId && !done
            ? "Open your authenticator app and type the code for Hypefy."
            : email
              ? `For ${email}`
              : "Pick something you haven\u2019t used here before."}
        </p>
      </div>

      {done ? (
        <div className="mt-6 flex flex-col gap-3">
          <p className="rounded-xl border border-accent/20 bg-accent/10 px-3 py-2.5 text-center text-xs font-medium text-accent">
            Password updated. Taking you in…
          </p>
          <p className="text-center text-xs leading-relaxed text-muted">
            Using the app? Sign in there with your new password.
          </p>
          {recoveryOnly && (
            <p className="rounded-xl border border-border bg-white/[0.04] px-3 py-2.5 text-center text-xs leading-relaxed text-muted">
              Your encrypted messages now open on a new device with your recovery code, not this
              password. Keep that code handy.
            </p>
          )}
        </div>
      ) : (
        <form onSubmit={submit} className="mt-6 flex flex-col gap-3">
          {factorId ? (
            <CodeBoxes
              label="Code from your app"
              value={code}
              onChange={(next) => {
                setCode(next);
                setError(null);
              }}
              error={error}
            />
          ) : (
            <>
              <Field
                label="New password"
                type="password"
                required
                autoFocus
                autoComplete="new-password"
                placeholder="At least 8 characters"
                value={password}
                onChange={setPassword}
              />
              <Field
                label="Confirm new password"
                type="password"
                required
                autoComplete="new-password"
                value={confirm}
                onChange={setConfirm}
              />

              {error ? (
                <p
                  role="alert"
                  className="rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger"
                >
                  {error}
                </p>
              ) : null}
            </>
          )}

          <button
            type="submit"
            disabled={saving || !password || !confirm || (!!factorId && code.length < 6)}
            className="mt-1 flex h-12 w-full items-center justify-center rounded-xl bg-white text-sm font-semibold text-black transition hover:bg-white/90 active:scale-[0.99] disabled:opacity-60"
          >
            {saving ? "Saving…" : "Update password"}
          </button>
          {factorId && (
            <p className="text-center text-xs leading-relaxed text-muted">
              Lost your authenticator? Sign in with a backup code, turn it off in Settings, Security, then ask for a
              new link.
              <Link href="/verify-2fa" className={`${TEXT_LINK} text-foreground`}>
                Use a backup code
              </Link>
            </p>
          )}
        </form>
      )}
    </div>
  );
}
