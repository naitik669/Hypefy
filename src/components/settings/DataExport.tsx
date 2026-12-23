"use client";

import { useState } from "react";
import { Download, Loader2, Check } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useToast } from "@/components/ui/ToastProvider";
import { exportFileName, gatherExport, type ExportDb } from "@hypefy/core/account-export";

/**
 * "Download your data" — the viewer's own rows as a JSON file. What goes in
 * it is @hypefy/core/account-export, shared with the phone.
 */
export function DataExport() {
  const supabase = createClient();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function exportData() {
    if (busy) return;
    setBusy(true);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("no session");
      const now = new Date();
      const bundle = await gatherExport(supabase as unknown as ExportDb, user, now);

      const blob = new Blob([JSON.stringify(bundle, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = exportFileName(now);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);

      setDone(true);
      setTimeout(() => setDone(false), 2500);
    } catch {
      toast("Couldn't export your data", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <p className="mb-2 px-1 text-xs font-bold uppercase tracking-widest text-faint">
        Your data
      </p>
      <button
        type="button"
        onClick={exportData}
        disabled={busy}
        className="flex w-full items-center gap-3 rounded-2xl border border-border bg-surface px-4 py-3.5 text-left transition-colors hover:bg-elevated disabled:opacity-60"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-elevated text-foreground">
          {busy ? (
            <Loader2 size={17} className="animate-spin" />
          ) : done ? (
            <Check size={17} className="text-accent" />
          ) : (
            <Download size={17} />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">
            Download your data
          </span>
          <span className="block truncate text-xs text-muted">
            Profile, posts, comments, follows and more, as JSON
          </span>
        </span>
      </button>
    </section>
  );
}
