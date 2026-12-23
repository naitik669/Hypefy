"use client";

import { useState } from "react";
import { forgetAllIdentities } from "@/lib/e2ee/store";
import { useRouter } from "next/navigation";
import { Trash2, Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Field } from "@/components/auth/flow/Field";
import { useStepUp } from "@/components/auth/StepUpDialog";
import { confirmWord as wordFor, isArmed, requestAccountDeletion } from "@hypefy/core/account-delete";

/**
 * Danger zone: permanent account deletion. Requires typing the username
 * (or "delete" when no username) to arm the button.
 */
export function DeleteAccount({ username }: { username: string | null }) {
  const supabase = createClient();
  const router = useRouter();
  const { requireStepUp, stepUpDialog } = useStepUp();
  // One rule for both clients: @hypefy/core/account-delete.
  const confirmWord = wordFor(username);

  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const armed = isArmed(typed, username);

  async function destroy() {
    if (!armed || busy) return;
    // Typing the username guards against a mis-tap. This guards against
    // someone else holding an unlocked phone — a different problem, and the
    // one where "irreversible" actually bites.
    if (!(await requireStepUp({ maxAge: 0, backup: true }))) return;
    setBusy(true);
    setError(null);
    // Same origin, so the session cookie is the credential and no token is sent.
    const result = await requestAccountDeletion({ site: "", transport: (url, init) => fetch(url, init) });
    if (!result.ok) {
      setError(result.error);
      setBusy(false);
      return;
    }
    await forgetAllIdentities();
    await supabase.auth.signOut();
    // Clear saved multi-account entries for this user too
    try {
      localStorage.removeItem("hypefy_accounts");
    } catch {}
    router.push("/");
  }

  return (
    <section className="rounded-2xl border border-danger/30 bg-danger/[0.04] p-4">
      {stepUpDialog}
      <p className="text-xs font-semibold uppercase tracking-wide text-danger">
        Danger zone
      </p>

      {!open ? (
        <>
          <p className="mt-2 text-xs text-muted">
            Permanently delete your account, posts, Shots, messages, and
            followers. This cannot be undone.
          </p>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="mt-3 flex h-10 items-center gap-2 rounded-xl border border-danger/40 px-4 text-sm font-bold text-danger transition-colors hover:bg-danger/10"
          >
            <Trash2 size={15} /> Delete account
          </button>
        </>
      ) : (
        <div className="mt-3 flex flex-col gap-2">
          <p className="text-xs text-muted">
            Type{" "}
            <span className="font-bold text-foreground">{confirmWord}</span> to
            confirm. Everything is wiped, no recovery.
          </p>
          <Field
            label={`Type ${confirmWord}`}
            value={typed}
            onChange={setTyped}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
          />
          {error && <p className="text-xs text-danger">{error}</p>}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setTyped("");
                setError(null);
              }}
              className="flex-1 rounded-xl border border-border py-2.5 text-sm font-semibold hover:bg-white/5"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={destroy}
              disabled={!armed || busy}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-danger py-2.5 text-sm font-bold text-white disabled:opacity-40"
            >
              {busy ? (
                <Loader2 size={15} className="animate-spin" />
              ) : (
                "Delete forever"
              )}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
