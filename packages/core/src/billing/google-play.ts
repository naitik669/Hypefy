import type { PlanId, SubStatus } from "./plans";

/**
 * The two plans as Google Play knows them, and how to read Google's answer
 * about one. Shared: the phone asks Google Play for these products by id,
 * and the server decides from the same ids what a purchase was for.
 *
 * The ids are typed into Play Console once and cannot be reused or renamed
 * there, so they are spelled out here and nowhere else.
 */

export const PLAY_PACKAGE = "chat.hypefy.app";

export const PLAY_PRODUCTS: Record<PlanId, string> = {
  verified: "hypefy_verified",
  premium: "hypefy_premium",
};

/** The base plan both products carry: monthly, renewing by itself. */
export const PLAY_BASE_PLAN = "monthly";
/** Premium's free trial, an offer on that base plan. */
export const PLAY_TRIAL_OFFER = "free-trial";

export function planOfProduct(productId: string | null | undefined): PlanId | null {
  if (productId === PLAY_PRODUCTS.verified) return "verified";
  if (productId === PLAY_PRODUCTS.premium) return "premium";
  return null;
}

/** The part of Google's SubscriptionPurchaseV2 that Hypefy reads. */
export type PlaySubscription = {
  subscriptionState?: string;
  acknowledgementState?: string;
  linkedPurchaseToken?: string;
  externalAccountIdentifiers?: { obfuscatedExternalAccountId?: string };
  lineItems?: {
    productId?: string;
    expiryTime?: string;
    autoRenewingPlan?: { autoRenewEnabled?: boolean };
    offerPhase?: { freeTrial?: unknown };
  }[];
};

export type PlayReading = {
  plan: PlanId;
  status: SubStatus;
  /** The end of what is paid for, or of the trial. */
  periodEnd: string | null;
  trialEndsAt: string | null;
  cancelAtPeriodEnd: boolean;
  /** Google refunds a purchase nobody confirms within three days. */
  needsAcknowledge: boolean;
};

/**
 * Google's state, as ours. Null when the purchase is not one of our plans.
 *
 *  - Cancelled still counts until its date: Google calls it CANCELED the
 *    moment renewal is switched off, and taking the plan away then would
 *    break Google's own subscription policy.
 *  - In the grace period Google is retrying the card, and asks that access
 *    stays. On hold or paused it asks that access stops; both can come back
 *    under the same purchase, and the next notification reads ACTIVE again.
 *  - A state this does not know grants nothing.
 */
export function readPlaySubscription(sub: PlaySubscription, nowMs = Date.now()): PlayReading | null {
  const item = sub.lineItems?.find((l) => planOfProduct(l.productId));
  const plan = planOfProduct(item?.productId);
  if (!item || !plan) return null;

  const endMs = item.expiryTime ? Date.parse(item.expiryTime) : NaN;
  const periodEnd = Number.isNaN(endMs) ? null : new Date(endMs).toISOString();
  const ahead = !Number.isNaN(endMs) && endMs > nowMs;
  const inTrial = !!item.offerPhase && "freeTrial" in item.offerPhase;
  const running: SubStatus = inTrial ? "trialing" : "active";

  let status: SubStatus;
  switch (sub.subscriptionState) {
    case "SUBSCRIPTION_STATE_PENDING":
      status = "pending";
      break;
    case "SUBSCRIPTION_STATE_ACTIVE":
      status = running;
      break;
    case "SUBSCRIPTION_STATE_IN_GRACE_PERIOD":
      status = "past_due";
      break;
    case "SUBSCRIPTION_STATE_CANCELED":
      status = ahead ? running : "expired";
      break;
    default:
      status = "expired";
  }
  const live = status === "trialing" || status === "active" || status === "past_due";

  return {
    plan,
    status,
    periodEnd,
    trialEndsAt: inTrial && live ? periodEnd : null,
    cancelAtPeriodEnd: live && sub.subscriptionState === "SUBSCRIPTION_STATE_CANCELED",
    needsAcknowledge: live && sub.acknowledgementState === "ACKNOWLEDGEMENT_STATE_PENDING",
  };
}

/** Google's own page for one plan: where it is cancelled or its card changed. */
export function playManageUrl(plan: PlanId): string {
  return `https://play.google.com/store/account/subscriptions?sku=${PLAY_PRODUCTS[plan]}&package=${PLAY_PACKAGE}`;
}
