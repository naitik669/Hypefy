// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { formatInr, isLive, mapRazorpayStatus, PLANS } from "@/lib/billing/plans";
import { hmacValid, orderSignatureValid, periodEnd, subscriptionSignatureValid } from "@/lib/billing/razorpay";
import { planStatusLine, type SubRow } from "@/components/billing/SubscriptionList";
import { WALL_START, WALL_STYLES } from "@hypefy/core/billing/wall";
import { NAME_FONTS, NAME_GLOWS } from "@/lib/cosmetics";
import { NAMEPLATES } from "@/lib/nameplates";
import { BUBBLE_STYLES } from "@/lib/bubble-styles";

/**
 * Paid plans: prices shown are prices charged, Razorpay's states read the
 * way the database reads them, forged payments are refused, and nothing can
 * be bought inside the Android app.
 */

describe("plans", () => {
  it("prices Verified at ₹99 and Premium at ₹125, with the trial on Premium only", () => {
    expect(formatInr(PLANS.verified.pricePaise)).toBe("₹99");
    expect(formatInr(PLANS.premium.pricePaise)).toBe("₹125");
    expect(PLANS.premium.trial).toBe(true);
    expect(PLANS.verified.trial).toBe(false);
    expect(formatInr(4950)).toBe("₹49.50");
  });

  it("reads a mandate with its first charge still ahead as a free trial", () => {
    const now = Date.UTC(2026, 8, 15);
    const later = now / 1000 + 86400 * 30;
    expect(mapRazorpayStatus("authenticated", later, now)).toBe("trialing");
    expect(mapRazorpayStatus("authenticated", now / 1000 - 10, now)).toBe("active");
    expect(mapRazorpayStatus("created", null, now)).toBe("pending");
    expect(mapRazorpayStatus("pending", null, now)).toBe("past_due");
    expect(mapRazorpayStatus("halted", null, now)).toBe("expired");
    expect(mapRazorpayStatus("cancelled", null, now)).toBe("cancelled");
  });

  it("keeps benefits on while trialing, active or retrying — as the database does", () => {
    expect(["trialing", "active", "past_due"].every(isLive)).toBe(true);
    expect(["pending", "cancelled", "expired"].some(isLive)).toBe(false);
  });
});

describe("payment signatures", () => {
  const secret = "test_secret";

  it("accepts Razorpay's HMAC-SHA256 and refuses anything tampered", async () => {
    const { createHmac } = await import("node:crypto");
    const sig = createHmac("sha256", secret).update("pay_1|sub_1").digest("hex");
    expect(subscriptionSignatureValid("pay_1", "sub_1", sig, secret)).toBe(true);
    expect(subscriptionSignatureValid("pay_1", "sub_2", sig, secret)).toBe(false);
    expect(subscriptionSignatureValid("pay_1", "sub_1", sig, "other")).toBe(false);

    const osig = createHmac("sha256", secret).update("order_1|pay_1").digest("hex");
    expect(orderSignatureValid("order_1", "pay_1", osig, secret)).toBe(true);
    // The order is order_id|payment_id — swapped is a different message.
    expect(orderSignatureValid("pay_1", "order_1", osig, secret)).toBe(false);
  });

  it("refuses a missing signature or a missing secret", () => {
    expect(hmacValid("body", null, secret)).toBe(false);
    expect(hmacValid("body", "abc", "")).toBe(false);
    expect(hmacValid("body", "short", secret)).toBe(false);
  });

  it("runs a trial's period to the first charge", () => {
    expect(periodEnd({ id: "s", status: "authenticated", start_at: 1_800_000_000, current_end: null, charge_at: null }))
      .toBe(new Date(1_800_000_000_000).toISOString());
  });
});

describe("the subscription line", () => {
  const base: SubRow = {
    id: "1", plan: "premium", status: "active", provider: "razorpay",
    trial_ends_at: null, current_period_end: "2026-10-15T00:00:00Z", cancel_at_period_end: false,
  };
  it("says when the free trial ends and what comes after", () => {
    const line = planStatusLine(
      { ...base, status: "trialing", trial_ends_at: "2026-10-15T00:00:00Z" },
      Date.UTC(2026, 8, 20),
    );
    expect(line).toContain("Free trial until");
    expect(line).toContain("₹125/month");
  });
  it("says a cancelled plan is yours until the period ends", () => {
    expect(planStatusLine({ ...base, cancel_at_period_end: true })).toContain("yours until");
  });
  it("names a manual grant", () => {
    expect(planStatusLine({ ...base, provider: "manual" })).toBe("Granted by Hypefy");
  });
});

// --- Nothing to buy in the Android app ---------------------------------

const native = vi.hoisted(() => ({ value: false }));
vi.mock("@/lib/native", () => ({ isNative: () => native.value }));
/**
 * The components ask the registry now, not Capacitor. See
 * tests/helpers/feature-seam.ts for why mocking isNative() had stopped
 * meaning anything.
 */
vi.mock("@/lib/use-feature", async () => {
  const { verdictHere } = await import("./helpers/feature-seam");
  return { useFeature: (id: Parameters<typeof verdictHere>[0]) => verdictHere(id, native.value) };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ push() {}, refresh() {} }) }));
const subscribed = vi.hoisted(() => [] as string[]);
vi.mock("@/lib/billing/checkout", () => ({
  subscribe: async (plan: string) => {
    subscribed.push(plan);
    return { ok: false, reason: "dismissed" };
  },
}));
vi.mock("@/components/ui/ToastProvider", () => ({ useToast: () => () => {} }));

describe("the payment walls", () => {
  let root: Root;
  let host: HTMLDivElement;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    native.value = false;
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
  });

  const me = { name: "Maya Rao", username: "maya", avatarUrl: null, hue: 200, bannerUrl: null, isPremium: false };
  type P = { configured: boolean; trialEligible: boolean; hasPremium: boolean; hasVerified: boolean };

  async function premium(props: Partial<P> = {}) {
    const { PremiumPlans } = await import("@/components/billing/PremiumPlans");
    await act(async () =>
      root.render(
        createElement(PremiumPlans, {
          configured: true, trialEligible: true, hasPremium: false, hasVerified: false, me, ...props,
        }),
      ),
    );
    return host.textContent ?? "";
  }
  async function badge(props: Partial<{ configured: boolean; hasBadge: boolean }> = {}) {
    const { BadgeWall } = await import("@/components/billing/BadgeWall");
    await act(async () => root.render(createElement(BadgeWall, { configured: true, hasBadge: false, ...props })));
    return host.textContent ?? "";
  }
  const button = (label: string) =>
    [...host.querySelectorAll("button")].find(
      (b) => b.getAttribute("aria-label") === label || b.textContent?.trim() === label,
    ) as HTMLButtonElement;
  const tap = (label: string) => act(async () => button(label).click());
  const wallName = () => host.querySelector<HTMLElement>("[data-wall-name]")!;
  const wallBubble = () => host.querySelector<HTMLElement>("[data-wall-bubble]")!;

  it("offers the free trial, and says what it becomes", async () => {
    const text = await premium();
    expect(button("Start 7-day free trial")).toBeTruthy();
    expect(text).toContain("7 days free, then ₹125 a month.");
    expect(text).toContain("Renews on its own until you cancel.");
    expect(text).toContain("Cancel before the 7 days end in Settings, under Subscription, and you won’t be charged.");
  });

  it("drops the trial wording once the free trial is used", async () => {
    const text = await premium({ trialEligible: false });
    expect(button("Get Premium")).toBeTruthy();
    expect(text).toContain("₹125 a month. Renews on its own until you cancel, any time in Settings, under Subscription.");
    expect(text).not.toMatch(/free trial|days free/);
  });

  it("puts the price and the renewal before the button, on both walls", async () => {
    // Google Play requires it in the app, and the walls are one design.
    for (const draw of [premium, badge]) {
      await draw();
      const buy = host.querySelector("[data-wall-buy]")!;
      expect(buy.firstElementChild!.textContent).toMatch(/₹\d+ a month\..*Renews/);
      expect(buy.lastElementChild!.tagName).toBe("BUTTON");
    }
  });

  it("shows it on you, and each pick changes what you see", async () => {
    await premium();
    expect(wallName().textContent).toBe("Maya Rao");
    const before = wallName().style.fontFamily;
    await tap("Block");
    expect(wallName().style.fontFamily).not.toBe(before);
    expect(wallName().style.fontFamily).toContain("--font-name-block");
    expect(button("Block").getAttribute("aria-pressed")).toBe("true");
    expect(button("Script").getAttribute("aria-pressed")).toBe("false");

    const glow = wallName().style.textShadow;
    await tap("Glow");
    await tap("Ice");
    expect(wallName().style.textShadow).not.toBe(glow);
    expect(wallName().style.fontFamily, "the font was lost when the glow changed").toContain("--font-name-block");

    await tap("Bubble");
    await tap("Paper");
    expect(wallBubble().style.background).toMatch(/250, 250, 249|#fafaf9/);

    const plate = host.querySelector("section")!.innerHTML;
    await tap("Nameplate");
    await tap("Aurora");
    expect(host.querySelector("section")!.innerHTML).not.toBe(plate);
  });

  it("lets you try only what Premium really gives you", () => {
    const catalogue = { font: NAME_FONTS, glow: NAME_GLOWS, plate: NAMEPLATES, bubble: BUBBLE_STYLES };
    for (const [tab, ids] of Object.entries(WALL_STYLES)) {
      const list = catalogue[tab as keyof typeof catalogue];
      for (const id of ids) {
        expect(list.find((x) => x.id === id)?.tier, `${id} is not a Premium style`).toBe("premium");
      }
      expect(ids as readonly string[]).toContain(WALL_START[tab as keyof typeof WALL_START]);
    }
  });

  it("sells the badge at its own price, and does not call it an identity check", async () => {
    const text = await badge();
    expect(button("Get the badge")).toBeTruthy();
    expect(text).toContain("₹99 a month. Renews on its own until you cancel");
    expect(text).toContain("It shows you have a paid plan. It is not an identity check.");
    expect(text, "the badge plan has no trial").not.toMatch(/free trial|days free/);
    expect(host.querySelector('a[href="/premium"]')!.textContent).toBe("Premium has the badge too, for ₹125 a month");
  });

  it("each wall buys its own plan", async () => {
    subscribed.length = 0;
    await premium();
    await tap("Start 7-day free trial");
    await badge();
    await tap("Get the badge");
    expect(subscribed).toEqual(["premium", "verified"]);
  });

  it("links the Premium wall to the badge, unless you have it", async () => {
    await premium();
    expect(host.querySelector('a[href="/premium/badge"]')!.textContent).toBe("Just the badge");
    await premium({ hasVerified: true });
    expect(host.querySelector('a[href="/premium/badge"]')).toBeNull();
  });

  it("offers no way to pay twice", async () => {
    expect(await premium({ hasPremium: true })).toContain("You’re Premium");
    expect(host.querySelector("[data-wall-buy]")).toBeNull();
    expect(host.querySelector('a[href="/settings/subscription"]')).toBeTruthy();
    expect(await badge({ hasBadge: true })).toContain("You have the badge");
    expect(host.querySelector("[data-wall-buy]")).toBeNull();
  });

  it("offers nothing to buy inside the app", async () => {
    native.value = true;
    for (const draw of [premium, badge]) {
      const text = await draw();
      expect(text).toContain("available in the app yet");
      expect(host.querySelector("[data-wall-buy]")).toBeNull();
      expect(text, "the app may not name the website's price").not.toContain("₹");
      expect(text).not.toContain("Just the badge");
    }
  });

  it("offers nothing to tap when this deployment cannot take a payment", async () => {
    // It used to show the full offer, and answer "coming soon" once tapped.
    for (const draw of [premium, badge]) {
      const text = await draw({ configured: false });
      expect(text).toContain("opens soon");
      expect(host.querySelector("[data-wall-buy]")).toBeNull();
      expect(text).not.toContain("Just the badge");
    }
  });
});
