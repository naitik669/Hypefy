"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { useStepUp } from "@/components/auth/StepUpDialog";
import { CodeBoxes } from "@/components/auth/flow/CodeBoxes";
import { Field } from "@/components/auth/flow/Field";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useCountdown } from "@/lib/useCountdown";
import {
  checkPhoneCode,
  loadPhone,
  PHONE_PREFIX,
  removePhone,
  sendPhoneCode,
  showPhone,
  type PhoneCaller,
  type PhoneState,
} from "@hypefy/core/phone-number";
import { CODE_LENGTH, RESEND_SECONDS } from "@hypefy/core/signup-flow";
import { resendLabel } from "@hypefy/core/step-up";

const HERE: PhoneCaller = { site: "", transport: (url, init) => fetch(url, init) };

/**
 * The phone number on the account: add one, prove it with a code from
 * WhatsApp, change it, take it off. Draws nothing until the site says this
 * account may have one (src/lib/phone-number-server.ts).
 */
export function PhoneCard() {
  const { requireStepUp, stepUpDialog } = useStepUp();
  const [state, setState] = useState<PhoneState>({ stage: "off" });
  const [editing, setEditing] = useState(false);
  const [typed, setTyped] = useState("");
  /** The number a code has gone to. */
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [wait, startWait] = useCountdown();

  useEffect(() => {
    let live = true;
    void loadPhone(HERE).then((next) => {
      if (live) setState(next);
    });
    return () => {
      live = false;
    };
  }, []);

  if (state.stage === "off") return null;

  function close() {
    setEditing(false);
    setTyped("");
    setSentTo(null);
    setCode("");
    setError(null);
  }

  async function send(number: string) {
    if (busy) return;
    if (!(await requireStepUp({ backup: true }))) return;
    setBusy(true);
    setError(null);
    const sent = await sendPhoneCode(HERE, number);
    setBusy(false);
    if (!sent.ok) {
      setError(sent.error);
      return;
    }
    setCode("");
    setSentTo(sent.phone);
    startWait(RESEND_SECONDS);
  }

  async function check() {
    if (busy || !sentTo || code.length < CODE_LENGTH) return;
    setBusy(true);
    setError(null);
    const checked = await checkPhoneCode(HERE, sentTo, code);
    setBusy(false);
    if (!checked.ok) {
      setError(checked.error);
      setCode("");
      return;
    }
    close();
    setState({ stage: "on", masked: checked.masked });
  }

  async function remove() {
    // Before "Confirm it's you", so the two are never stacked.
    setRemoving(false);
    if (!(await requireStepUp({ backup: true }))) return;
    setBusy(true);
    const problem = await removePhone(HERE);
    setBusy(false);
    setError(problem);
    if (!problem) setState({ stage: "none" });
  }

  return (
    <section className="rounded-2xl border border-border bg-surface p-4">
      {stepUpDialog}
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">Phone number</p>

      {state.stage === "on" && !editing ? (
        <>
          <p className="mt-1 text-sm">{state.masked}</p>
          <p className="mt-0.5 text-xs text-muted">Verified on WhatsApp</p>
          <div className="mt-3 flex gap-2.5">
            <Plain onClick={() => { setError(null); setEditing(true); }} disabled={busy}>Change number</Plain>
            <Plain onClick={() => setRemoving(true)} disabled={busy}>Remove</Plain>
          </div>
          {error && <p role="alert" className="mt-2 text-xs text-danger">{error}</p>}
        </>
      ) : sentTo ? (
        <div className="mt-2 flex flex-col gap-3">
          <p className="text-[13px] leading-normal text-muted">
            We sent a code on WhatsApp to <span className="whitespace-nowrap font-semibold text-foreground">{showPhone(sentTo)}</span>
          </p>
          <div className="pt-3">
            <CodeBoxes
              label="Type the code"
              value={code}
              onChange={(next) => {
                setCode(next);
                setError(null);
              }}
              onEnter={() => void check()}
              error={error}
            />
          </div>
          <div className="-my-2 flex flex-wrap justify-between gap-x-4">
            <button type="button" onClick={() => void send(sentTo)} disabled={busy || wait > 0} className={QUIET}>
              {resendLabel(wait)}
            </button>
            <button
              type="button"
              onClick={() => {
                setSentTo(null);
                setError(null);
              }}
              disabled={busy}
              className={QUIET}
            >
              Wrong number?
            </button>
          </div>
          <div className="flex gap-2.5">
            <Plain onClick={close} disabled={busy}>Cancel</Plain>
            <button type="button" onClick={() => void check()} disabled={busy || code.length < CODE_LENGTH} className={LIME}>
              {busy ? <Loader2 size={15} className="animate-spin" /> : "Done"}
            </button>
          </div>
        </div>
      ) : (
        <form
          className="mt-3 flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void send(typed);
          }}
        >
          <Field
            label={state.stage === "on" ? "New phone number" : "Phone number"}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            prefix={PHONE_PREFIX}
            value={typed}
            onChange={(next) => {
              setTyped(next);
              setError(null);
            }}
            error={error}
            note="We'll send a code on WhatsApp to check it's yours. It never shows on your profile."
          />
          <div className="flex gap-2.5">
            {editing && <Plain onClick={close} disabled={busy}>Cancel</Plain>}
            <button type="submit" disabled={busy || !typed.trim()} className={LIME}>
              {busy ? <Loader2 size={15} className="animate-spin" /> : "Send code"}
            </button>
          </div>
        </form>
      )}

      <ConfirmDialog
        open={removing}
        onClose={() => setRemoving(false)}
        onConfirm={remove}
        title="Remove your phone number?"
        body="You can add it again whenever you like."
        confirmLabel="Remove"
        danger
      />
    </section>
  );
}

const LIME =
  "flex min-h-11 flex-1 items-center justify-center rounded-xl bg-accent text-sm font-bold text-accent-ink disabled:opacity-50";
const QUIET = "min-h-11 text-[13px] font-bold underline-offset-4 hover:underline disabled:opacity-50";

function Plain({ children, onClick, disabled }: { children: string; onClick: () => void; disabled: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex min-h-11 flex-1 items-center justify-center rounded-xl border border-border bg-background text-sm font-bold transition-colors active:bg-white/5 disabled:opacity-50"
    >
      {children}
    </button>
  );
}
