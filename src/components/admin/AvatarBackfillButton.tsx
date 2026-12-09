"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/** One button that runs /api/admin/avatar-backfill and says what it did. */
export function AvatarBackfillButton({ pending }: { pending: number }) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "busy" | { done: number; skipped: { id: string; reason: string }[] } | { error: string }>("idle");

  async function run() {
    setState("busy");
    try {
      const res = await fetch("/api/admin/avatar-backfill", { method: "POST" });
      const body = await res.json();
      if (!res.ok) return setState({ error: body?.error ?? `failed (${res.status})` });
      setState({ done: body.done.length, skipped: body.skipped });
      router.refresh();
    } catch (e) {
      setState({ error: e instanceof Error ? e.message : "failed" });
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        onClick={run}
        disabled={pending === 0 || state === "busy"}
        className="h-12 rounded-xl bg-accent text-sm font-bold text-accent-ink disabled:opacity-40"
        data-avatar-backfill
      >
        {state === "busy" ? "Making small copies…" : `Make small copies (${pending})`}
      </button>
      {typeof state === "object" && "error" in state && (
        <p role="alert" className="text-sm text-danger">{state.error}</p>
      )}
      {typeof state === "object" && "done" in state && (
        <div role="status" className="text-sm text-muted">
          <p>{state.done} done.</p>
          {state.skipped.map((s) => (
            <p key={s.id} className="text-xs text-faint">
              Skipped {s.id.slice(0, 8)}: {s.reason}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
