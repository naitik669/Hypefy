"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check } from "lucide-react";
import { FlowScreen, PRIMARY, Title } from "@/components/auth/flow/FlowScreen";

/** Why an invite link landed here (/i/<code>, 0234), in words. */
export const INVITE_NOTICE = {
  used: "That invite link has been used up or no longer works. Ask whoever sent it for a new one, or enter a code.",
  slow: "Too many tries from here. Wait a few minutes, then open the link again.",
} as const;

/** How long the ticket says "You're in" before the page opens. */
const WELCOME_MS = 800;

/**
 * Invite-code entry, drawn as a ticket (29 Dec 2026). The code is typed on the
 * ticket itself, which turns pink for a wrong one.
 *
 * The QR on hypefy.chat points here, so most people meeting this arrive
 * without a code: the waitlist is a button of its own, not a link in a
 * sentence. A member on a new browser has one too.
 */
export function GateCard({ notice }: { notice?: keyof typeof INVITE_NOTICE } = {}) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [welcome, setWelcome] = useState(false);

  // Signed in already, on a browser that never had the code: Google comes
  // back this way. Only a member is let through, and only then does it reload.
  useEffect(() => {
    let gone = false;
    void fetch("/api/gate/member", { method: "POST" })
      .then((res) => {
        if (res.ok && !gone && !window.location.pathname.startsWith("/gate")) window.location.reload();
      })
      .catch(() => null);
    return () => {
      gone = true;
    };
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || welcome || !code.trim()) return;

    setBusy(true);
    setError(null);

    try {
      const res = await fetch("/api/gate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "We don't know that code. Ask your friend, or join the waitlist.");
        setBusy(false);
        return;
      }

      // Full reload rather than router.push: the gate cookie has to be
      // present on the next request for the proxy to let it through.
      //
      // Back to the URL that was asked for, not "/". The proxy REWRITES to
      // /gate instead of redirecting exactly so the address bar still holds
      // the intended destination — sending everyone to the feed threw that
      // away, so following a link into the app (add-account, a shared post)
      // landed on home and read as that feature being broken.
      const intended = window.location.pathname + window.location.search;
      setWelcome(true);
      setTimeout(() => window.location.replace(intended.startsWith("/gate") ? "/" : intended), WELCOME_MS);
    } catch {
      setError("Check your connection and try again.");
      setBusy(false);
    }
  }

  const other = "flex h-12 flex-1 items-center justify-center rounded-[15px] bg-[#1e1e1e] text-sm font-bold text-foreground";
  return (
    <form onSubmit={submit}>
      <FlowScreen
        backHref="/onboarding"
        footer={
          <>
            {/*
              The waitlist lives on hypefy.chat, which is a different origin, so
              inside the native shell this leaves the app and opens the system
              browser. That is the right outcome: without a code there is nothing
              here to come back to until launch.
            */}
            {!welcome && (
              <div className="flex gap-3 pb-1.5">
                <a href="https://hypefy.chat" className={other}>Join the waitlist</a>
                <Link href="/signin" className={other}>Sign in</Link>
              </div>
            )}
            <button type="submit" disabled={(busy && !welcome) || !code.trim()} className={PRIMARY}>
              {busy && !welcome ? "Checking…" : "Continue"}
            </button>
          </>
        }
      >
        <Title>Got an invite?</Title>
        {notice && (
          <p role="status" className="rounded-2xl bg-[#1a1a1a] px-4 py-3 text-sm leading-normal text-[#d4d4d4]">{INVITE_NOTICE[notice]}</p>
        )}
        <div className="px-1.5 py-2.5">
          <div data-ticket={error ? "bad" : welcome ? "in" : ""} className={`relative -rotate-2 rounded-[28px] px-6 py-5 text-[#0a0a0a] transition-colors ${error ? "bg-[#f3a6a6]" : "bg-accent"}`}>
            <div aria-hidden className="flex justify-between text-sm font-bold">
              <span>Hypefy.</span>
              <span>Admit one</span>
            </div>
            <p className="mt-3 text-[30px] font-extrabold leading-[35px] tracking-[-0.03em]">
              Someone saved
              <br />
              you a spot.
            </p>
            <div aria-hidden className="relative -mx-6 mb-4 mt-[18px] border-t-[3px] border-dashed border-[#0a0a0a66]">
              <span className="absolute -left-3.5 -top-[15px] h-7 w-7 rounded-full bg-background" />
              <span className="absolute -right-3.5 -top-[15px] h-7 w-7 rounded-full bg-background" />
            </div>
            <label className="block text-sm font-bold">
              Your code
              <input
                autoFocus
                required
                autoComplete="off"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                aria-invalid={!!error}
                aria-describedby="ticket-says"
                readOnly={welcome}
                value={code}
                onChange={(e) => {
                  setCode(e.target.value);
                  setError(null);
                }}
                placeholder="Type it here"
                className={`block h-11 w-full bg-transparent font-extrabold uppercase text-[#0a0a0a] caret-[#0a0a0a] outline-none placeholder:normal-case placeholder:tracking-normal placeholder:text-[#0a0a0ab0] ${code.length > 10 ? "text-[24px]" : "text-[34px] tracking-[2px]"}`}
              />
            </label>
            <p id="ticket-says" role={error ? "alert" : "status"} className="mt-1 text-sm font-semibold leading-5">
              {error ?? (welcome ? "You're in. Welcome." : "Capitals or not, it works")}
            </p>
            {welcome && (
              <span aria-hidden className="absolute bottom-12 right-6 flex h-11 w-11 items-center justify-center rounded-[14px] bg-[#0a0a0a] text-accent">
                <Check size={24} strokeWidth={3.4} />
              </span>
            )}
          </div>
        </div>
      </FlowScreen>
    </form>
  );
}
