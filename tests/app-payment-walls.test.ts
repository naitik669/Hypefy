// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearToast, currentToast } from "../apps/mobile/src/ui/toast";
import { button, phone } from "./helpers/phone-screen";

/**
 * The payment walls in the Android app, and every way into them: the real
 * screens over the real purchase decisions, with Google Play, our server and
 * our database played by the test. No wall has met a real Google Play.
 *
 * Google's prices here are deliberately not the website's ₹99 and ₹125, so a
 * screen quoting ours is caught.
 */
type Sub = Record<string, unknown> & { plan: string; status: string; provider: string };
const live = vi.hoisted(() => ({
  build: true,
  selling: true,
  offline: false,
  trial: true,
  lists: ["hypefy_verified", "hypefy_premium"],
  subs: [] as unknown[],
  subsFail: false,
  owned: [] as unknown[],
  asked: [] as string[],
  bought: [] as { productId: string; offerToken: string }[],
  refuse: null as string | null,
  opened: [] as string[],
}));

vi.mock("react-native", async () => ({
  ...(await import("./helpers/phone-screen")).reactNative(),
  Linking: { openURL: async (url: string) => void live.opened.push(url) },
}));
vi.mock("expo-router", async () => ({
  ...(await import("./helpers/phone-screen")).expoRouter(),
  Redirect: ({ href }: { href: string }) => createElement("i", null, `sent to ${href}`),
}));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
vi.mock("react-native-svg", () => {
  const none = () => null;
  return Object.fromEntries("default Circle Defs Ellipse G Line LinearGradient Mask Path Pattern RadialGradient Rect Stop".split(" ").map((n) => [n, none]));
});
vi.mock("expo-image", () => ({ Image: () => null }));
vi.mock("lucide-react-native", async () => (await import("./helpers/phone-screen")).icons("X", "ChevronLeft", "ChevronRight"));
vi.mock("../apps/mobile/node_modules/react/index.js", async () => await import("react"));
vi.mock("../apps/mobile/node_modules/react/jsx-runtime.js", () => import("react/jsx-runtime"));
vi.mock("../apps/mobile/node_modules/react/jsx-dev-runtime.js", () => import("react/jsx-dev-runtime"));
vi.mock("../apps/mobile/src/site", () => ({ siteOrigin: () => "https://site" }));
vi.mock("../apps/mobile/src/report", () => ({ reportProblem() {} }));
vi.mock("../apps/mobile/src/cosmetics/hooks", () => ({ useFrameCatalog: () => ({}), useNameFaces: () => true }));

const PRICES: Record<string, string> = { hypefy_verified: "₹111.00", hypefy_premium: "₹222.00" };
vi.mock("../apps/mobile/src/billing/store", () => ({
  playStore: async () =>
    live.build
      ? {
          connect: async () => {
            if (live.offline) throw new Error("offline");
          },
          products: async () =>
            live.lists.map((id) => {
              const paid = { price: PRICES[id], micros: "1", period: "P1M" };
              const base = { offerId: null, basePlanId: "monthly", token: `${id}-base`, phases: [paid] };
              const trial = { offerId: "free-trial", basePlanId: "monthly", token: `${id}-trial`, phases: [{ price: "Free", micros: "0", period: "P5D" }, paid] };
              return { id, offers: id === "hypefy_premium" ? [base, trial] : [base] };
            }),
          owned: async () => live.owned,
          buy: async (r: { productId: string; offerToken: string }) => {
            live.bought.push(r);
            if (live.refuse) throw { code: live.refuse };
            return [{ productId: r.productId, token: "tok", state: "purchased", acknowledged: false }];
          },
        }
      : null,
}));
vi.mock("../apps/mobile/src/supabase", () => {
  const profile = { id: "me", display_name: "Ana Rao", username: "ana", avatar_hue: 10, is_premium: false };
  const from = (table: string) => {
    const answer = async () =>
      table === "subscriptions" ? (live.subsFail ? { data: null, error: { message: "boom" } } : { data: live.subs, error: null }) : { data: [], error: null };
    const q: Record<string, unknown> = { then: (ok: never, bad: never) => answer().then(ok, bad), maybeSingle: async () => ({ data: profile, error: null }) };
    for (const step of ["select", "eq", "order"]) q[step] = () => q;
    return q;
  };
  return {
    supabaseUrl: "",
    supabase: {
      from,
      auth: { getSession: async () => ({ data: { session: { access_token: "jwt", user: { id: "me" } } }, error: null }) },
      rpc: async () => ({ data: live.trial, error: null }),
    },
  };
});

// By names the website's typecheck does not follow: it cannot read the phone's "@/".
const at = async (path: string) => (await import(/* @vite-ignore */ `../apps/mobile/${path}`)) as Record<string, never>;
const Premium = (await at("app/premium/index.tsx")).default;
const Badge = (await at("app/premium/badge.tsx")).default;
const Subscription = (await at("app/settings/subscription.tsx")).default;
const { PremiumRow, GetVerified } = await at("src/billing/entries.tsx");

const Nothing = () => null;
const LATER = new Date(Date.now() + 5 * 86400_000).toISOString();
const sub = (plan: string, provider: string, over: object = {}): Sub => ({
  id: `${plan}-${provider}`, plan, provider, status: "active", trial_ends_at: null, current_period_end: LATER, cancel_at_period_end: false, ...over,
});

let host: HTMLDivElement;
let root: Root;
const show = (screen: unknown) => act(async () => { root.render(createElement(screen as never)); for (let i = 0; i < 40; i++) await Promise.resolve(); });
const press = (name: string) => act(async () => { button(host, name).click(); for (let i = 0; i < 40; i++) await Promise.resolve(); });
const words = () => host.textContent ?? "";
const has = (name: string) => [...host.querySelectorAll("button")].some((b) => b.getAttribute("aria-label") === name || b.textContent === name);

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Object.assign(live, {
    build: true, selling: true, offline: false, trial: true, lists: ["hypefy_verified", "hypefy_premium"], subs: [], subsFail: false, owned: [], asked: [], bought: [], refuse: null, opened: [],
  });
  vi.stubGlobal("fetch", async (url: string) => {
    live.asked.push(url);
    if (url.endsWith("/confirm")) {
      const plan = live.bought.at(-1)?.productId === "hypefy_verified" ? "verified" : "premium";
      live.subs = [sub(plan, "google")];
      return { ok: true, status: 200, json: async () => ({ status: "active" }) };
    }
    return { ok: true, status: 200, json: async () => ({ selling: live.selling }) };
  });
  phone.reset();
  clearToast();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  clearToast();
  vi.unstubAllGlobals();
});

describe("while plans are not sold in this app, nothing hints at them", () => {
  for (const [why, off] of [["our switch is off", { selling: false }], ["the installed app has no Google Play in it", { build: false }]] as const) {
    it(`no way in, and the walls themselves turn you away, when ${why}`, async () => {
      Object.assign(live, off);
      for (const entry of [PremiumRow, GetVerified]) {
        await show(entry);
        expect(words()).toBe("");
      }
      for (const wall of [Premium, Badge]) {
        await show(wall);
        expect(words()).toBe("sent to /home");
      }
      await show(Subscription);
      expect(words()).toBe("SubscriptionNo plan yet");
    });
  }

  it("a build without Google Play does not even ask our server", async () => {
    live.build = false;
    await show(PremiumRow);
    expect(live.asked).toEqual([]);
  });

  it("nor is there a way in while Google cannot be reached, but the wall says so and asks again", async () => {
    live.offline = true;
    for (const entry of [PremiumRow, GetVerified]) {
      await show(entry);
      expect(words()).toBe("");
    }
    await show(Premium);
    expect(words()).toContain("Couldn’t reach Google Play");
    live.offline = false;
    await press("Try again");
    expect(words()).toContain("Try Premium on");
  });
});

describe("the Premium wall", () => {
  it("quotes Google's price and trial above the button, never the website's", async () => {
    await show(Premium);
    expect(words()).toContain("5 days free, then ₹222.00 a month.");
    expect(words()).toContain("in Settings, under Subscription");
    expect(words()).not.toMatch(/₹125|₹99|7 days|7-day/);
    expect(words().indexOf("₹222.00")).toBeLessThan(words().indexOf("Start 5-day free trial"));
  });

  it("offers no trial to someone who has had theirs", async () => {
    live.trial = false;
    await show(Premium);
    expect(words()).toContain("₹222.00 a month.");
    expect(words()).not.toMatch(/free/i);
    await press("Get Premium");
    expect(live.bought[0].offerToken).toBe("hypefy_premium-base");
  });

  it("is a mirror of your own profile, and each tab has its choices", async () => {
    await show(Premium);
    expect(words()).toContain("@ana");
    for (const [tab, choice] of [["Glow", "Ice"], ["Nameplate", "Aurora"], ["Bubble", "Pond"], ["Font", "Script"]]) {
      expect(has(choice) && tab !== "Font").toBe(false);
      await press(tab);
      expect(has(choice)).toBe(true);
    }
  });

  it("buys the trial, says so, and leaves you where you can stop it", async () => {
    await show(Premium);
    await press("Start 5-day free trial");
    expect(live.bought).toHaveLength(1);
    expect(live.bought[0]).toMatchObject({ productId: "hypefy_premium", offerToken: "hypefy_premium-trial" });
    expect(currentToast()?.text).toBe("Welcome to Premium");
    expect(phone.went).toEqual([["replace", "/settings/subscription"]]);
  });

  it("closing Google's sheet says nothing; a failure is said, and neither moves you", async () => {
    await show(Premium);
    live.refuse = "user-cancelled";
    await press("Start 5-day free trial");
    expect([currentToast(), phone.went]).toEqual([null, []]);
    live.refuse = "network-error";
    await press("Start 5-day free trial");
    expect(currentToast()?.text).toContain("You haven't been charged");
    expect(phone.went).toEqual([]);
  });

  it("does not sell to someone who has it, however they got it", async () => {
    for (const provider of ["google", "razorpay", "manual"]) {
      live.subs = [sub("premium", provider)];
      await show(Nothing);
      await show(Premium);
      expect(words()).toContain("You’re Premium");
      expect(words()).not.toMatch(/a month|Get Premium|free trial|Just the badge/);
    }
    await press("You’re Premium. Manage plan");
    expect(phone.went).toEqual([["push", "/settings/subscription"]]);
  });
});

describe("the badge wall", () => {
  it("quotes Google's price for both plans, and says what the badge is not", async () => {
    await show(Badge);
    expect(words()).toContain("₹111.00 a month.");
    expect(words()).toContain("Premium has the badge too, for ₹222.00 a month");
    expect(words()).toContain("It is not an identity check.");
    expect(words()).not.toMatch(/₹125|₹99/);
  });

  it("buys the badge", async () => {
    await show(Badge);
    await press("Get the badge");
    expect(live.bought[0].productId).toBe("hypefy_verified");
    expect(currentToast()?.text).toBe("You're verified");
  });

  it("leaves Premium out when Google does not list it", async () => {
    live.lists = ["hypefy_verified"];
    await show(Badge);
    expect(has("Get the badge")).toBe(true);
    expect(words()).not.toContain("Premium");
  });

  it("does not sell to someone on Premium, whose plan includes it", async () => {
    live.subs = [sub("premium", "google")];
    await show(Badge);
    expect(words()).toContain("You have the badge");
    expect(has("Get the badge")).toBe(false);
  });
});

describe("Restore, on both walls", () => {
  for (const [name, wall] of [["Premium", Premium], ["badge", Badge]] as const) {
    it(`finds a plan this Google account pays for, from the ${name} wall`, async () => {
      await show(wall);
      await press("Restore");
      expect(currentToast()?.text).toBe("No plan found on this Google account.");
      live.owned = [{ productId: "hypefy_premium", token: "old", state: "purchased", acknowledged: true }];
      await press("Restore");
      expect(currentToast()?.text).toBe("Your plan is on");
      expect(words()).toContain("Manage plan");
    });
  }
});

describe("the ways in", () => {
  it("Settings offers Premium with Google's trial, and nothing free to someone who has had it", async () => {
    await show(PremiumRow);
    expect(words()).toBe("Get Hypefy PremiumBadge, name styles, chat themes · 5 days free");
    await press("Get Hypefy Premium. Badge, name styles, chat themes · 5 days free");
    expect(phone.went).toEqual([["push", "/premium"]]);
    live.trial = false;
    await show(Nothing);
    await show(PremiumRow);
    expect(words()).toBe("Get Hypefy PremiumBadge, name styles, chat themes");
  });

  it("and becomes the way to your plan, as soon as you come back from buying it", async () => {
    await show(PremiumRow);
    act(() => phone.setFocused(false));
    live.subs = [sub("verified", "google")];
    await act(async () => { phone.setFocused(true); for (let i = 0; i < 40; i++) await Promise.resolve(); });
    expect(words()).toBe("VerifiedManage your plan");
    await press("Verified. Manage your plan");
    expect(phone.went).toEqual([["push", "/settings/subscription"]]);
  });

  it("your profile offers the badge until you have a plan", async () => {
    await show(GetVerified);
    await press("Get verified");
    expect(phone.went).toEqual([["push", "/premium/badge"]]);
    live.subs = [sub("premium", "manual")];
    await show(Nothing);
    await show(GetVerified);
    expect(words()).toBe("");
  });
});

describe("Subscription", () => {
  it("sends a Google plan to Google, and quotes no price for any plan", async () => {
    live.subs = [sub("premium", "google"), sub("verified", "razorpay")];
    await show(Subscription);
    expect(words()).toContain("Billed by Google Play");
    expect(words()).toContain("Bought on the website. Manage it there.");
    expect(words()).not.toContain("₹");
    expect(host.querySelectorAll("button")).toHaveLength(2); // Back, and one Manage
    await press("Manage in Google Play");
    expect(live.opened).toEqual(["https://play.google.com/store/account/subscriptions?sku=hypefy_premium&package=chat.hypefy.app"]);
  });

  it("says who gave you a plan nobody paid for", async () => {
    live.subs = [sub("premium", "manual")];
    await show(Subscription);
    expect(words()).toContain("Granted by Hypefy");
    expect(has("Manage in Google Play")).toBe(false);
  });

  it("leaves out a plan that has ended", async () => {
    live.subs = [sub("premium", "google", { status: "expired" })];
    await show(Subscription);
    expect(words()).toContain("No plan yet");
    expect(words()).toContain("Premium starts with a 5-day free trial.");
  });

  it("never tells someone who may be paying that they have no plan", async () => {
    live.subsFail = true;
    await show(Subscription);
    expect(words()).toContain("Couldn’t load your plan");
    expect(words()).not.toContain("No plan yet");
    live.subsFail = false;
    live.subs = [sub("premium", "google")];
    await press("Try again");
    expect(words()).toContain("Hypefy Premium");
  });
});

describe("where the ways in are", () => {
  // Read, not run: both screens stand on far more than this file plays.
  const code = (path: string) =>
    readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((l) => !/^\s*(import|\/\/)/.test(l)).join("\n");
  it("above General in Settings, as on the website", () => {
    expect(code("apps/mobile/app/settings/index.tsx")).toMatch(/<PremiumRow \/>\s*<SettingsCard title="General">/);
    expect(code("src/app/(app)/settings/page.tsx")).toMatch(/<PremiumSettingsRow \/>\s*<SettingsCard title="General">/);
  });
  it("on your own profile only, and only without the badge", () => {
    expect(code("apps/mobile/app/u/[username].tsx").match(/.*<GetVerified \/>.*/g)).toEqual([
      "                {view.isOwn && !p.is_verified && <GetVerified />}",
    ]);
  });
});
