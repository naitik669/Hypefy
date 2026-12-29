import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LEAD, SESSION_BUDGET, adPlaces, askUnit, createAds, nextPlace, type AdSdk } from "../apps/mobile/src/ads/ads";
import { featureHere } from "../apps/mobile/src/features";
import { TEST_UNIT, admobUnit, mayShowAppAds } from "@/lib/admob";
import { isOpenPath } from "@/lib/invite-gate";
import { mixFeed } from "../apps/mobile/src/feed/shots-mix";
import { AD_SESSION_BUDGET } from "@/lib/ads";

/**
 * Ads in the Android app: who may see one, and where it goes. Google is
 * played by the test. No real ad has been shown on a phone with this code.
 */

const UNIT = "ca-app-pub-1234567890123456/1234567890";
const NOW = new Date("2026-12-29T00:00:00Z");

describe("the switch", () => {
  it("is off unless it is on and has a real unit", () => {
    expect(admobUnit({})).toBeNull();
    expect(admobUnit({ ADMOB_ANDROID_FEED_UNIT: UNIT })).toBeNull();
    expect(admobUnit({ ADMOB_MODE: "on" })).toBeNull();
    // An app id has "~" where a unit has "/", and is easy to paste by mistake.
    expect(admobUnit({ ADMOB_MODE: "on", ADMOB_ANDROID_FEED_UNIT: UNIT.replace("/", "~") })).toBeNull();
    expect(admobUnit({ ADMOB_MODE: "on", ADMOB_ANDROID_FEED_UNIT: UNIT })).toBe(UNIT);
    expect(admobUnit({ ADMOB_MODE: "test", ADMOB_ANDROID_FEED_UNIT: UNIT })).toBe(TEST_UNIT);
  });
});

describe("who may see one", () => {
  it("a confirmed adult, where no consent platform is needed", () => {
    const may = (country: string | null, dateOfBirth: string | null) => mayShowAppAds({ country, dateOfBirth }, NOW);
    expect(may("IN", "2000-01-01")).toBe(true);
    expect(may("IN", "2008-12-29")).toBe(true);
    expect(may("IN", "2008-12-30")).toBe(false);
    expect(may("IN", null)).toBe(false);
    for (const c of ["DE", "GB", "CH", null]) expect(may(c, "2000-01-01"), String(c)).toBe(false);
  });
});

// ── the route, called ───────────────────────────────────────────────────────

const db = vi.hoisted(() => ({ dob: null as string | null, asked: [] as unknown[] }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: (_u: string, _k: string, o: { global?: { headers?: Record<string, string> } }) => ({
    rpc: async (fn: string) => {
      db.asked.push([fn, o.global?.headers?.Authorization]);
      return { data: db.dob ? { date_of_birth: db.dob } : null, error: null };
    },
  }),
}));

describe("GET /api/ads/context", () => {
  const env = { ...process.env };
  beforeEach(() => Object.assign(db, { dob: "1999-01-01", asked: [] }));
  afterEach(() => {
    process.env = { ...env };
  });
  async function get(headers: Record<string, string> = {}) {
    const { NextRequest } = await import("next/server");
    const { GET } = await import("@/app/api/ads/context/route");
    return GET(new NextRequest("https://app.hypefy.chat/api/ads/context", { headers }));
  }
  const indian = { authorization: "Bearer jwt", "x-vercel-ip-country": "IN" };

  it("while ads are off, asks nothing about anybody", async () => {
    expect(await (await get(indian)).json()).toEqual({ unit: null });
    expect(db.asked).toEqual([]);
  });

  it("names the unit for an adult, asked as that person, and says no more than that", async () => {
    Object.assign(process.env, { ADMOB_MODE: "on", ADMOB_ANDROID_FEED_UNIT: UNIT });
    expect(await (await get(indian)).json()).toEqual({ unit: UNIT });
    expect(db.asked).toEqual([["my_private_profile", "Bearer jwt"]]);
    expect(await (await get({ authorization: "Bearer jwt" })).json()).toEqual({ unit: null });
    db.dob = "2012-01-01";
    expect(await (await get(indian)).json()).toEqual({ unit: null });
    db.dob = null;
    expect(await (await get(indian)).json()).toEqual({ unit: null });
    expect((await get({ "x-vercel-ip-country": "IN" })).status).toBe(401);
  });

  it("is past the invite wall, whose cookie a phone cannot have", () => {
    expect(isOpenPath("/api/ads/context")).toBe(true);
  });
});

// ── the phone ───────────────────────────────────────────────────────────────

describe("one sitting", () => {
  function world(over: { unit?: string | null; start?: boolean; load?: () => Promise<string> } = {}) {
    const log: string[] = [];
    let n = 0;
    const sdk: AdSdk<string> = {
      start: async () => (log.push("start"), over.start ?? true),
      load: over.load ?? (async (u) => (log.push(`load ${u}`), `ad${n++}`)),
      discard: (ad) => void log.push(`discard ${ad}`),
    };
    const ads = createAds<string>({
      unit: async () => (log.push("ask"), over.unit === undefined ? "U" : over.unit),
      sdk: async () => (log.push("sdk"), sdk),
    });
    return { log, ads };
  }

  it("Google is not touched for somebody our server said no to", async () => {
    const w = world({ unit: null });
    expect(await w.ads.next()).toBeNull();
    expect(await w.ads.next()).toBeNull();
    expect(w.log).toEqual(["ask"]);
  });

  it("nor asked for an ad when its consent check says no", async () => {
    const w = world({ start: false });
    expect(await w.ads.next()).toBeNull();
    expect(w.log).toEqual(["ask", "sdk", "start"]);
  });

  it("starts once, and stops at the website's own limit", async () => {
    const w = world();
    const got = [];
    for (let i = 0; i < SESSION_BUDGET + 3; i++) got.push(await w.ads.next());
    expect(got.filter(Boolean)).toHaveLength(AD_SESSION_BUDGET);
    expect(w.log.filter((l) => l === "start")).toHaveLength(1);
  });

  it("an ad that does not come is nothing, costs nothing, and can be asked for again", async () => {
    let fail = true;
    const w = world({ load: async () => { if (fail) throw new Error("no fill"); return "ad"; } });
    for (let i = 0; i < SESSION_BUDGET + 1; i++) expect(await w.ads.next()).toBeNull();
    fail = false;
    expect(await w.ads.next()).toBe("ad");
  });
});

describe("where they go", () => {
  const ids = Array.from({ length: 30 }, (_, i) => `p${i}`);
  it("the website's places, named by the post they sit above, clear of Shots", () => {
    expect(adPlaces(ids, [])).toEqual([{ slot: 5, above: "p5" }, { slot: 13, above: "p13" }, { slot: 21, above: "p21" }, { slot: 29, above: "p29" }]);
    for (const { slot } of adPlaces(ids, [5, 13])) expect([4, 5, 6, 12, 13, 14]).not.toContain(slot);
    expect(adPlaces(ids.slice(0, 7), [])).toEqual([]);
  });

  it("asked for when near, and never for a place on screen or above it", () => {
    const places = adPlaces(ids, []);
    const none = new Set<string>();
    expect(nextPlace([{ slot: 20, above: "p20" }], 20 - LEAD - 2, none)).toBeNull();
    expect(nextPlace([{ slot: 20, above: "p20" }], 20 - LEAD - 1, none)).toBe("p20");
    expect(nextPlace(places, 0, none)).toBe("p5");
    expect(nextPlace(places, 0, new Set(["p5"]))).toBeNull();
    // Already looking at 4 with 5 about to show: too late for p5.
    expect(nextPlace([{ slot: 5, above: "p5" }], 4, none)).toBeNull();
  });

  it("an ad is a row of its own in the list, above its post", () => {
    const posts = ids.slice(0, 8).map((id) => ({ id, user_id: "u" }));
    const items = mixFeed(posts, [], [{ slot: 5, id: "p5" }]);
    expect(items.map((i) => i.kind).join(" ")).toBe("post post post post post ad post post post");
  });
});

describe("the rules around it", () => {
  it("Android only, and only once the flag is passed", () => {
    expect(featureHere("ads.app", "android", { flags: { admob: true } }).state).toBe("full");
    expect(featureHere("ads.app", "android").state).toBe("unavailable");
    expect(featureHere("ads.app", "ios", { flags: { admob: true } }).state).toBe("unavailable");
  });
  it("no session, no question; and a refusal is a no", async () => {
    let sent = 0;
    const say = (ok: boolean, body: unknown) => async () => (sent++, { ok, json: async () => body });
    expect(await askUnit(say(true, { unit: "U" }), "u", null)).toBeNull();
    expect(sent).toBe(0);
    expect(await askUnit(say(false, { unit: "U" }), "u", "t")).toBeNull();
    expect(await askUnit(say(true, { unit: null }), "u", "t")).toBeNull();
    expect(await askUnit(say(true, { unit: "U" }), "u", "t")).toBe("U");
  });
});

// ── the hook and Google's half, run ─────────────────────────────────────────

const google = vi.hoisted(() => ({ log: [] as string[], privacy: "NOT_REQUIRED", can: true, there: true }));
vi.mock("react-native", () => ({ Platform: { OS: "android" }, TurboModuleRegistry: { get: () => (google.there ? {} : null) } }));
vi.mock("react-native-google-mobile-ads", () => ({
  default: () => ({
    setRequestConfiguration: async (c: object) => void google.log.push(`config ${JSON.stringify(c)}`),
    initialize: async () => void google.log.push("initialize"),
  }),
  MaxAdContentRating: { T: "T" },
  AdsConsentPrivacyOptionsRequirementStatus: { REQUIRED: "REQUIRED" },
  AdsConsent: { gatherConsent: async () => (google.log.push("consent"), { canRequestAds: google.can, privacyOptionsRequirementStatus: google.privacy }) },
  NativeAd: { createForAdRequest: async (u: string, o: object) => (google.log.push(`request ${u} ${JSON.stringify(o)}`), { destroy: () => google.log.push("destroy") }) },
  NativeAdView: "v", NativeAsset: "a", NativeAssetType: {}, NativeMediaView: "m",
}));

describe("Google's half", () => {
  beforeEach(() => Object.assign(google, { log: [], privacy: "NOT_REQUIRED", can: true, there: true }));
  const sdk = async () => (await import("../apps/mobile/src/ads/sdk")).adSdk();

  it("is not loaded into an app that lacks it", async () => {
    google.there = false;
    expect(await sdk()).toBeNull();
  });
  it("asks for consent, sets a teen-safe rating, starts, and never personalises", async () => {
    const s = (await sdk())!;
    expect(await s.start()).toBe(true);
    await s.load("U");
    expect(google.log).toEqual(["consent", 'config {"maxAdContentRating":"T"}', "initialize", 'request U {"requestNonPersonalizedAdsOnly":true,"startVideoMuted":true}']);
  });
  it("does not start without consent, or where a settings row is owed", async () => {
    google.can = false;
    expect(await (await sdk())!.start()).toBe(false);
    Object.assign(google, { can: true, privacy: "REQUIRED" });
    expect(await (await sdk())!.start()).toBe(false);
    expect(google.log).toEqual(["consent", "consent"]);
  });
});
