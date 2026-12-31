"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { createSideClient } from "@/lib/supabase/side";
import { CodeBoxes } from "@/components/auth/flow/CodeBoxes";
import { Field } from "@/components/auth/flow/Field";
import { FlowScreen, PRIMARY, TEXT_LINK } from "@/components/auth/flow/FlowScreen";
import { PersonName, PersonPhoto, personPictures } from "@/components/auth/flow/Person";
import { Postcard } from "@/components/auth/flow/Postcard";
import { WallTop } from "@/components/auth/flow/PhotoWall";
import { passEmailStep, type EmailStepAuth, type EmailStepDb } from "@hypefy/core/email-step";
import { emailStepOn } from "@hypefy/core/mfa-gate";
import { spendBackupCode, type ProofDb } from "@hypefy/core/session-proofs";
import { readSignInPerson, type PersonDb, type SignInPerson } from "@hypefy/core/sign-in-person";
import { helloName } from "@hypefy/core/signup-flow";
import { resendLabel, sendStepUpCode } from "@hypefy/core/step-up";
import { useCountdown } from "@/lib/useCountdown";

/**
 * The screen you land on when a session hasn't cleared its second factor. It
 * carries on from the password page: the same banner, photo and name, and
 * a glass box for each digit (design B, his pick, 23 Dec 2026).
 *
 * Deliberately in the (auth) group, not (app). Under (app) the layout would
 * redirect an account with no date_of_birth to /age-check, which the MFA gate
 * then bounces straight back here — an unrecoverable loop, and most accounts
 * created before the age-gate migration have no date on record.
 *
 * Carries its own sign-out, too: this session cannot reach /settings/account,
 * so without "Not you?" the only ways out are clearing cookies or knowing the
 * code. There is no Back arrow until a backup code is being typed: it would
 * sign out, and on the phone Android's Back does whatever the arrow does.
 */
export function Verify2faCard() {
  const [supabase] = useState(createClient);

  const [factorId, setFactorId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempts, setAttempts] = useState(0);
  /** Null until it is known which code to ask for. */
  const [mode, setMode] = useState<"totp" | "email" | "recovery" | null>(null);
  const [person, setPerson] = useState<SignInPerson | null>(null);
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
    /*
     * Their photo and name, as the password page had them. Asked as nobody:
     * until the code is in, the database refuses this session everything,
     * their own profile included.
     */
    void supabase.auth.getSession().then(async (here) => {
      const id = here.data.session?.user?.id;
      const found = id ? await readSignInPerson(createSideClient() as unknown as PersonDb, "id", id) : null;
      if (live) setPerson(found);
    }).catch(() => {});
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
      const byEmail = !!address && !verified;
      setMode(byEmail ? "email" : "totp");
      if (byEmail) void sendCode(address);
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
    const problem = await spendBackupCode(supabase as unknown as ProofDb, recoveryCode);
    if (problem) {
      setBusy(false);
      setError(problem);
      return;
    }
    // Two-step stays on. A hard navigation, for the reason above.
    window.location.href = "/home";
  }

  async function signOut() {
    await supabase.auth.signOut();
    window.location.href = "/";
  }

  /** Known, and not an emailed code: that one has its own picture. */
  const pictured = mode !== null && mode !== "email";
  const ready =
    mode === "recovery" ? !!recoveryCode.trim() : code.length >= 6 && !!(mode === "email" ? email : factorId);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !ready) return;
    void (mode === "recovery" ? recover() : mode === "email" ? verifyEmail() : verify());
  }

  return (
    <form onSubmit={submit}>
      <FlowScreen
        onBack={mode === "recovery" ? () => show(factorId ? "totp" : "email") : undefined}
        side={personPictures(person).side}
        top={pictured ? (personPictures(person).top ?? <WallTop />) : undefined}
        footer={
          mode ? (
            <button type="submit" disabled={busy || !ready} className={PRIMARY}>
              {busy ? "Checking…" : "Continue"}
            </button>
          ) : error ? (
            <button type="button" onClick={() => window.location.reload()} className={PRIMARY}>Try again</button>
          ) : undefined
        }
      >
        {/* The code's own picture, above the boxes so the keyboard never covers it. */}
        {mode === "email" ? (
          <div className="-mx-6 flex justify-center overflow-x-clip pb-2">
            <Postcard name={person?.username ?? ""} digits={code.length} done={false} />
          </div>
        ) : (
          pictured && person && <PersonPhoto person={person} onLeave={signOut} />
        )}
        <div>
          <PersonName>{person ? `Hi, ${helloName(person.name)}` : "One more step"}</PersonName>
          <p className="mt-1.5 text-base leading-normal text-[#b4b4b4]">
            {mode === "totp" ? (
              "Open your authenticator app and type the code for Hypefy."
            ) : mode === "recovery" ? (
              "Enter one of your backup codes. Each one works once."
            ) : mode === "email" && sent ? (
              <>
                We sent a code to <span className="block break-words font-bold text-foreground">{email}</span>
              </>
            ) : mode === "email" && !error ? (
              "We're emailing you a code."
            ) : null}
          </p>
        </div>

        {(mode === "email" || mode === "totp") && (
          <CodeBoxes
            key={mode}
            label={mode === "email" ? "Code from your email" : "Code from your app"}
            value={code}
            onChange={(next) => {
              setCode(next);
              setError(null);
            }}
            error={error}
          />
        )}
        {mode === "recovery" && (
          <Field
            label="Backup code"
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            autoFocus
            placeholder="xxxxx-xxxxx"
            value={recoveryCode}
            onChange={(v) => {
              setRecoveryCode(v);
              setError(null);
            }}
            error={error}
          />
        )}
        {!mode && error && <p role="alert" className="text-sm font-semibold text-[#fca5a5]">{error}</p>}

        {mode && (
          <div className="-mt-2 flex flex-wrap justify-between gap-x-4">
            {mode === "recovery" ? (
              <button type="button" onClick={() => show(factorId ? "totp" : "email")} className={TEXT_LINK}>
                Back to entering a code
              </button>
            ) : (
              <button type="button" onClick={() => show("recovery")} className={TEXT_LINK}>Use a backup code</button>
            )}
            {mode === "email" && (
              <button
                type="button"
                onClick={() => email && void sendCode(email)}
                disabled={wait > 0}
                className={`${TEXT_LINK} disabled:text-[#b4b4b4]`}
              >
                {resendLabel(wait)}
              </button>
            )}
            {mode === "totp" && email && (
              <button type="button" onClick={() => show("email")} className={TEXT_LINK}>Email me a code instead</button>
            )}
            {mode === "email" && factorId && (
              <button type="button" onClick={() => show("totp")} className={TEXT_LINK}>Use your authenticator app instead</button>
            )}
          </div>
        )}
        {/* A phone has this beside the photo; without a photo, here. */}
        <button type="button" onClick={signOut} className={`${TEXT_LINK} ${person && pictured ? "hidden lg:flex" : ""}`}>Not you?</button>
      </FlowScreen>
    </form>
  );
}
