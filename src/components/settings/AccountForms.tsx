"use client";

import { useEffect, useState } from "react";
import { emailStepOn } from "@hypefy/core/mfa-gate";
import { Loader2, Check, Eye, EyeOff } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useStepUp } from "@/components/auth/StepUpDialog";
import { afterPasswordChange } from "@/lib/e2ee/vault";
import { E2EE_ENABLED } from "@/lib/e2ee/flag";
import { hasPasswordIdentity } from "@hypefy/core/step-up";

export function AccountForms({ currentEmail }: { currentEmail: string }) {
  const supabase = createClient();
  const { requireStepUp, stepUpDialog } = useStepUp();

  // ── Email change ──
  const [newEmail, setNewEmail] = useState("");
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailMsg, setEmailMsg] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  async function changeEmail() {
    if (emailBusy || !newEmail.trim() || newEmail.trim() === currentEmail)
      return;
    // Changing the email is the classic account-takeover step: the
    // confirmation links go to both addresses, and after that the recovery
    // path belongs to whoever holds the new one.
    if (!(await requireStepUp())) return;
    setEmailBusy(true);
    setEmailMsg(null);
    const { error } = await supabase.auth.updateUser({
      email: newEmail.trim(),
    });
    setEmailBusy(false);
    if (error) {
      setEmailMsg({ ok: false, text: error.message });
      return;
    }
    setEmailMsg({
      ok: true,
      text: "Check both inboxes, confirm the change from the links we sent.",
    });
    setNewEmail("");
  }

  // ── Password change ──
  // An account made with Google has no password, so there is no "current
  // password" to ask for: it sets its first one, confirmed by the emailed
  // code the step-up sends. null until the identities have been read.
  const [hasPassword, setHasPassword] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (live) setHasPassword(hasPasswordIdentity(user?.identities));
    });
    return () => {
      live = false;
    };
  }, [supabase]);
  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [pwBusy, setPwBusy] = useState(false);
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(
    null
  );

  async function setFirstPassword() {
    if (pwBusy || newPw.length < 8) return;
    setPwMsg(null);
    if (!(await requireStepUp({ maxAge: 0 }))) return;
    setPwBusy(true);
    const { error } = await supabase.auth.updateUser({ password: newPw });
    setPwBusy(false);
    if (error) {
      setPwMsg({ ok: false, text: error.message });
      return;
    }
    setHasPassword(true);
    setNewPw("");
    setPwMsg({ ok: true, text: "Password set. You can sign in with it as well as Google." });
    await supabase.rpc("log_security_alert", { p_body: "A password was added to your account" });
  }

  async function changePassword() {
    if (hasPassword === false) return setFirstPassword();
    if (pwBusy || !currentPw || newPw.length < 8) return;
    setPwBusy(true);
    setPwMsg(null);

    // Re-auth with the current password first.
    //
    // For an account with two-factor on, this path is a trap that the new
    // middleware gate would spring: signInWithPassword mints a BRAND NEW
    // session at aal1, demoting the live aal2 one, and the next navigation
    // bounces to the challenge screen — possibly after updateUser has already
    // run, so the password changed and the user is staring at a code prompt
    // wondering whether it worked. Those accounts re-authenticate with their
    // factor instead, which leaves the session where it is.
    const { data: factors } = await supabase.auth.mfa.listFactors();
    const totp = (factors?.all ?? []).find(
      (f) => f.factor_type === "totp" && f.status === "verified"
    );

    // The same trap with email codes on: a password sign-in owes one.
    const who = await supabase.auth.getUser();
    if (who.error) {
      setPwBusy(false);
      setPwMsg({ ok: false, text: "Couldn't reach Hypefy. Check your connection and try again." });
      return;
    }
    if (totp || emailStepOn(who.data.user)) {
      setPwBusy(false);
      if (!(await requireStepUp({ maxAge: 0 }))) return;
      setPwBusy(true);
    } else {
      const { error: authErr } = await supabase.auth.signInWithPassword({
        email: currentEmail,
        password: currentPw,
      });
      if (authErr) {
        setPwBusy(false);
        setPwMsg({ ok: false, text: "Current password is incorrect." });
        return;
      }
    }

    const { error } = await supabase.auth.updateUser({ password: newPw });
    setPwBusy(false);
    if (error) {
      setPwMsg({ ok: false, text: error.message });
      return;
    }
    // The password that opens the encryption vault has to follow this one,
    // or the new password would sign in fine and unlock nothing. Both the
    // old and the new are in hand right now, which never happens again.
    // The recovery code is untouched either way, so a failure here is not
    // fatal — but the person is told, not left to find out on a new phone.
    const { data: { user } } = await supabase.auth.getUser();
    const vault = user && E2EE_ENABLED ? await afterPasswordChange(user.id, currentPw, newPw) : "none";
    setPwMsg({
      ok: true,
      text:
        vault === "failed"
          ? "Password updated. It won't open your encrypted messages on a new device — use your recovery code there."
          : "Password updated.",
    });
    setCurrentPw("");
    setNewPw("");
    await supabase.rpc("log_security_alert", {
      p_body: "Your password was changed",
    });
  }

  return (
    <div className="flex flex-col gap-6">
      {stepUpDialog}
      {/* Email */}
      <section className="rounded-2xl border border-border bg-surface p-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">
          Email
        </p>
        <p className="mt-1 text-sm">{currentEmail}</p>

        <div className="mt-3 flex flex-col gap-2">
          <input
            type="email"
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            placeholder="New email address"
            className="input"
          />
          <button
            type="button"
            onClick={changeEmail}
            disabled={emailBusy || !newEmail.trim()}
            className="flex h-10 items-center justify-center gap-2 rounded-xl bg-accent text-sm font-bold text-accent-ink disabled:opacity-50"
          >
            {emailBusy ? (
              <Loader2 size={15} className="animate-spin" />
            ) : (
              "Change email"
            )}
          </button>
          {emailMsg && (
            <p
              className={`flex items-start gap-1.5 text-xs ${
                emailMsg.ok ? "text-accent" : "text-danger"
              }`}
            >
              {emailMsg.ok && <Check size={13} className="mt-px shrink-0" />}
              {emailMsg.text}
            </p>
          )}
        </div>
      </section>

      {/* Password */}
      <section className="rounded-2xl border border-border bg-surface p-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">
          Password
        </p>

        <div className="mt-3 flex flex-col gap-2">
          {hasPassword === false ? (
            <p className="text-xs text-muted">
              You sign in with Google, so there&apos;s no password yet. Set one
              and you can sign in with either.
            </p>
          ) : (
            <input
              type="password"
              value={currentPw}
              onChange={(e) => setCurrentPw(e.target.value)}
              placeholder="Current password"
              autoComplete="current-password"
              className="input"
            />
          )}
          <div className="relative">
            <input
              type={showPw ? "text" : "password"}
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              placeholder="New password (min 8 characters)"
              autoComplete="new-password"
              className="input pr-10"
            />
            <button
              type="button"
              tabIndex={-1}
              onClick={() => setShowPw((v) => !v)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-faint"
            >
              {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          <button
            type="button"
            onClick={changePassword}
            disabled={pwBusy || (hasPassword !== false && !currentPw) || newPw.length < 8}
            className="flex h-10 items-center justify-center gap-2 rounded-xl bg-accent text-sm font-bold text-accent-ink disabled:opacity-50"
          >
            {pwBusy ? (
              <Loader2 size={15} className="animate-spin" />
            ) : hasPassword === false ? (
              "Set password"
            ) : (
              "Change password"
            )}
          </button>
          {pwMsg && (
            <p
              className={`flex items-start gap-1.5 text-xs ${
                pwMsg.ok ? "text-accent" : "text-danger"
              }`}
            >
              {pwMsg.ok && <Check size={13} className="mt-px shrink-0" />}
              {pwMsg.text}
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
