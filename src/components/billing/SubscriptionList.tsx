"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { VerifiedStar } from "@/components/ui/VerifiedStar";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useToast } from "@/components/ui/ToastProvider";
import { PLANS, isPlanId, type PlanId } from "@/lib/billing/plans";
import { planStatusLine, type SubRow } from "@hypefy/core/billing/plan-status";
import { playManageUrl } from "@hypefy/core/billing/google-play";

/** Lives in core, so the phone's Subscription screen reads a plan the same way. */
export { planStatusLine, type SubRow };

export function SubscriptionList({ subs }: { subs: SubRow[] }) {
  const router = useRouter();
  const toast = useToast();
  const [confirm, setConfirm] = useState<SubRow | null>(null);

  async function cancel(s: SubRow) {
    const res = await fetch("/api/billing/cancel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: s.id }),
    });
    const json = await res.json().catch(() => ({}));
    setConfirm(null);
    if (res.ok) {
      toast("Cancelled — you keep it until the end of the period", "success");
      router.refresh();
    } else {
      toast(json.error ?? "Couldn't cancel", "error");
    }
  }

  return (
    <>
      <ul className="overflow-hidden rounded-2xl border border-border bg-elevated divide-y divide-border/70">
        {subs.map((s) => {
          const plan = PLANS[s.plan as PlanId];
          const cancellable = s.provider === "razorpay" && !s.cancel_at_period_end;
          return (
            <li key={s.id} className="flex items-start gap-3 px-3 py-3.5">
              <VerifiedStar className="mt-0.5 h-8 w-8 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold">{plan?.name ?? s.plan}</p>
                <p className="mt-0.5 text-xs leading-snug text-muted">{planStatusLine(s)}</p>
              </div>
              {s.provider === "google" && isPlanId(s.plan) && (
                <a
                  href={playManageUrl(s.plan)}
                  target="_blank"
                  rel="noreferrer"
                  className="shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-muted transition-colors hover:text-foreground"
                >
                  Manage in Google Play
                </a>
              )}
              {cancellable && (
                <button
                  type="button"
                  onClick={() => setConfirm(s)}
                  className="shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-muted transition-colors hover:text-danger"
                >
                  Cancel
                </button>
              )}
            </li>
          );
        })}
      </ul>

      <ConfirmDialog
        open={!!confirm}
        title={`Cancel ${confirm ? PLANS[confirm.plan as PlanId]?.name ?? "" : ""}?`}
        body={
          confirm?.status === "trialing"
            ? "You won't be charged. Everything stays on until your free trial ends."
            : "It won't renew. Everything stays on until the end of the period you've paid for."
        }
        confirmLabel="Cancel plan"
        cancelLabel="Keep it"
        onConfirm={() => (confirm ? cancel(confirm) : undefined)}
        onClose={() => setConfirm(null)}
      />
    </>
  );
}
