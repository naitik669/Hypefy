"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/ToastProvider";
import { PLANS, type PlanId } from "@/lib/billing/plans";
import { subscribe } from "@/lib/billing/checkout";

/** Buying a plan from either payment wall: one at a time, and every way it can end is said. */
export function usePlanPurchase(): { busy: PlanId | null; start: (plan: PlanId) => Promise<void> } {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState<PlanId | null>(null);

  async function start(plan: PlanId) {
    if (busy) return;
    setBusy(plan);
    const result = await subscribe(plan, PLANS[plan].name);
    setBusy(null);
    if (result.ok) {
      toast(plan === "premium" ? "Welcome to Premium" : "You're verified", "success");
      router.push("/settings/subscription");
      router.refresh();
    } else if (result.reason === "not_configured") {
      toast("Payments aren't open yet", "plain");
    } else if (result.reason === "failed") {
      toast(result.message ?? "Something went wrong", "error");
    }
  }

  return { busy, start };
}
