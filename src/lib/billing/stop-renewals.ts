import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { isLive } from "@/lib/billing/plans";
import { readPlaySubscription } from "@hypefy/core/billing/google-play";
import { playApi, playEnv, PlayError } from "@/lib/billing/google-play";
import { razorpayEnv, rzp } from "@/lib/billing/razorpay";

/** Tells one provider to stop charging for one purchase, or throws. */
type Stop = (ref: string) => Promise<unknown>;
/** Null when that provider is not set up here. */
export type Stoppers = { razorpay: Stop | null; google: Stop | null };

/**
 * `stop`, unless it fails on a plan that is already over.
 *
 * Both providers refuse to cancel what is cancelled, and our copy can be a
 * notification behind. Without the second question that refusal would leave
 * somebody unable to delete their account for as long as the copy is stale.
 */
export async function stopOrAlreadyOver(stop: () => Promise<unknown>, isOver: () => Promise<boolean>): Promise<void> {
  try {
    await stop();
  } catch (err) {
    if (await isOver().catch(() => false)) return;
    throw err;
  }
}

export function liveStoppers(): Stoppers {
  const rz = razorpayEnv();
  const play = playEnv();
  const google = play ? playApi(play) : null;
  return {
    razorpay: rz
      ? (ref) =>
          stopOrAlreadyOver(
            () => rzp(rz, "POST", `/subscriptions/${ref}/cancel`, { cancel_at_cycle_end: 0 }),
            async () => {
              const sub = await rzp<{ status?: string }>(rz, "GET", `/subscriptions/${ref}`);
              return ["cancelled", "completed", "expired"].includes(sub.status ?? "");
            },
          )
      : null,
    google: google
      ? (ref) =>
          stopOrAlreadyOver(
            () => google.stopPayments(ref),
            async () => {
              try {
                const now = readPlaySubscription(await google.get(ref));
                return !!now && (!isLive(now.status) || now.cancelAtPeriodEnd);
              } catch (err) {
                // Google forgets a purchase 60 days after it ends.
                return err instanceof PlayError && (err.status === 404 || err.status === 410);
              }
            },
          )
      : null,
  };
}

/**
 * Stop every plan this person is still being charged for. Throws if any of
 * them could not be stopped, so the caller can leave the account alone.
 *
 * A plan already cancelled will not charge again and is left as it is.
 */
export async function stopRenewals(
  admin: Pick<SupabaseClient<Database>, "from"> | Pick<SupabaseClient, "from">,
  userId: string,
  stop: Stoppers = liveStoppers(),
): Promise<void> {
  const { data, error } = await (admin as SupabaseClient<Database>)
    .from("subscriptions")
    .select("provider, provider_ref, status, cancel_at_period_end")
    .eq("user_id", userId);
  if (error) throw error;

  for (const s of data ?? []) {
    if (!isLive(s.status) || s.cancel_at_period_end || !s.provider_ref) continue;
    if (s.provider !== "razorpay" && s.provider !== "google") continue;
    const stopOne = stop[s.provider];
    if (!stopOne) throw new Error(`cannot stop a ${s.provider} plan: not configured`);
    await stopOne(s.provider_ref);
  }
}
