import { PLANS, formatInr, type PlanId } from "./plans";

export type SubRow = {
  id: string;
  plan: string;
  status: string;
  provider: string;
  trial_ends_at: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
};

const day = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "";

/** One line saying where this plan stands and what happens next. */
export function planStatusLine(s: SubRow, now = Date.now()): string {
  const plan = PLANS[s.plan as PlanId];
  const end = day(s.current_period_end);
  if (s.provider === "manual") return "Granted by Hypefy";
  // Bought in the Android app: Google set the price, in the buyer's own
  // currency, and Google takes the payment. Say neither as if it were ours.
  const google = s.provider === "google";
  if (google && s.status === "past_due") return "Payment failed. Update your payment method in Google Play.";
  if (s.status === "past_due") return "Payment failed — we'll retry. Update your payment method if it keeps failing.";
  const inTrial = s.status === "trialing" && s.trial_ends_at && new Date(s.trial_ends_at).getTime() > now;
  if (s.cancel_at_period_end) return `Cancelled · yours until ${end}`;
  if (google) return inTrial ? `Free trial until ${day(s.trial_ends_at)}, then billed by Google Play` : `Billed by Google Play · renews ${end}`;
  if (inTrial) return `Free trial until ${day(s.trial_ends_at)}, then ${formatInr(plan.pricePaise)}/month`;
  return `${formatInr(plan.pricePaise)}/month · renews ${end}`;
}
