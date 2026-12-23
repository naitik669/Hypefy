"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Check, Copy, Download, KeyRound, Loader2, Mail, ShieldCheck, Smartphone, type LucideIcon } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useToast } from "@/components/ui/ToastProvider";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { SwitchTrack } from "@/components/ui/SwitchTrack";
import { removeSavedAccount } from "@/lib/saved-accounts";
import { useStepUp } from "@/components/auth/StepUpDialog";
import { EmailStepSetup } from "@/components/settings/EmailStepSetup";
import { stillIn, stopEmailStep, turnOffWords } from "@hypefy/core/email-step";
import { authenticatorQrSrc } from "@hypefy/core/authenticator-qr";
import {
  codesLine,
  codesText,
  confirmEnrol,
  generateCodes,
  loadTwoFactor,
  startEnrol,
  turnOff,
  turnOffCodes,
  type SecurityAuth,
  type SecurityDb,
  type TwoFactor,
} from "@hypefy/core/two-factor";

type Setup = { factorId: string; qr: string; secret: string };

/**
 * Two-step verification as a list of switches, each opening its own steps
 * underneath when it is turned on. What each step does is
 * @hypefy/core/two-factor, shared with the phone.
 *
 * The switch is lit while its steps are open, because that is what turning
 * it on looks like; turning it back off then cancels, and nothing has been
 * switched on until the first code is accepted.
 */
export function TwoStepSwitches({
  userId,
  recoveryConfigured,
}: {
  userId: string;
  /**
   * Whether the deployment can perform a recovery (it needs the service-role
   * key to delete a factor). False means the authenticator cannot be turned
   * on at all, since a lost phone would be a lost account.
   */
  recoveryConfigured: boolean;
}) {
  const supabase = createClient();
  const auth = supabase.auth as unknown as SecurityAuth;
  const db = supabase as unknown as SecurityDb;
  const router = useRouter();
  const toast = useToast();
  const { requireStepUp, stepUpDialog } = useStepUp();

  const [state, setState] = useState<TwoFactor | { stage: "loading" }>({ stage: "loading" });
  const [setup, setSetup] = useState<Setup | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [code, setCode] = useState("");
  const [misses, setMisses] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<"email" | "authenticator" | "codes" | null>(null);
  const [emailSetup, setEmailSetup] = useState(false);
  const codesRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const client = createClient();
    return loadTwoFactor(client.auth as unknown as SecurityAuth, client as unknown as SecurityDb).catch(
      () => ({ stage: "failed" }) as const,
    );
  }, []);

  useEffect(() => {
    let live = true;
    void load().then((next) => {
      if (live) setState(next);
    });
    return () => {
      live = false;
    };
  }, [load]);

  useEffect(() => {
    if (codes) codesRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [codes]);

  const on = state.stage === "on";
  const remaining = on ? state.remaining : null;
  const factorId = on ? state.factorId : null;
  const email = on && state.email;

  function closeSetup() {
    setSetup(null);
    setCode("");
    setError(null);
  }

  async function begin() {
    setBusy(true);
    setError(null);
    setMisses(0);
    const got = await startEnrol(auth).catch(() => ({ ok: false as const, error: "Couldn't start setup. Try again." }));
    setBusy(false);
    if (!got.ok) {
      toast(got.error, "error");
      return;
    }
    setCode("");
    setSetup(got);
  }

  async function finish() {
    if (!setup || code.length < 6 || busy) return;
    setBusy(true);
    setError(null);
    const problem = await confirmEnrol(auth, db, setup.factorId, code, misses, email).catch(
      () => "Couldn't reach Hypefy. Check your connection and try again.",
    );
    if (problem) {
      setBusy(false);
      setMisses((n) => n + 1);
      setError(problem);
      return;
    }
    // Verifying a first factor signs the user's OTHER sessions out. The saved
    // account entry for this user now holds a dead refresh token, and the
    // switcher would drop it later on a mystery failure — better to drop it
    // here, deliberately.
    removeSavedAccount(userId);
    setState({ stage: "on", factorId: setup.factorId, email, remaining: remaining ?? 0 });
    closeSetup();
    toast("Two-step verification is on", "success");
    // Straight on to the backup codes: without them a lost phone is a lost
    // account, and this is the one moment everybody is looking. Codes saved
    // for the other step still work, and are left alone.
    if (!remaining) await makeCodes({ factorId: setup.factorId, email });
    router.refresh();
  }

  async function emailDone() {
    setEmailSetup(false);
    // Its session may have been swapped for the one the code started.
    removeSavedAccount(userId);
    setState({ stage: "on", factorId, email: true, remaining: remaining ?? 0 });
    toast("Two-step verification is on", "success");
    if (!remaining) await makeCodes({ factorId, email: true });
    router.refresh();
  }

  async function makeCodes(steps: { factorId: string | null; email: boolean }) {
    setBusy(true);
    const list = await generateCodes(db).catch(() => null);
    setBusy(false);
    if (!list) {
      toast("Couldn't make backup codes, try again", "error");
      return;
    }
    setCodes(list);
    setState({ stage: "on", ...steps, remaining: list.length });
  }

  /** Codes get someone past the second step, so showing a set asks who is looking. */
  async function askForCodes() {
    if (!on || busy) return;
    if (await requireStepUp({ backup: true })) await makeCodes({ factorId, email });
  }

  async function disableEmail() {
    if (!email) return;
    setConfirming(null);
    if (!(await requireStepUp({ maxAge: 0, backup: true }))) return;
    setBusy(true);
    const ok = await stopEmailStep(db).catch(() => false);
    setBusy(false);
    if (!ok) {
      toast("Couldn't turn it off, try again", "error");
      return;
    }
    if (factorId) {
      setState({ stage: "on", factorId, email: false, remaining: remaining ?? 0 });
      toast("Email codes are off", "plain");
    } else {
      setCodes(null);
      setState({ stage: "off" });
      toast("Two-step verification is off", "plain");
    }
    router.refresh();
  }

  async function disable() {
    if (!factorId) return;
    // Before "Confirm it's you", so the two are never stacked.
    setConfirming(null);
    // A FRESH challenge, cache bypassed. An already-unlocked browser left on a
    // desk must not be able to switch the second step off — that is the
    // exact scenario it exists for.
    if (!(await requireStepUp({ maxAge: 0, backup: true }))) return;
    setBusy(true);
    const ok = await turnOff(auth, db, factorId, email).catch(() => false);
    setBusy(false);
    if (!ok) {
      toast("Couldn't turn it off, try again", "error");
      return;
    }
    if (email) {
      const inside = await stillIn(supabase.auth as unknown as Parameters<typeof stillIn>[0], db).catch(() => false);
      if (!inside) {
        window.location.href = "/verify-2fa";
        return;
      }
      setState({ stage: "on", factorId: null, email, remaining: remaining ?? 0 });
      toast("The authenticator app is off", "plain");
      router.refresh();
      return;
    }
    setCodes(null);
    setState({ stage: "off" });
    toast("Two-step verification is off", "plain");
    router.refresh();
  }

  async function disableCodes() {
    if (!on) return;
    setConfirming(null);
    if (!(await requireStepUp({ maxAge: 0, backup: true }))) return;
    setBusy(true);
    const ok = await turnOffCodes(db).catch(() => false);
    setBusy(false);
    if (!ok) {
      toast("Couldn't turn them off, try again", "error");
      return;
    }
    setCodes(null);
    setState({ ...state, remaining: 0 });
    toast("Backup codes are off", "plain");
  }

  return (
    <section>
      {stepUpDialog}
      <h2 className="px-1 text-sm font-bold">Two-step verification</h2>
      <p className="mb-3 mt-1 px-1 text-[13px] leading-normal text-muted">
        Signing in asks for a code as well as your password.
      </p>

      {state.stage === "loading" ? (
        <div className="flex items-center gap-2 rounded-2xl border border-border bg-elevated p-4 text-sm text-muted">
          <Loader2 size={16} className="animate-spin" />
          Checking…
        </div>
      ) : state.stage === "failed" ? (
        <div className="flex items-center gap-3 rounded-2xl border border-border bg-elevated p-4">
          <p className="min-w-0 flex-1 text-sm text-muted">Couldn&apos;t check your security settings.</p>
          <button
            type="button"
            onClick={() => {
              setState({ stage: "loading" });
              void load().then(setState);
            }}
            className="min-h-11 rounded-xl border border-border px-4 text-sm font-bold transition-colors active:bg-white/5"
          >
            Try again
          </button>
        </div>
      ) : (
        <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-elevated">
          <Row icon={Smartphone} title="Phone number" sub="A code on WhatsApp" soon />
          <Row
            icon={Mail}
            title="Email"
            sub={!recoveryConfigured && !email ? "Not available right now" : "A code to your inbox"}
            checked={email || emailSetup}
            disabled={busy || (!email && !emailSetup && !recoveryConfigured)}
            onFlip={() => (emailSetup ? setEmailSetup(false) : email ? setConfirming("email") : setEmailSetup(true))}
          >
            {emailSetup && (
              <EmailStepSetup
                hasAuthenticator={!!factorId}
                onCancel={() => setEmailSetup(false)}
                onDone={() => void emailDone()}
              />
            )}
          </Row>

          <Row
            icon={ShieldCheck}
            title="Authenticator app"
            sub={
              !recoveryConfigured && !factorId
                ? "Not available right now"
                : "A code from an app on your phone"
            }
            checked={!!factorId || !!setup}
            disabled={busy || (!factorId && !setup && !recoveryConfigured)}
            onFlip={() => (setup ? closeSetup() : factorId ? setConfirming("authenticator") : void begin())}
          >
            {setup && (
              <>
                <p className="text-[13px] leading-normal text-muted">
                  Scan this with Google Authenticator, 1Password or any authenticator app.
                </p>
                {/* White plate on purpose: a QR inverted onto a dark ground fails to
                    scan on a good number of phone cameras. */}
                <div className="mx-auto rounded-xl bg-white p-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={authenticatorQrSrc(setup.qr)}
                    alt="Two-step setup QR code"
                    width={168}
                    height={168}
                    className="h-[168px] w-[168px]"
                  />
                </div>
                <CopyKey secret={setup.secret} />
                <label htmlFor="mfa-code" className="text-[13px] font-semibold text-muted">
                  Then type the 6 digits it shows
                </label>
                <input
                  id="mfa-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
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
                <p className="text-xs leading-snug text-muted">Turning this on signs you out on your other devices.</p>
                <div className="flex gap-2.5">
                  <Plain onClick={closeSetup}>Cancel</Plain>
                  <Lime onClick={() => void finish()} disabled={busy || code.length < 6}>
                    {busy ? "Checking…" : "Done"}
                  </Lime>
                </div>
              </>
            )}
          </Row>

          <Row
            icon={KeyRound}
            title="Backup codes"
            sub={codes ? "Get in if you lose your phone" : codesLine(remaining, !!factorId)}
            warn={remaining === 0 && !codes && !busy}
            checked={!!remaining}
            disabled={busy || !on}
            onFlip={() => (remaining ? setConfirming("codes") : void askForCodes())}
          >
            {codes ? (
              <div ref={codesRef} className="flex flex-col gap-3">
                <p className="text-[13px] leading-normal text-muted">
                  Each code works once if you lose your phone. We only show them now, so keep them somewhere else.
                </p>
                <div className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl bg-background/60 px-4 py-3.5 font-mono text-sm font-semibold">
                  {codes.map((c) => (
                    <span key={c} className="select-all">
                      {c}
                    </span>
                  ))}
                </div>
                <CodeButtons codes={codes} />
                <Lime onClick={() => setCodes(null)}>I&apos;ve saved them</Lime>
              </div>
            ) : remaining ? (
              <button
                type="button"
                onClick={() => void askForCodes()}
                disabled={busy}
                className="-mt-2 ml-12 min-h-11 self-start text-[13px] font-bold underline-offset-4 hover:underline disabled:opacity-50"
              >
                Get new codes
              </button>
            ) : null}
          </Row>
        </div>
      )}

      <ConfirmDialog
        open={confirming === "email"}
        onClose={() => setConfirming(null)}
        onConfirm={disableEmail}
        title="Turn off email codes?"
        body={turnOffWords(factorId ? "authenticator" : null)}
        confirmLabel="Turn off"
        danger
      />
      <ConfirmDialog
        open={confirming === "authenticator"}
        onClose={() => setConfirming(null)}
        onConfirm={disable}
        title="Turn off the authenticator app?"
        body={turnOffWords(email ? "email" : null)}
        confirmLabel="Turn off"
        danger
      />
      <ConfirmDialog
        open={confirming === "codes"}
        onClose={() => setConfirming(null)}
        onConfirm={disableCodes}
        title="Turn off backup codes?"
        body="The codes you saved stop working. If you lose your phone, you won't be able to get back in."
        confirmLabel="Turn off"
        danger
      />
    </section>
  );
}

/** One way to sign in: what it is, its switch, and its steps underneath. */
function Row({
  icon: Icon,
  title,
  sub,
  soon = false,
  warn = false,
  checked = false,
  disabled = false,
  onFlip,
  children,
}: {
  icon: LucideIcon;
  title: string;
  sub: string;
  /** Not built yet: says so in place of a switch, so there is nothing to press. */
  soon?: boolean;
  warn?: boolean;
  checked?: boolean;
  disabled?: boolean;
  onFlip?: () => void;
  children?: ReactNode;
}) {
  return (
    <div>
      <div className="flex items-center gap-3 px-3.5 py-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-surface">
          <Icon size={18} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">{title}</p>
          <p className={`mt-0.5 text-xs leading-snug ${warn ? "text-danger" : "text-muted"}`}>
            {warn && <AlertTriangle size={12} aria-hidden className="mr-1 inline-block align-[-1px]" />}
            {sub}
          </p>
        </div>
        {soon ? (
          <span className="shrink-0 rounded-full border border-border px-2.5 py-1 text-[11px] font-bold text-muted">
            Soon
          </span>
        ) : (
          <button
            type="button"
            role="switch"
            aria-checked={checked}
            aria-label={title}
            disabled={disabled}
            onClick={onFlip}
            className="-mr-1 flex h-11 w-12 shrink-0 items-center justify-center rounded-xl disabled:opacity-50"
          >
            <SwitchTrack on={checked} />
          </button>
        )}
      </div>
      {children && <div className="flex flex-col gap-3 px-4 pb-4">{children}</div>}
    </div>
  );
}

function Lime({ children, onClick, disabled }: { children: ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="min-h-[46px] flex-1 rounded-xl bg-accent text-sm font-bold text-accent-ink transition-colors disabled:bg-[#333] disabled:text-[#b4b4b4]"
    >
      {children}
    </button>
  );
}

function Plain({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl border border-border bg-surface text-sm font-bold transition-colors active:bg-white/5"
    >
      {children}
    </button>
  );
}

function useCopied(): [boolean, (text: string) => void] {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  return [
    copied,
    (text) =>
      navigator.clipboard.writeText(text).then(
        () => {
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        },
        () => toast("Couldn't copy, write it down instead", "error"),
      ),
  ];
}

function CopyKey({ secret }: { secret: string }) {
  const [copied, copy] = useCopied();
  return (
    <button
      type="button"
      onClick={() => copy(secret)}
      className="flex min-h-11 items-center gap-2 self-center text-[13px] font-semibold"
    >
      {copied ? <Check size={15} /> : <Copy size={15} />}
      {copied ? "Key copied" : "Can't scan? Copy the key"}
    </button>
  );
}

function CodeButtons({ codes }: { codes: string[] }) {
  const [copied, copy] = useCopied();
  function download() {
    const url = URL.createObjectURL(new Blob([codesText(codes)], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "hypefy-backup-codes.txt";
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <div className="flex gap-2.5">
      <Plain onClick={() => copy(codes.join("\n"))}>
        {copied ? <Check size={15} /> : <Copy size={15} />}
        {copied ? "Copied" : "Copy"}
      </Plain>
      <Plain onClick={download}>
        <Download size={15} />
        Download
      </Plain>
    </div>
  );
}
