// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  COULD_NOT_BUY,
  NOTHING_TO_RESTORE,
  OTHER_ACCOUNT,
  STILL_CONFIRMING,
  createBilling,
  daysIn,
  offerFor,
  type BillingDeps,
  type Confirmed,
  type LivePlan,
  type Store,
  type StoreProduct,
  type StorePurchase,
} from "../apps/mobile/src/billing/play";
import { askConfirm, askSelling } from "../apps/mobile/src/billing/server";
import { featureHere } from "../apps/mobile/src/features";
import { FEATURES } from "@hypefy/core/feature-registry";

/**
 * Buying a plan on the phone, with Google Play, our server and our database
 * all played by the test. What it proves is what the app decides. That Google
 * behaves as its documents say can only be seen on a device, with a real Play
 * account, and has not been.
 */

const phase = (price: string, micros: string, period: string) => ({ price, micros, period });
const PREMIUM: StoreProduct = {
  id: "hypefy_premium",
  offers: [
    { offerId: "free-trial", basePlanId: "monthly", token: "T-trial", phases: [phase("Free", "0", "P1W"), phase("₹129.00", "129000000", "P1M")] },
    { offerId: null, basePlanId: "monthly", token: "T-base", phases: [phase("₹129.00", "129000000", "P1M")] },
  ],
};
const VERIFIED: StoreProduct = {
  id: "hypefy_verified",
  offers: [{ offerId: null, basePlanId: "monthly", token: "V-base", phases: [phase("₹99.00", "99000000", "P1M")] }],
};

const paid = (productId: string, over: Partial<StorePurchase> = {}): StorePurchase => ({
  productId, token: `tok-${productId}`, state: "purchased", acknowledged: false, ...over,
});

function phone(over: {
  store?: Partial<Store> | null;
  selling?: boolean | Error;
  subs?: LivePlan[];
  owned?: StorePurchase[];
  trial?: boolean | Error;
  answers?: (Confirmed | Error)[];
} = {}) {
  const log: string[] = [];
  const requests: Parameters<Store["buy"]>[0][] = [];
  const answers = [...(over.answers ?? [])];
  const store: Store = {
    connect: async () => void log.push("connect"),
    products: async () => [VERIFIED, PREMIUM],
    owned: async () => over.owned ?? [],
    buy: async (r) => (log.push(`buy ${r.productId}`), requests.push(r), [paid(r.productId)]),
    ...over.store,
  };
  const give = <T,>(v: T | Error) => async () => {
    if (v instanceof Error) throw v;
    return v;
  };
  const deps: BillingDeps = {
    userId: "alice",
    store: async () => (over.store === null ? null : store),
    selling: give(over.selling ?? true),
    subscriptions: async () => over.subs ?? [],
    trialEligible: give(over.trial ?? true),
    confirm: async (t) => {
      log.push(`confirm ${t}`);
      const a = answers.length ? answers.shift()! : "live";
      if (a instanceof Error) throw a;
      return a;
    },
    wait: async () => {},
  };
  return { log, requests, ...createBilling(deps) };
}
const BASE = PREMIUM.offers[1];
const rejects = (code: string) => async () => { throw Object.assign(new Error(code), { code }); };

describe("what is shown", () => {
  it("nothing, unless the switch is on and the app has Google Play in it", async () => {
    expect(await phone({ store: null }).load()).toEqual({ state: "off" });
    const off = phone({ selling: false });
    expect(await off.load()).toEqual({ state: "off" });
    expect(off.log).toEqual([]);
  });

  it("Google's own price text, with the trial that comes before it", async () => {
    expect(await phone().load()).toMatchObject({
      state: "ready",
      plans: { premium: { price: "₹129.00", trialDays: 7 }, verified: { price: "₹99.00", trialDays: null } },
    });
  });

  it("no trial for somebody who has had one, or when that can't be checked", async () => {
    for (const trial of [false, new Error("offline")]) {
      const got = await phone({ trial }).load();
      expect(got).toMatchObject({ plans: { premium: { price: "₹129.00", trialDays: null } }, offers: { premium: { token: "T-base" } } });
    }
  });

  it("a trial Google did not list, or that is not free, is not promised", () => {
    expect(offerFor({ ...PREMIUM, offers: [BASE] }, true)?.shown.trialDays).toBeNull();
    const cheap = { ...PREMIUM.offers[0], phases: [phase("₹10", "10000000", "P1W"), PREMIUM.offers[0].phases[1]] };
    expect(offerFor({ ...PREMIUM, offers: [cheap, BASE] }, true)).toMatchObject({ shown: { trialDays: null }, use: { token: "T-base" } });
    expect(["P7D", "P1W", "P2W", "P1M", "junk"].map(daysIn)).toEqual([7, 7, 14, null, null]);
  });

  it("no answer is a failure to try again, not an empty shop", async () => {
    expect(await phone({ selling: new Error("offline") }).load()).toEqual({ state: "failed" });
    expect(await phone({ store: { products: async () => [] } }).load()).toEqual({ state: "failed" });
    expect(await phone({ store: { connect: rejects("billing-unavailable") } }).load()).toEqual({ state: "failed" });
  });

  it("finishes a purchase an earlier visit never told the server about", async () => {
    const p = phone({ owned: [paid("hypefy_premium"), paid("hypefy_verified", { acknowledged: true }), paid("other")] });
    await p.load();
    expect(p.log.filter((l) => l.startsWith("confirm"))).toEqual(["confirm tok-hypefy_premium"]);
  });
});

describe("buying", () => {
  it("is done when the server says so, and names the buyer to Google", async () => {
    const p = phone();
    expect(await p.buy("premium", BASE)).toEqual({ ok: true });
    expect(p.requests).toEqual([{ productId: "hypefy_premium", offerToken: "T-base", accountId: "alice", replaces: undefined }]);
    expect(p.log).toEqual(["buy hypefy_premium", "confirm tok-hypefy_premium"]);
  });

  it("a plan already running anywhere is not sold again", async () => {
    const has = (plan: string, status = "active") => [{ plan, status, provider: "razorpay" }];
    for (const [plan, subs] of [["premium", has("premium")], ["verified", has("premium")], ["verified", has("verified", "past_due")]] as const) {
      const p = phone({ subs: [...subs] });
      expect(await p.buy(plan, BASE)).toEqual({ ok: false, reason: "already" });
      expect(p.requests).toEqual([]);
    }
    // One that ended is no obstacle.
    expect(await phone({ subs: has("premium", "expired") }).buy("premium", BASE)).toEqual({ ok: true });
  });

  it("a plan this Google account already pays for is turned on, not sold again", async () => {
    const p = phone({ owned: [paid("hypefy_premium")] });
    expect(await p.buy("premium", BASE)).toEqual({ ok: true });
    expect(p.requests).toEqual([]);
    const theirs = phone({ owned: [paid("hypefy_premium")], answers: ["someone_else"] });
    expect(await theirs.buy("premium", BASE)).toEqual({ ok: false, reason: "already", message: OTHER_ACCOUNT });
  });

  it("Premium replaces your own badge plan, and nobody else's", async () => {
    const owned = [paid("hypefy_verified", { acknowledged: true })];
    const mine = phone({ owned, subs: [{ plan: "verified", status: "active", provider: "google" }] });
    await mine.buy("premium", BASE);
    expect(mine.requests[0].replaces).toEqual({ token: "tok-hypefy_verified", productId: "hypefy_verified" });
    const theirs = phone({ owned });
    await theirs.buy("premium", BASE);
    expect(theirs.requests[0].replaces).toBeUndefined();
  });

  it("closing Google's sheet says nothing", async () => {
    expect(await phone({ store: { buy: rejects("user-cancelled") } }).buy("premium", BASE)).toEqual({ ok: false, reason: "cancelled" });
  });

  it("never says 'you haven't been charged' while Google has the money", async () => {
    // The server could not be reached, three times over.
    const p = phone({ answers: ["retry", new Error("offline"), "retry"] });
    expect(await p.buy("premium", BASE)).toEqual({ ok: false, reason: "pending", message: STILL_CONFIRMING });
    expect(p.log.filter((l) => l.startsWith("confirm"))).toHaveLength(3);

    // Google reported an error, yet the purchase is there.
    let sold = false;
    const odd = phone({
      store: {
        buy: async () => { sold = true; return rejects("service-timeout")(); },
        owned: async () => (sold ? [paid("hypefy_premium")] : []),
      },
    });
    expect(await odd.buy("premium", BASE)).toEqual({ ok: true });

    // An error, and Google cannot be asked: neither is claimed.
    let asked = 0;
    const blind = phone({ store: { buy: rejects("network-error"), owned: async () => { if (asked++) throw new Error("gone"); return []; } } });
    const got = await blind.buy("premium", BASE);
    expect(got).toMatchObject({ ok: false, reason: "failed" });
    expect("message" in got && got.message).not.toMatch(/haven't been charged/);

    // An error and no purchase: then it is true.
    expect(await phone({ store: { buy: rejects("item-unavailable") } }).buy("premium", BASE)).toEqual({ ok: false, reason: "failed", message: COULD_NOT_BUY });
  });

  it("a payment still clearing is said to be pending, and not confirmed early", async () => {
    const p = phone({ store: { buy: async () => [paid("hypefy_premium", { state: "pending" })] } });
    expect(await p.buy("premium", BASE)).toMatchObject({ ok: false, reason: "pending" });
    expect(p.log).toEqual([]);
  });
});

describe("restoring", () => {
  it("turns a plan back on, or says plainly that there is none", async () => {
    expect(await phone({ owned: [paid("hypefy_premium", { acknowledged: true })] }).restore()).toEqual({ ok: true });
    expect(await phone().restore()).toEqual({ ok: false, message: NOTHING_TO_RESTORE });
    expect(await phone({ owned: [paid("hypefy_premium")], answers: ["someone_else"] }).restore()).toEqual({ ok: false, message: OTHER_ACCOUNT });
    expect(await phone({ owned: [paid("hypefy_premium")], answers: ["not_found"] }).restore()).toEqual({ ok: false, message: NOTHING_TO_RESTORE });
  });
});

describe("asking our server", () => {
  const answer = (status: number, body: unknown = {}) => async () => ({ ok: status < 300, status, json: async () => body });
  it("sells only on a clear yes, and no signal is not a no", async () => {
    expect(await askSelling(answer(200, { selling: true }), "u")).toBe(true);
    expect(await askSelling(answer(200, { selling: "yes" }), "u")).toBe(false);
    await expect(askSelling(answer(503), "u")).rejects.toThrow();
  });
  it("reads each answer about a purchase, and never sends one signed out", async () => {
    const ask = (s: number, b?: unknown) => askConfirm(answer(s, b), "u", "jwt", "tok");
    expect(await Promise.all([ask(200, { status: "trialing" }), ask(200, { status: "pending" }), ask(200, { status: "expired" }), ask(409), ask(404), ask(429), ask(502)]))
      .toEqual(["live", "pending", "not_found", "someone_else", "not_found", "retry", "retry"]);
    let sent = 0;
    expect(await askConfirm(async () => (sent++, { ok: true, status: 200, json: async () => ({}) }), "u", null, "tok")).toBe("retry");
    expect(sent).toBe(0);
  });
});

describe("the store rule", () => {
  it("Android sells through Google once the flag is passed; iOS never does", () => {
    const flags = { playBilling: true };
    expect(featureHere("purchase.play", "android", { flags }).state).toBe("full");
    expect(featureHere("purchase.play", "android").state).toBe("unavailable");
    expect(featureHere("purchase.play", "ios", { flags }).state).toBe("unavailable");
    // Razorpay stays out of both, whatever is passed.
    expect(featureHere("purchase", "android", { flags }).state).toBe("unavailable");
    expect(FEATURES["purchase.play"].enforce).toBe("server");
  });
});

describe("the price in the app", () => {
  it("is never our own number: it comes from Google or is not shown", () => {
    for (const f of ["play", "store", "usePlans", "server"]) {
      const src = readFileSync(`apps/mobile/src/billing/${f}.ts`, "utf8").replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/.*$/gm, "$1");
      expect(src, f).not.toMatch(/pricePaise|formatInr|₹|razorpay/i);
    }
  });
});
