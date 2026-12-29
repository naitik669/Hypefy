import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateKeyPairSync, createVerify } from "node:crypto";
import { PLAY_PRODUCTS, playManageUrl, readPlaySubscription, type PlaySubscription } from "@hypefy/core/billing/google-play";
import { applyPlayPurchase, playApi, playEnv, PlayError, tokenInNotification, type PlayApi } from "@/lib/billing/google-play";
import { planStatusLine } from "@/components/billing/SubscriptionList";

/**
 * Buying in the Android app: what Google says about a purchase, who it is
 * written down for, and that nobody can be charged for a plan they did not
 * get. Driven with a fake Google and a fake table; nothing here reaches
 * either, and no real purchase has been made with this code yet.
 */

const NOW = Date.parse("2026-12-29T00:00:00Z");
const LATER = "2027-01-29T00:00:00Z";
const EARLIER = "2026-12-01T00:00:00Z";
const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";

const bought = (over: Partial<PlaySubscription> = {}, item: object = {}): PlaySubscription => ({
  subscriptionState: "SUBSCRIPTION_STATE_ACTIVE",
  acknowledgementState: "ACKNOWLEDGEMENT_STATE_PENDING",
  lineItems: [{ productId: "hypefy_premium", expiryTime: LATER, ...item }],
  ...over,
});

describe("reading Google's answer", () => {
  const status = (state: string, item: object = {}) => readPlaySubscription(bought({ subscriptionState: state }, item), NOW)?.status;

  it("each state is ours or it grants nothing", () => {
    expect(status("SUBSCRIPTION_STATE_ACTIVE")).toBe("active");
    expect(status("SUBSCRIPTION_STATE_IN_GRACE_PERIOD")).toBe("past_due");
    expect(status("SUBSCRIPTION_STATE_PENDING")).toBe("pending");
    for (const s of ["ON_HOLD", "PAUSED", "EXPIRED", "PENDING_PURCHASE_CANCELED", "SOMETHING_NEW"]) {
      expect(status(`SUBSCRIPTION_STATE_${s}`), s).toBe("expired");
    }
  });

  it("a cancelled plan lasts until what was paid for runs out", () => {
    const sub = bought({ subscriptionState: "SUBSCRIPTION_STATE_CANCELED" });
    expect(readPlaySubscription(sub, NOW)).toMatchObject({ status: "active", cancelAtPeriodEnd: true });
    expect(status("SUBSCRIPTION_STATE_CANCELED", { expiryTime: EARLIER })).toBe("expired");
    expect(status("SUBSCRIPTION_STATE_CANCELED", { expiryTime: undefined })).toBe("expired");
  });

  it("a free trial is a trial, and its end is written down", () => {
    expect(readPlaySubscription(bought({}, { offerPhase: { freeTrial: {} } }), NOW)).toMatchObject({
      status: "trialing",
      trialEndsAt: new Date(LATER).toISOString(),
    });
    expect(readPlaySubscription(bought({}, { offerPhase: { basePrice: {} } }), NOW)).toMatchObject({
      status: "active",
      trialEndsAt: null,
    });
  });

  it("the plan is read from the product, and any other product is not ours", () => {
    expect(readPlaySubscription(bought({}, { productId: PLAY_PRODUCTS.verified }), NOW)?.plan).toBe("verified");
    expect(readPlaySubscription(bought({}, { productId: "someone_elses" }), NOW)).toBeNull();
    expect(readPlaySubscription({}, NOW)).toBeNull();
  });

  it("only a plan being delivered is confirmed to Google", () => {
    expect(readPlaySubscription(bought(), NOW)?.needsAcknowledge).toBe(true);
    expect(readPlaySubscription(bought({ acknowledgementState: "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED" }), NOW)?.needsAcknowledge).toBe(false);
    expect(readPlaySubscription(bought({ subscriptionState: "SUBSCRIPTION_STATE_PENDING" }), NOW)?.needsAcknowledge).toBe(false);
  });
});

// ── writing it down ─────────────────────────────────────────────────────────

type Row = Record<string, unknown> & { id: string };

function world(sub: PlaySubscription, rows: Row[] = [], writeError: { code: string } | null = null) {
  const log: string[] = [];
  const admin = {
    from: () => ({
      select: () => {
        const want: Record<string, unknown> = {};
        const q = {
          eq: (c: string, v: unknown) => ((want[c] = v), q),
          maybeSingle: async () => ({
            data: rows.find((r) => Object.entries(want).every(([c, v]) => r[c] === v)) ?? null,
            error: null,
          }),
        };
        return q;
      },
      update: (v: object) => ({
        eq: async (_c: string, id: string) => {
          if (writeError) return { error: writeError };
          log.push(`update ${id}`);
          Object.assign(rows.find((r) => r.id === id)!, v);
          return { error: null };
        },
      }),
      upsert: async (v: object) => {
        if (writeError) return { error: writeError };
        log.push("insert");
        rows.push({ id: `new${rows.length}`, ...v });
        return { error: null };
      },
    }),
  };
  const api: PlayApi = {
    get: async () => sub,
    acknowledge: async (t, product) => void log.push(`ack ${t} ${product}`),
    stopPayments: async () => {},
  };
  const deps = { admin, api } as unknown as Parameters<typeof applyPlayPurchase>[0];
  return { rows, log, apply: (token: string, caller: string | null) => applyPlayPurchase(deps, token, caller) };
}

const from = (id: string) => ({ externalAccountIdentifiers: { obfuscatedExternalAccountId: id } });
const FAR = "2099-01-01T00:00:00Z";
const live = (over: Partial<PlaySubscription> = {}, item: object = {}) => bought(over, { expiryTime: FAR, ...item });

describe("whose plan it is", () => {
  it("the buyer gets it, and Google is told only after it is written", async () => {
    const w = world(live(from(ALICE)));
    expect(await w.apply("tok", ALICE)).toEqual({ kind: "applied", plan: "premium", status: "active" });
    expect(w.rows).toMatchObject([{ user_id: ALICE, provider: "google", provider_ref: "tok", plan: "premium", status: "active" }]);
    expect(w.log).toEqual(["insert", "ack tok hypefy_premium"]);
  });

  it("somebody else signed in on the same phone does not", async () => {
    const attached = world(live(from(ALICE)));
    expect(await attached.apply("tok", BOB)).toEqual({ kind: "someone_else" });
    expect(attached.log).toEqual([]);

    // Nor when only our own record says whose it is.
    const recorded = world(live(), [{ id: "r", provider: "google", provider_ref: "tok", user_id: ALICE }]);
    expect(await recorded.apply("tok", BOB)).toEqual({ kind: "someone_else" });
    expect(recorded.rows[0].user_id).toBe(ALICE);
  });

  it("Google's own message finds the buyer with nobody asking", async () => {
    const w = world(live(from(ALICE)));
    await w.apply("tok", null);
    expect(w.rows[0].user_id).toBe(ALICE);
    const nobody = world(live());
    expect(await nobody.apply("tok", null)).toEqual({ kind: "ignored" });
    expect(nobody.log).toEqual([]);
  });

  it("the same news twice is one row", async () => {
    const w = world(live(from(ALICE)));
    await w.apply("tok", ALICE);
    await w.apply("tok", null);
    expect(w.rows).toHaveLength(1);
  });

  it("moving from Verified to Premium ends Verified", async () => {
    const w = world(live({ linkedPurchaseToken: "old" }), [
      { id: "r", provider: "google", provider_ref: "old", user_id: ALICE, plan: "verified", status: "active" },
    ]);
    await w.apply("new", null);
    expect(w.rows.map((r) => [r.plan, r.status, r.user_id])).toEqual([
      ["verified", "expired", ALICE],
      ["premium", "active", ALICE],
    ]);
  });

  it("but a payment still pending leaves the old plan alone", async () => {
    const w = world(live({ linkedPurchaseToken: "old", subscriptionState: "SUBSCRIPTION_STATE_PENDING" }), [
      { id: "r", provider: "google", provider_ref: "old", user_id: ALICE, plan: "verified", status: "active" },
    ]);
    await w.apply("new", null);
    expect(w.rows[0].status).toBe("active");
    expect(w.log).toEqual(["insert"]);
  });

  it("remembers that the free trial was used, after it ends", async () => {
    const w = world(live({}, { offerPhase: { basePrice: {} } }), [
      { id: "r", provider: "google", provider_ref: "tok", user_id: ALICE, trial_ends_at: EARLIER },
    ]);
    await w.apply("tok", null);
    expect(w.rows[0].trial_ends_at).toBe(EARLIER);
  });

  it("a write that failed is not confirmed to Google; a deleted account is let go", async () => {
    const down = world(live(from(ALICE)), [], { code: "57014" });
    await expect(down.apply("tok", ALICE)).rejects.toMatchObject({ code: "57014" });
    expect(down.log).toEqual([]);
    expect(await world(live(from(ALICE)), [], { code: "23503" }).apply("tok", null)).toEqual({ kind: "ignored" });
  });
});

// ── talking to Google ───────────────────────────────────────────────────────

const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const pem = keys.privateKey.export({ type: "pkcs8", format: "pem" }) as string;
const ACCOUNT = JSON.stringify({ client_email: "play@test", private_key: pem.replace(/\n/g, "\\n") });
const ON = { GOOGLE_PLAY_SERVICE_ACCOUNT: ACCOUNT, GOOGLE_PLAY_NOTIFY_SECRET: "hush", GOOGLE_PLAY_BILLING: "on" };

describe("the switch", () => {
  it("sells only when it is on AND both credentials are there", () => {
    expect(playEnv(ON)?.selling).toBe(true);
    expect(playEnv({ ...ON, GOOGLE_PLAY_BILLING: undefined })?.selling).toBe(false);
    expect(playEnv({ ...ON, GOOGLE_PLAY_BILLING: "off" })?.selling).toBe(false);
    expect(playEnv({ ...ON, GOOGLE_PLAY_NOTIFY_SECRET: undefined })?.selling).toBe(false);
    expect(playEnv({ ...ON, GOOGLE_PLAY_SERVICE_ACCOUNT: undefined })).toBeNull();
    expect(playEnv({ ...ON, GOOGLE_PLAY_SERVICE_ACCOUNT: "{not json" })).toBeNull();
  });
});

describe("the calls", () => {
  function google(status = 200) {
    const calls: { url: string; init: RequestInit }[] = [];
    const api = playApi(playEnv(ON)!, (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (url.includes("oauth2")) return new Response(JSON.stringify({ access_token: "at", expires_in: 3600 }));
      return new Response("{}", { status });
    }) as unknown as typeof fetch);
    return { api, calls };
  }
  const root = "https://androidpublisher.googleapis.com/androidpublisher/v3/applications/chat.hypefy.app/purchases";

  it("signs in once with a key Google can check, then asks", async () => {
    const { api, calls } = google();
    await api.get("a/b");
    await api.acknowledge("tok", "hypefy_premium");
    await api.stopPayments("tok");
    expect(calls.map((c) => `${c.init.method} ${c.url}`)).toEqual([
      "POST https://oauth2.googleapis.com/token",
      `GET ${root}/subscriptionsv2/tokens/a%2Fb`,
      `POST ${root}/subscriptions/hypefy_premium/tokens/tok:acknowledge`,
      `POST ${root}/subscriptionsv2/tokens/tok:cancel`,
    ]);
    const jwt = new URLSearchParams(String(calls[0].init.body)).get("assertion")!;
    const [h, p, s] = jwt.split(".");
    expect(createVerify("RSA-SHA256").update(`${h}.${p}`).verify(keys.publicKey, Buffer.from(s, "base64url"))).toBe(true);
    expect(JSON.parse(Buffer.from(p, "base64url").toString())).toMatchObject({ iss: "play@test", scope: "https://www.googleapis.com/auth/androidpublisher" });
  });

  it("a refusal carries its status and never the purchase token", async () => {
    const err = await google(404).api.get("secret-token").catch((e) => e);
    expect(err).toBeInstanceOf(PlayError);
    expect(err.status).toBe(404);
    expect(err.message).not.toContain("secret-token");
  });
});

describe("Google's messages", () => {
  const push = (note: object) => ({ message: { data: Buffer.from(JSON.stringify(note)).toString("base64") } });
  const app = { packageName: "chat.hypefy.app" };
  it("give up a purchase token, for this app only", () => {
    expect(tokenInNotification(push({ ...app, subscriptionNotification: { purchaseToken: "t" } }))).toBe("t");
    expect(tokenInNotification(push({ ...app, voidedPurchaseNotification: { purchaseToken: "v", productType: 1 } }))).toBe("v");
    expect(tokenInNotification(push({ packageName: "other", subscriptionNotification: { purchaseToken: "t" } }))).toBeNull();
    expect(tokenInNotification(push({ ...app, testNotification: {} }))).toBeNull();
    for (const junk of [null, {}, { message: { data: "%%%" } }, { message: { data: 3 } }]) expect(tokenInNotification(junk)).toBeNull();
  });
});

// ── the doors ───────────────────────────────────────────────────────────────

describe("the routes", () => {
  const env = { ...process.env };
  beforeEach(() => {
    vi.resetModules();
    delete process.env.GOOGLE_PLAY_SERVICE_ACCOUNT;
  });
  afterEach(() => {
    process.env = { ...env };
  });
  const url = "https://app.hypefy.chat/api/billing/google";

  it("are past the invite wall, whose cookie neither the phone nor Google can have", async () => {
    const { isOpenPath } = await import("@/lib/invite-gate");
    for (const p of ["", "/confirm", "/notify"]) expect(isOpenPath(`/api/billing/google${p}`), p).toBe(true);
    // The website's own buying stays behind it.
    expect(isOpenPath("/api/billing/subscribe")).toBe(false);
  });

  it("says it is not selling until the switch is on", async () => {
    const { GET } = await import("@/app/api/billing/google/route");
    expect(await GET().json()).toEqual({ selling: false });
    Object.assign(process.env, ON);
    expect(await GET().json()).toEqual({ selling: true });
  });

  it("a purchase with nobody signed in is refused before anything is asked", async () => {
    Object.assign(process.env, ON);
    const { NextRequest } = await import("next/server");
    const { POST } = await import("@/app/api/billing/google/confirm/route");
    const res = await POST(new NextRequest(`${url}/confirm`, { method: "POST", body: '{"purchaseToken":"t"}' }));
    expect(res.status).toBe(401);
  });

  it("a message without the key is refused, and with it a test message is taken", async () => {
    Object.assign(process.env, ON);
    const { NextRequest } = await import("next/server");
    const { POST } = await import("@/app/api/billing/google/notify/route");
    const post = (q: string) => POST(new NextRequest(`${url}/notify${q}`, { method: "POST", body: "{}" }));
    expect((await post("")).status).toBe(401);
    expect((await post("?key=wrong")).status).toBe(401);
    expect((await post("?key=hush")).status).toBe(200);
    process.env.GOOGLE_PLAY_NOTIFY_SECRET = "";
    expect((await post("?key=")).status).toBe(503);
  });
});

describe("a plan bought in the app, on the website", () => {
  const sub = { id: "1", plan: "premium", provider: "google", status: "active", trial_ends_at: null, current_period_end: LATER, cancel_at_period_end: false };
  it("never quotes our price, because Google set it", () => {
    for (const s of [sub, { ...sub, status: "trialing", trial_ends_at: LATER }, { ...sub, status: "past_due" }]) {
      const line = planStatusLine(s, NOW);
      expect(line).toContain("Google Play");
      expect(line).not.toContain("₹");
    }
    expect(planStatusLine({ ...sub, cancel_at_period_end: true }, NOW)).toContain("yours until");
  });
  it("is managed at Google, on this app's own page", () => {
    expect(playManageUrl("premium")).toBe("https://play.google.com/store/account/subscriptions?sku=hypefy_premium&package=chat.hypefy.app");
  });
});
