import { createClient } from "@/lib/supabase/server";
import { razorpayEnv } from "@/lib/billing/razorpay";
import { isLive } from "@/lib/billing/plans";
import { must, tolerate } from "@hypefy/core/query";
import type { WallMe } from "@/components/billing/PremiumPlans";

/**
 * What both payment walls need: who you are, what you already pay for, and
 * whether this deployment can take a payment. One place, so the Premium wall
 * and the badge wall cannot disagree about any of it.
 */
export async function loadWall(): Promise<{
  configured: boolean;
  trialEligible: boolean;
  hasPremium: boolean;
  hasVerified: boolean;
  me: WallMe;
}> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  const [subsRes, trialRes, meRes] = user
    ? await Promise.all([
        supabase.from("subscriptions").select("plan, status").eq("user_id", user.id),
        supabase.rpc("trial_eligible", { p_uid: user.id }),
        supabase
          .from("profiles")
          .select("display_name, username, avatar_url, avatar_hue, banner_url, is_premium")
          .eq("id", user.id)
          .maybeSingle(),
      ])
    : [null, null, null];

  // Throws: a refused read looks like "no plan", and the wall would then sell
  // someone the plan they already pay for.
  const subs = subsRes ? must(subsRes, "your plans") : [];
  // These two only make the wall plainer. Checkout decides the trial itself.
  const eligible = trialRes ? tolerate(trialRes, "whether you have a free trial left") : false;
  const me = meRes ? tolerate(meRes, "your profile, for the preview") : null;

  const live = (subs ?? []).filter((s) => isLive(s.status));

  return {
    configured: !!razorpayEnv(),
    trialEligible: eligible === true,
    hasPremium: live.some((s) => s.plan === "premium"),
    hasVerified: live.some((s) => s.plan === "verified"),
    me: {
      name: me?.display_name ?? me?.username ?? "You",
      username: me?.username ?? null,
      avatarUrl: me?.avatar_url ?? null,
      hue: me?.avatar_hue ?? 200,
      bannerUrl: me?.banner_url ?? null,
      isPremium: !!me?.is_premium,
    },
  };
}
