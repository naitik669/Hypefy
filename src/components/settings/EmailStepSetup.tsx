"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { createSideClient } from "@/lib/supabase/side";
import { useCountdown } from "@/lib/useCountdown";
import { resendLabel, type SendResult } from "@hypefy/core/step-up";
import {
  finishEmailStep,
  startEmailStep,
  type EmailStepAuth,
  type EmailStepDb,
  type SideClient,
} from "@hypefy/core/email-step";

const OFFLINE = "Couldn't reach Hypefy. Check your connection and try again.";

/** The steps under the Email switch: a code is on its way, type it, Done. */
export function EmailStepSetup({
  hasAuthenticator,
  onCancel,
  onDone,
}: {
  hasAuthenticator: boolean;
  onCancel: () => void;
  onDone: () => void;
}) {
  const [side] = useState(() => createSideClient() as unknown as SideClient);
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [wait, startWait] = useCountdown();

  const send = useCallback(
    async (address: string): Promise<SendResult> =>
      startEmailStep(createClient() as unknown as EmailStepDb, side, address).catch(() => ({ ok: false, error: OFFLINE })),
    [side],
  );

  useEffect(() => {
    let live = true;
    void (async () => {
      const client = createClient();
      const who = await client.auth.getUser();
      const address = who.data.user?.email ?? "";
      if (!live) return;
      setEmail(address);
      if (who.error) {
        setBusy(false);
        setError(OFFLINE);
        return;
      }
      const result = await send(address);
      if (!live) return;
      setBusy(false);
      setSent(result.ok);
      if (result.ok) startWait(result.wait);
      else setError(result.error);
    })();
    return () => {
      live = false;
    };
  }, [send, startWait]);

  async function resend() {
    setBusy(true);
    const result = await send(email);
    setBusy(false);
    setError(result.ok ? null : result.error);
    if (!result.ok) return;
    setSent(true);
    startWait(result.wait);
  }

  async function finish() {
    if (busy || code.length < 6) return;
    setBusy(true);
    setError(null);
    const client = createClient();
    const problem = await finishEmailStep({
      auth: client.auth as unknown as EmailStepAuth,
      db: client as unknown as EmailStepDb,
      side,
      email,
      code,
      hasAuthenticator,
    }).catch(() => OFFLINE);
    setBusy(false);
    if (problem) {
      setError(problem);
      setCode("");
      return;
    }
    onDone();
  }

  return (
    <>
      <p className="text-[13px] leading-normal text-muted">
        {sent ? `We sent a code to ${email}.` : busy ? "Sending you a code…" : "The code didn't go out."}
      </p>
      <label htmlFor="email-step-code" className="text-[13px] font-semibold text-muted">
        Type the code from the email
      </label>
      <input
        id="email-step-code"
        inputMode="numeric"
        autoComplete="one-time-code"
        // Supabase email codes are 6 digits by default and can be set to 8.
        maxLength={8}
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
        onKeyDown={(e) => {
          if (e.key === "Enter") void finish();
        }}
        placeholder="000000"
        className="-mt-1 w-full rounded-xl border border-border bg-surface px-4 py-3 text-center font-mono text-lg tracking-[0.3em] outline-none focus:border-white/25"
      />
      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
      <button
        type="button"
        onClick={() => void resend()}
        disabled={busy || wait > 0}
        className="-my-2 min-h-11 self-start text-[13px] font-bold underline-offset-4 hover:underline disabled:opacity-50"
      >
        {resendLabel(wait)}
      </button>
      <p className="text-xs leading-snug text-muted">Your other devices will be asked for a code too.</p>
      <div className="flex gap-2.5">
        <button
          type="button"
          onClick={onCancel}
          className="flex min-h-[46px] flex-1 items-center justify-center rounded-xl border border-border bg-surface text-sm font-bold transition-colors active:bg-white/5"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => void finish()}
          disabled={busy || code.length < 6}
          className="min-h-[46px] flex-1 rounded-xl bg-accent text-sm font-bold text-accent-ink transition-colors disabled:bg-[#333] disabled:text-[#b4b4b4]"
        >
          {busy && code ? "Checking…" : "Done"}
        </button>
      </div>
    </>
  );
}
