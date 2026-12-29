import type { PlanId } from "@hypefy/core/billing/plans";
import { isLive } from "@hypefy/core/billing/plans";
import { PLAY_BASE_PLAN, PLAY_PRODUCTS, PLAY_TRIAL_OFFER, planOfProduct } from "@hypefy/core/billing/google-play";

/**
 * Buying a plan with Google Play, apart from Google Play itself.
 *
 * Everything outside arrives as an argument (the store, our server, our
 * database), so tests/play-billing-phone drives the real decisions with no
 * phone. None of it has met a real Google Play yet: products cannot exist
 * until the Play Console account does, so nothing here is proven on a device.
 *
 * What the phone knows is never the proof. It hands Google's purchase token
 * to our server, the server asks Google, and the server also tells Google the
 * purchase was delivered. If the app dies in between, Google's own message to
 * the server finishes the job.
 */

export type StoreOffer = {
  /** Null on the base plan's own price. */
  offerId: string | null;
  basePlanId: string | null;
  token: string;
  phases: { price: string; micros: string; period: string }[];
};
export type StoreProduct = { id: string; offers: StoreOffer[] };
export type StorePurchase = { productId: string; token: string; state: "purchased" | "pending"; acknowledged: boolean };

/** Google Play, as much of it as Hypefy uses. Rejects with `{ code }`. */
export type Store = {
  connect(): Promise<void>;
  products(ids: string[]): Promise<StoreProduct[]>;
  owned(): Promise<StorePurchase[]>;
  buy(request: {
    productId: string;
    offerToken: string;
    accountId: string;
    replaces?: { token: string; productId: string };
  }): Promise<StorePurchase[]>;
};

export type LivePlan = { plan: string; status: string; provider: string };
export type Confirmed = "live" | "pending" | "someone_else" | "not_found" | "retry";

export type BillingDeps = {
  /** Null on a build made before Google Play was part of it. */
  store: () => Promise<Store | null>;
  /** Our server's switch. */
  selling: () => Promise<boolean>;
  subscriptions: () => Promise<LivePlan[]>;
  trialEligible: () => Promise<boolean>;
  confirm: (token: string) => Promise<Confirmed>;
  userId: string;
  wait?: (ms: number) => Promise<void>;
};

export type PlanOffer = { price: string; trialDays: number | null };
export type Plans = Record<PlanId, PlanOffer | null>;
export type Loaded =
  | { state: "off" }
  | { state: "failed" }
  | { state: "ready"; plans: Plans; live: PlanId[]; offers: Record<PlanId, StoreOffer | null> };

export type BuyResult =
  | { ok: true }
  | { ok: false; reason: "cancelled" | "pending" | "already" | "failed"; message?: string };

export const COULD_NOT_BUY = "Couldn't finish the purchase. You haven't been charged. Try again.";
export const STILL_CONFIRMING = "Google has your payment. Your plan turns on in a few minutes.";
export const PAYMENT_PENDING = "Your payment is pending with Google. Your plan turns on once it clears.";
export const OTHER_ACCOUNT = "This Google account already pays for a plan on another Hypefy account.";
export const NOTHING_TO_RESTORE = "No plan found on this Google account.";
export const COULD_NOT_RESTORE = "Couldn't check with Google Play. Try again.";

const PLAN_IDS: PlanId[] = ["verified", "premium"];

/** "P7D", "P1W" and "P2W" as days. Null for anything counted in months. */
export function daysIn(period: string): number | null {
  const m = /^P(?:(\d+)W)?(?:(\d+)D)?$/.exec(period);
  const days = m ? Number(m[1] ?? 0) * 7 + Number(m[2] ?? 0) : 0;
  return days > 0 ? days : null;
}

/**
 * What to show and what to buy, from Google's own answer.
 *
 * The price is Google's text, untouched: it is in the buyer's currency and
 * includes their tax, and it is the only price the app may quote. A trial is
 * offered only when Google lists it AND our own record says this person has
 * not had one, because Google knows only about trials taken through Google.
 */
export function offerFor(
  product: StoreProduct | undefined,
  trialAllowed: boolean,
): { shown: PlanOffer; use: StoreOffer } | null {
  const monthly = product?.offers.filter((o) => o.basePlanId === PLAY_BASE_PLAN) ?? [];
  const base = monthly.find((o) => !o.offerId);
  const price = base?.phases.at(-1)?.price;
  if (!base || !price) return null;
  const trial = trialAllowed ? monthly.find((o) => o.offerId === PLAY_TRIAL_OFFER) : undefined;
  const free = trial?.phases[0];
  const trialDays = free && Number(free.micros) === 0 ? daysIn(free.period) : null;
  return trial && trialDays ? { shown: { price, trialDays }, use: trial } : { shown: { price, trialDays: null }, use: base };
}

const codeOf = (err: unknown) => (err as { code?: unknown } | null)?.code;

export function createBilling(deps: BillingDeps) {
  const wait = deps.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  /** Our server, asked up to three times: by now Google has the money. */
  async function confirm(token: string): Promise<Confirmed> {
    for (const pause of [1000, 3000, 0]) {
      const answer = await deps.confirm(token).catch(() => "retry" as const);
      if (answer !== "retry" || !pause) return answer;
      await wait(pause);
    }
    return "retry";
  }

  async function livePlans(): Promise<LivePlan[]> {
    return (await deps.subscriptions()).filter((s) => isLive(s.status));
  }

  const ours = (list: StorePurchase[]) => list.filter((p) => planOfProduct(p.productId));

  async function load(): Promise<Loaded> {
    try {
      // The store first: a build without one has no reason to ask our server.
      const store = await deps.store();
      if (!store || !(await deps.selling())) return { state: "off" };
      await store.connect();
      // A purchase our server never heard about, from a time the app closed
      // mid-way. Google refunds one nobody confirms within three days.
      const waiting = ours(await store.owned()).filter((p) => p.state === "purchased" && !p.acknowledged);
      for (const p of waiting) await confirm(p.token);

      const [products, live, trial] = await Promise.all([
        store.products(PLAN_IDS.map((id) => PLAY_PRODUCTS[id])),
        livePlans(),
        // Not knowing is not a yes: offering a trial that is then charged is
        // worse than not mentioning one.
        deps.trialEligible().catch(() => false),
      ]);
      const of = (id: PlanId) => offerFor(products.find((p) => p.id === PLAY_PRODUCTS[id]), trial);
      const verified = of("verified");
      const premium = of("premium");
      if (!verified && !premium) return { state: "failed" };
      return {
        state: "ready",
        plans: { verified: verified?.shown ?? null, premium: premium?.shown ?? null },
        offers: { verified: verified?.use ?? null, premium: premium?.use ?? null },
        live: PLAN_IDS.filter((id) => live.some((s) => s.plan === id)),
      };
    } catch {
      return { state: "failed" };
    }
  }

  function settle(answer: Confirmed): BuyResult {
    if (answer === "live") return { ok: true };
    if (answer === "someone_else") return { ok: false, reason: "already", message: OTHER_ACCOUNT };
    if (answer === "pending") return { ok: false, reason: "pending", message: PAYMENT_PENDING };
    return { ok: false, reason: "pending", message: STILL_CONFIRMING };
  }

  async function buy(plan: PlanId, offer: StoreOffer): Promise<BuyResult> {
    let store: Store | null;
    let replaces: { token: string; productId: string } | undefined;
    try {
      store = await deps.store();
      if (!store) return { ok: false, reason: "failed", message: COULD_NOT_BUY };
      // Asked again, not remembered: a plan bought on the website a minute
      // ago must not be paid for twice. Same rule as the website's own
      // checkout (src/app/api/billing/subscribe/route.ts).
      const live = await livePlans();
      if (live.some((s) => s.plan === "premium" || s.plan === plan)) return { ok: false, reason: "already" };
      const mine = ours(await store.owned());
      // Already paid for on this Google account: turn it on, don't sell it again.
      const held = mine.find((p) => planOfProduct(p.productId) === plan);
      if (held) return settle(held.state === "pending" ? "pending" : await confirm(held.token));
      // Premium includes the badge, so Google swaps the two rather than
      // charging for both. Only this person's own badge: the same Google
      // account may be paying for one on another Hypefy account.
      const own = live.some((s) => s.plan === "verified" && s.provider === "google");
      const badge = own && mine.find((p) => p.productId === PLAY_PRODUCTS.verified && p.state === "purchased");
      if (plan === "premium" && badge) replaces = { token: badge.token, productId: badge.productId };
    } catch {
      return { ok: false, reason: "failed", message: COULD_NOT_BUY };
    }

    let got: StorePurchase[];
    try {
      got = await store.buy({ productId: PLAY_PRODUCTS[plan], offerToken: offer.token, accountId: deps.userId, replaces });
      if (!got.length) got = await store.owned();
    } catch (err) {
      const code = codeOf(err);
      if (code === "user-cancelled") return { ok: false, reason: "cancelled" };
      if (code === "pending" || code === "deferred-payment") return { ok: false, reason: "pending", message: PAYMENT_PENDING };
      // Any other failure may still have gone through, so Google is asked
      // before somebody is told they were not charged.
      const owned = await store.owned().catch(() => null);
      if (!owned) return { ok: false, reason: "failed", message: "Couldn't reach Google Play. Check your plan there before trying again." };
      got = owned;
      if (!got.some((p) => planOfProduct(p.productId) === plan)) return { ok: false, reason: "failed", message: COULD_NOT_BUY };
    }
    const bought = got.find((p) => planOfProduct(p.productId) === plan);
    if (!bought) return { ok: false, reason: "cancelled" };
    return settle(bought.state === "pending" ? "pending" : await confirm(bought.token));
  }

  /** Restore: whatever this Google account owns, asked about again. */
  async function restore(): Promise<{ ok: boolean; message?: string }> {
    try {
      const store = await deps.store();
      if (!store) return { ok: false, message: COULD_NOT_RESTORE };
      await store.connect();
      const mine = ours(await store.owned());
      if (!mine.length) return { ok: false, message: NOTHING_TO_RESTORE };
      const answers: Confirmed[] = [];
      for (const p of mine) answers.push(p.state === "pending" ? "pending" : await confirm(p.token));
      if (answers.includes("live")) return { ok: true };
      if (answers.includes("someone_else")) return { ok: false, message: OTHER_ACCOUNT };
      if (answers.includes("pending")) return { ok: false, message: PAYMENT_PENDING };
      return { ok: false, message: answers.includes("retry") ? COULD_NOT_RESTORE : NOTHING_TO_RESTORE };
    } catch {
      return { ok: false, message: COULD_NOT_RESTORE };
    }
  }

  return { load, buy, restore };
}
