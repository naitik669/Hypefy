"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Mail } from "lucide-react";
import { isMember } from "@hypefy/core/member-code";
import { justSentWait } from "@hypefy/core/step-up";
import { CODE_LENGTH, countdown, inboxFor, RESEND_SECONDS } from "@hypefy/core/signup-flow";
import { createClient } from "@/lib/supabase/client";
import { takeReturnPath } from "@/lib/return-path";
import { CodeBoxes } from "@/components/auth/flow/CodeBoxes";
import { FlowScreen, PRIMARY, QUIET, SideWall, TEXT_LINK, Title } from "@/components/auth/flow/FlowScreen";
import { Postcard } from "@/components/auth/flow/Postcard";
import { readClaimedName } from "@/lib/claimed-name";

/**
 * "Check your email": the code that finishes a sign-up, or signs someone in
 * without a password. A page of its own, not a popup (his call, 23 Dec).
 *
 * The sign-up email carries a link as well as the code, and only the link
 * until its template in Supabase prints the code. Someone who taps it lands
 * in a new tab, so this page also notices when they come back signed in.
 */
export function CodeScreen({ email, kind }: { email: string; kind: "signup" | "signin" }) {
  const supabase = createClient();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // One was sent on the way here.
  const [wait, setWait] = useState(RESEND_SECONDS);
  const [name, setName] = useState("");
  const [done, setDone] = useState(false);
  const back = kind === "signup" ? `/signup${email ? `?fix=1&email=${encodeURIComponent(email)}` : ""}` : "/signin";

  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  useEffect(() => {
    // The browser's storage, so not known until the page is in it.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (kind === "signup") setName(readClaimedName());
    if (kind !== "signup") return;
    async function confirmedElsewhere() {
      if (document.visibilityState !== "visible") return;
      const here = await supabase.auth.getSession();
      // Only this address: adding an account keeps the old one signed in here.
      if (here.data.session?.user.email?.toLowerCase() === email.toLowerCase()) window.location.href = "/setup-profile";
    }
    document.addEventListener("visibilitychange", confirmedElsewhere);
    return () => document.removeEventListener("visibilitychange", confirmedElsewhere);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [email, kind]);

  // A full load, not router.push: that can still carry the signed-out
  // answer for the next page, which sends a new account back to sign in.
  function onward() {
    window.location.href = kind === "signup" ? (isMember(email) ? "/home" : "/setup-profile") : (takeReturnPath() ?? "/home");
  }

  /** Runs by itself on the sixth digit, and from the button after a refusal. */
  async function verify(code: string) {
    if (busy || code.length < CODE_LENGTH) return;
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.verifyOtp({ email, token: code, type: "email" });
    if (error) {
      setBusy(false);
      const wrong = error.code === "otp_expired" || /expired|invalid/i.test(error.message);
      // Emptied, so the next digit starts the right one. After anything else
      // the code may be fine, and stays for the button.
      if (wrong) setCode("");
      setError(wrong ? "That code isn't right. Try the newest email." : error.message);
      return;
    }
    // A sign-up gets to see its card stamped. Signing in just goes in.
    if (kind === "signin") return onward();

    setBusy(false);
    setDone(true);
  }

  async function resend() {
    if (wait > 0) return;
    setError(null);
    setNotice(null);
    const { error } =
      kind === "signup" && !isMember(email)
        ? await supabase.auth.resend({ type: "signup", email, options: { emailRedirectTo: `${window.location.origin}/auth/callback` } })
        : await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
    // One went out moments ago: it is in the inbox, so nothing failed.
    const early = justSentWait(error);
    if (early !== null) {
      setNotice("We just sent one. Use the newest email.");
      setWait(early);
      return;
    }
    if (error) {
      setError(error.message);
      return;
    }
    setCode("");
    setNotice("Sent. Use the newest email.");
    setWait(RESEND_SECONDS);
  }

  if (!email) {
    return (
      <FlowScreen backHref={back} footer={<Link href={back} className={PRIMARY}>Start again</Link>}>
        <Title>Check your email.</Title>
        <p className="text-base text-[#b4b4b4]">We&apos;ve lost track of which email this was for.</p>
      </FlowScreen>
    );
  }

  const inbox = inboxFor(email);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (done) onward();
        else void verify(code);
      }}
    >
      <FlowScreen
        step={kind === "signup" ? "verify" : undefined}
        backHref={back}
        side={kind === "signup" && name ? <SideWall name={name} /> : undefined}
        footer={
          done ? (
            <div className="flex flex-col justify-end gap-3 lg:min-h-[200px] lg:justify-start">
              <p role="status" className="flex items-center justify-center gap-2 text-[17px] font-extrabold">
                <Check size={20} strokeWidth={3.4} aria-hidden className="shrink-0 text-accent" />
                {/* Only whoever could read the email gets this far, so now it can be said. */}
                {isMember(email) ? "This email already has an account. You're back in it." : "That's it. Email confirmed."}
              </p>
              <button key="on" type="submit" autoFocus className={PRIMARY}>{isMember(email) ? "Go to Home" : "Make your profile"}</button>
            </div>
          ) : (
            <>
              {/* Said to everyone, so it tells nobody whether the address was
                  already registered: sign-up answers the same either way. */}
              <p className="pb-2.5 text-center text-sm leading-normal text-[#b4b4b4]">
                Nothing there? Look in spam.
                {kind === "signup" && (
                  <>
                    {" "}If the email has a button, tapping it works too. Been here before?{" "}
                    <Link href="/signin" className="font-bold text-foreground">Sign in</Link>
                  </>
                )}
              </p>
              {code.length === CODE_LENGTH ? (
                <button key="verify" type="submit" disabled={busy} className={PRIMARY}>
                  {busy ? "Checking…" : "Verify"}
                </button>
              ) : (
                inbox && (
                  <a href={inbox} target="_blank" rel="noreferrer" className={QUIET}>
                    <Mail size={20} aria-hidden />
                    Open my email
                  </a>
                )
              )}
              <Link href={back} className={`${TEXT_LINK} text-[#b4b4b4]`}>
                <span>Wrong address? <span className="font-bold text-foreground">Change it</span></span>
              </Link>
            </>
          )
        }
      >
        <Title>Check your email.</Title>
        <p className="-mt-1 text-[15px] leading-normal text-[#b4b4b4] [overflow-wrap:anywhere]">
          We sent six digits to <span className="font-bold text-foreground">{email}</span>
        </p>
        <CodeBoxes
          label="Code from the email"
          value={code}
          onChange={(next) => {
            if (done || busy) return;
            setCode(next);
            setError(null);
            void verify(next);
          }}
          error={error}
          done={done}
          aside={
            <button type="button" onClick={resend} disabled={wait > 0 || done} className={`${TEXT_LINK} shrink-0 disabled:text-[#b4b4b4]`}>
              {wait > 0 ? `Send again in ${countdown(wait)}` : "Send again"}
            </button>
          }
        />
        {notice && !error && !done && <p role="status" className="-mt-1 text-sm font-semibold text-[#d4d4d4]">{notice}</p>}
        <div className="-mx-6 flex justify-center overflow-x-clip py-6">
          <Postcard name={kind === "signup" && !(done && isMember(email)) ? name : ""} digits={code.length} done={done} />
        </div>
      </FlowScreen>
    </form>
  );
}
