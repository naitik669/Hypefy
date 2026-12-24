"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { shieldProps } from "@/lib/overlay-shield";
import { createSideClient } from "@/lib/supabase/side";
import { emailStepOn } from "@hypefy/core/mfa-gate";
import {
  confirmEmailCode,
  confirmPassword,
  LOST_APP,
  spendBackupCode,
  type ProofDb,
  type ProofSide,
} from "@hypefy/core/session-proofs";
import { readSignInPerson, type PersonDb, type SignInPerson } from "@hypefy/core/sign-in-person";
import { helloName } from "@hypefy/core/signup-flow";
import { Avatar } from "@/components/ui/Avatar";
import { CodeBoxes } from "@/components/auth/flow/CodeBoxes";
import { Field } from "@/components/auth/flow/Field";
import { PRIMARY, TEXT_LINK } from "@/components/auth/flow/FlowScreen";
import { PersonBackdrop } from "@/components/auth/flow/Person";
import { useCountdown } from "@/lib/useCountdown";
import {
  resendLabel,
  sendStepUpCode,
  stepUpMethod,
  type StepUpMethod,
} from "@hypefy/core/step-up";

/** How long a completed step-up counts for. */
const FRESH_MS = 5 * 60_000;
const STAMP_KEY = "hypefy.stepup.at";

/**
 * "Prove it's you" before something you can't take back.
 *
 * Deleting the account, changing the email, changing the password and turning
 * two-factor off all needed nothing but an open tab. That is the gap an
 * unattended unlocked phone walks through, and none of those four are
 * reversible by the person they happen to.
 *
 * Uses the second factor when there is one, the password when there isn't,
 * and an emailed code for an account that has no password at all (signed up
 * with Google), so it works for every account rather than only the careful
 * ones. Which one is decided in @hypefy/core/step-up.
 */
export function useStepUp() {
  const supabase = createClient();
  const [open, setOpen] = useState(false);
  const [backup, setBackup] = useState(false);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  const request = useCallback((opts?: { maxAge?: number; /** A backup code will do: the change does not need the auth server's own second step. */ backup?: boolean }) => {
    const age = opts?.maxAge ?? FRESH_MS;
    // A recent step-up counts again, so changing two settings in a row
    // doesn't mean two challenges. Passing maxAge: 0 opts out — turning 2FA
    // off wants a fresh one, not one from four minutes ago.
    if (age > 0) {
      const at = Number(sessionStorage.getItem(STAMP_KEY) ?? 0);
      if (at && Date.now() - at < age) return Promise.resolve(true);
    }
    setBackup(!!opts?.backup);
    setOpen(true);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const finish = useCallback((ok: boolean, once = false) => {
    if (ok && !once) {
      try {
        sessionStorage.setItem(STAMP_KEY, String(Date.now()));
      } catch {
        /* private mode — the worst case is being asked again */
      }
    }
    setOpen(false);
    resolver.current?.(ok);
    resolver.current = null;
  }, []);

  const dialog = open ? (
    <StepUpPrompt supabase={supabase} backup={backup} onDone={finish} />
  ) : null;

  return { requireStepUp: request, stepUpDialog: dialog };
}

function StepUpPrompt({
  supabase,
  backup,
  onDone,
}: {
  supabase: ReturnType<typeof createClient>;
  backup: boolean;
  /** `once`: true for this change only, not for the next five minutes. */
  onDone: (ok: boolean, once?: boolean) => void;
}) {
  const [mode, setMode] = useState<"loading" | "backup" | StepUpMethod>("loading");
  // A password or an emailed code starts a session. Typed here, it is not
  // this browser's: it only vouches for it (@hypefy/core/session-proofs).
  const [side] = useState(() => createSideClient() as unknown as ProofSide);
  const [email, setEmail] = useState("");
  const [person, setPerson] = useState<SignInPerson | null>(null);
  /** The words before the address, once a code has gone out. */
  const [sentWords, setSentWords] = useState<string | null>(null);
  const [factorId, setFactorId] = useState<string | null>(null);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wait, startWait] = useCountdown();

  // Which challenge to show depends on whether this account has a factor,
  // and failing that, whether it has a password.
  useEffect(() => {
    let live = true;
    Promise.all([supabase.auth.mfa.listFactors(), supabase.auth.getUser()]).then(
      async ([{ data: factors }, { data: { user } }]) => {
        if (!live) return;
        // Only decoration: without it the card has no picture.
        if (user) void readSignInPerson(supabase as unknown as PersonDb, "id", user.id).then((p) => live && setPerson(p), () => {});
        const all = factors?.all ?? [];
        const method = stepUpMethod({
          factors: all,
          identities: user?.identities,
          emailStep: emailStepOn(user),
        });
        if (method === "totp") {
          const verified = all.find((f) => f.factor_type === "totp" && f.status === "verified");
          setFactorId(verified?.id ?? null);
        }
        if (method === "email_code") {
          const address = user?.email ?? "";
          setEmail(address);
          const sent = await sendStepUpCode(side.auth, address);
          if (!live) return;
          if (sent.ok) {
            setSentWords("We sent a code to");
            startWait(sent.wait);
          } else setError(sent.error);
        }
        setMode(method);
      },
    );
    return () => {
      live = false;
    };
  }, [supabase, side, startWait]);

  async function resend() {
    setError(null);
    const sent = await sendStepUpCode(side.auth, email);
    if (sent.ok) {
      setSentWords("New code sent to");
      startWait(sent.wait);
    } else setError(sent.error);
  }

  async function submit() {
    if (busy || !value.trim()) return;
    setBusy(true);
    setError(null);

    if (mode === "totp" && factorId) {
      const { error: err } = await supabase.auth.mfa.challengeAndVerify({
        factorId,
        code: value.trim(),
      });
      setBusy(false);
      if (err) {
        setError("That code didn't match.");
        setValue("");
        return;
      }
      onDone(true);
      return;
    }

    let problem: string | null;
    if (mode === "backup") {
      problem = await spendBackupCode(supabase as unknown as ProofDb, value);
    } else if (mode === "email_code") {
      problem = await confirmEmailCode(supabase.auth, side, email, value);
    } else {
      const { data: { user } } = await supabase.auth.getUser();
      problem = await confirmPassword(supabase.auth, side, user?.email ?? "", value);
    }
    setBusy(false);
    if (problem) {
      setError(problem);
      setValue("");
      return;
    }
    onDone(true, mode === "backup");
  }

  const edit = (next: string) => {
    setValue(next);
    setError(null);
  };

  const body = (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4"
      {...shieldProps}
    >
      {/* Their own profile, small: the banner behind, the photo and name on
          it (design A2 with glass boxes, picked 23 Dec 2026). */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Confirm it's you"
        className="relative max-h-full w-full max-w-[440px] overflow-y-auto rounded-t-[32px] bg-[#161616] shadow-2xl sm:rounded-[32px]"
      >
        <PersonBackdrop url={person?.bannerUrl ?? null} />
        <button
          type="button"
          onClick={() => onDone(false)}
          aria-label="Cancel"
          className="absolute right-3 top-3 z-10 flex h-11 w-11 items-center justify-center rounded-[15px] bg-[#141414]/70 text-white"
        >
          <X size={20} />
        </button>
        <div className={`relative flex flex-col gap-4 px-5 pb-[max(20px,env(safe-area-inset-bottom))] ${person?.bannerUrl ? "pt-[104px]" : "pt-6"}`}>
          {person && <Avatar name={person.name} hue={person.avatarHue} src={person.avatarUrl ?? undefined} size={88} />}
          <div className={person ? undefined : "pr-12"}>
            <h2 className="break-words text-[32px] font-extrabold leading-[1.1] tracking-[-0.03em]">
              {person ? `Is that you, ${helloName(person.name)}?` : "Confirm it's you"}
            </h2>
            <p className="mt-1 text-[15px] leading-normal text-[#e4e4e4]">
              {mode === "totp" ? (
                "Enter the current code from your authenticator app."
              ) : mode === "backup" ? (
                "Enter one of your backup codes. Each one works once."
              ) : mode === "password" ? (
                "Enter your password to continue."
              ) : mode === "email_code" && sentWords ? (
                <>
                  {sentWords} <span className="block break-words font-bold text-white">{email}</span>
                </>
              ) : mode === "loading" ? (
                "Checking…"
              ) : null}
            </p>
          </div>

          {(mode === "totp" || mode === "email_code") && (
            <CodeBoxes
              label={mode === "totp" ? "Code from your app" : "Code from your email"}
              app={mode === "totp"}
              value={value}
              onChange={edit}
              onEnter={submit}
              error={error}
            />
          )}
          {(mode === "backup" || mode === "password") && (
            <Field
              key={mode}
              label={mode === "backup" ? "Backup code" : "Your password"}
              type={mode === "backup" ? "text" : "password"}
              autoComplete={mode === "backup" ? "off" : "current-password"}
              autoCapitalize="none"
              spellCheck={false}
              autoFocus
              placeholder={mode === "backup" ? "xxxxx-xxxxx" : undefined}
              value={value}
              onChange={edit}
              onKeyDown={(e) => {
                if (e.key === "Enter") submit();
              }}
              error={error}
            />
          )}

          {(mode === "email_code" || (mode === "totp" && backup)) && (
            <div className="-my-1.5 flex flex-wrap justify-between gap-x-4">
              {backup && (
                <button
                  type="button"
                  onClick={() => {
                    setMode("backup");
                    edit("");
                  }}
                  className={TEXT_LINK}
                >
                  Use a backup code
                </button>
              )}
              {mode === "email_code" && (
                <button type="button" onClick={resend} disabled={wait > 0} className={`${TEXT_LINK} disabled:text-[#d4d4d4]`}>
                  {resendLabel(wait)}
                </button>
              )}
            </div>
          )}
          {mode === "totp" && !backup && <p className="text-sm leading-normal text-[#d4d4d4]">{LOST_APP}</p>}

          {mode !== "loading" && (
            <button type="button" onClick={submit} disabled={busy || !value.trim()} className={PRIMARY}>
              {busy && <Loader2 size={18} className="animate-spin" />}
              Confirm
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined"
    ? createPortal(body, document.body)
    : null;
}
