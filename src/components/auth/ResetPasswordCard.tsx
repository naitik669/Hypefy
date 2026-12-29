"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MIN_PASSWORD } from "@hypefy/core/signup-check";
import { needsAuthenticator, readRecoveryLink, type RecoveryLink } from "@hypefy/core/password-reset";
import { CodeBoxes } from "@/components/auth/flow/CodeBoxes";
import { Field } from "@/components/auth/flow/Field";
import { FlowScreen, PRIMARY, TEXT_LINK, Title } from "@/components/auth/flow/FlowScreen";
import { createClient } from "@/lib/supabase/client";
import { afterPasswordReset } from "@/lib/e2ee/vault";
import { E2EE_ENABLED } from "@/lib/e2ee/flag";

const SUB = "-mt-1 text-[15px] leading-normal text-[#b4b4b4] [overflow-wrap:anywhere]";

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

  if (checking) {
    return (
      <FlowScreen>
        <p role="status" className="text-[15px] text-[#b4b4b4]">Checking your link…</p>
      </FlowScreen>
    );
  }

  if (!authed) {
    return (
      <FlowScreen backHref="/signin" footer={<Link href="/signin" className={PRIMARY}>Back to sign in</Link>}>
        <Title>Link expired.</Title>
        <p className={SUB}>
          Reset links can only be opened once, and they run out after an hour. Ask for a fresh one and it&rsquo;ll work.
        </p>
      </FlowScreen>
    );
  }

  if (done) {
    return (
      <FlowScreen>
        <Title>Password updated.</Title>
        <p role="status" className={SUB}>Taking you in…</p>
        <p className="rounded-2xl bg-[#1a1a1a] px-4 py-3 text-[15px] leading-normal text-[#d4d4d4]">
          Using the app? Sign in there with your new password.
        </p>
        {recoveryOnly && (
          <p className="rounded-2xl bg-[#1a1a1a] px-4 py-3 text-[15px] leading-normal text-[#d4d4d4]">
            Your encrypted messages now open on a new device with your recovery code, not this password. Keep that code handy.
          </p>
        )}
      </FlowScreen>
    );
  }

  return (
    <form onSubmit={submit}>
      <FlowScreen
        backHref="/signin"
        footer={
          <button type="submit" disabled={saving || !password || !confirm || (!!factorId && code.length < 6)} className={PRIMARY}>
            {saving ? "Saving…" : "Update password"}
          </button>
        }
      >
        <Title>{factorId ? "One more step." : "Set a new password."}</Title>
        <p className={SUB}>
          {factorId
            ? "Open your authenticator app and type the code for Hypefy."
            : email
              ? `For ${email}`
              : "Pick something you haven\u2019t used here before."}
        </p>
        {factorId ? (
          <>
            <CodeBoxes
              label="Code from your app"
              value={code}
              onChange={(next) => {
                setCode(next);
                setError(null);
              }}
              error={error}
            />
            <p className="text-sm leading-normal text-[#b4b4b4]">
              Lost your authenticator? Sign in with a backup code, turn it off in Settings, Security, then ask for a new link.
            </p>
            <Link href="/verify-2fa" className={`${TEXT_LINK} -mt-3 self-start text-foreground`}>
              Use a backup code
            </Link>
          </>
        ) : (
          <>
            <Field
              label="New password"
              type="password"
              required
              autoFocus
              autoComplete="new-password"
              value={password}
              onChange={(v) => {
                setPassword(v);
                setError(null);
              }}
              note={`${MIN_PASSWORD} or more characters`}
              met={password.length >= MIN_PASSWORD}
            />
            <Field
              label="Confirm new password"
              type="password"
              required
              autoComplete="new-password"
              value={confirm}
              onChange={(v) => {
                setConfirm(v);
                setError(null);
              }}
              error={error}
            />
          </>
        )}
      </FlowScreen>
    </form>
  );
}
