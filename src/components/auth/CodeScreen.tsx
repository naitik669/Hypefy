"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { justSentWait } from "@hypefy/core/step-up";
import { cleanCode, codeBoxes, CODE_LENGTH, countdown, RESEND_SECONDS } from "@hypefy/core/signup-flow";
import { createClient } from "@/lib/supabase/client";
import { takeReturnPath } from "@/lib/return-path";
import { FlowScreen, PRIMARY, SideWall, TEXT_LINK, Title } from "@/components/auth/flow/FlowScreen";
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
  const back = kind === "signup" ? `/signup${email ? `?email=${encodeURIComponent(email)}` : ""}` : "/signin";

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

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    if (busy || code.length < CODE_LENGTH) return;
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.verifyOtp({ email, token: code, type: "email" });
    if (error) {
      setBusy(false);
      setError(
        error.code === "otp_expired" || /expired|invalid/i.test(error.message)
          ? "That code isn't right. Try the newest email."
          : error.message,
      );
      return;
    }
    // A full load, not router.push: that can still carry the signed-out
    // answer for the next page, which sends a new account back to sign in.
    window.location.href = kind === "signup" ? "/setup-profile" : (takeReturnPath() ?? "/home");
  }

  async function resend() {
    if (wait > 0) return;
    setError(null);
    setNotice(null);
    const { error } =
      kind === "signup"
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
        <Title>Check your email</Title>
        <p className="text-base text-[#b4b4b4]">We&apos;ve lost track of which email this was for.</p>
      </FlowScreen>
    );
  }

  const boxes = codeBoxes(code);
  return (
    <form onSubmit={verify}>
      <FlowScreen
        step={kind === "signup" ? "verify" : undefined}
        backHref={back}
        side={kind === "signup" && name ? <SideWall name={name} /> : undefined}
        footer={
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
            <button type="submit" disabled={busy || code.length < CODE_LENGTH} className={PRIMARY}>
              {busy ? "Checking…" : "Verify"}
            </button>
          </>
        }
      >
        <Title>Check your email</Title>
        <p className="text-base leading-normal text-[#b4b4b4]">
          We sent a code to <span className="break-all font-bold text-foreground">{email}</span>
        </p>
        <div className="relative flex gap-2">
          {boxes.map((digit, i) => (
            <span
              key={i}
              aria-hidden
              data-code-box
              className={`flex h-16 min-w-0 flex-1 items-center justify-center rounded-2xl bg-[#1a1a1a] text-[28px] font-extrabold ring-inset ${
                error ? "ring-2 ring-[#f87171]" : i === code.length ? "ring-2 ring-white" : ""
              }`}
            >
              {digit}
            </span>
          ))}
          {/* One real field over the boxes, so pasting and the phone's own
              "from Messages" fill both work. */}
          <input
            aria-label="Code from the email"
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            value={code}
            onChange={(e) => {
              setCode(cleanCode(e.target.value));
              setError(null);
            }}
            className="absolute inset-0 h-full w-full cursor-text text-base opacity-0"
          />
        </div>
        {error && <p role="alert" className="text-sm font-semibold text-[#fca5a5]">{error}</p>}
        {notice && !error && <p role="status" className="text-sm font-semibold text-accent">{notice}</p>}
        <div className="-mt-1 flex justify-between">
          <Link href={back} className={TEXT_LINK}>Change email</Link>
          <button type="button" onClick={resend} disabled={wait > 0} className={`${TEXT_LINK} disabled:text-[#b4b4b4]`}>
            {wait > 0 ? `Send again in ${countdown(wait)}` : "Send again"}
          </button>
        </div>
      </FlowScreen>
    </form>
  );
}
