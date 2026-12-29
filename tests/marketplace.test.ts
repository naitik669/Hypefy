// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync, existsSync } from "node:fs";
import {
  MARKET_TABS,
  buildItems,
  firstPick,
  inTab,
  marketTab,
  NOTHING_WORN,
  blockedReason,
  isOwned,
  isWorn,
  itemAction,
  searchItems,
  standing,
  wornColumn,
  type Worn,
} from "@/lib/marketplace";

/**
 * The Marketplace, "Try it on": every tab holds exactly its things, tapping
 * one puts it on the picture of you and saves nothing, the one button does
 * what the item's own rule says, and the Android app sells nothing.
 */

/**
 * Frames that stand in for uploads.
 *
 * Only Bolt is drawn in code now, so the shelves need something else to
 * sort, own and wear. These are the ten that 0138 retired, which keeps the
 * suite's expectations about counts and prices intact while sending every
 * one of them through buildItems' second argument — the same path a real
 * uploaded frame takes to reach a shelf.
 */
const UPLOADED = [
  { id: "deco-halo", label: "Halo", tier: "premium" as const },
  { id: "deco-sparkle", label: "Sparkle", tier: "premium" as const },
  { id: "deco-flames", label: "Flames", tier: "shop" as const },
  { id: "deco-crown", label: "Crown", tier: "shop" as const },
  { id: "deco-hearts", label: "Hearts", tier: "shop" as const },
  { id: "deco-holo", label: "Holo foil", tier: "shop" as const },
  { id: "deco-8bit", label: "8-bit", tier: "shop" as const },
  { id: "deco-petals", label: "Petals", tier: "premium" as const },
  { id: "deco-hypestar", label: "Hype star", tier: "premium" as const },
  { id: "deco-gilded", label: "Gilded", tier: "shop" as const },
];

const PRICES = {
  "deco-flames": 4900, "deco-crown": 4900, "deco-hearts": 4900,
  "theme-arcade": 7900, "theme-candy": 7900,
  "bubble-kawaii": 5900, "bubble-pixel": 5900, "bubble-gold": 5900,
};

describe("what the Marketplace lists", () => {
  const items = buildItems(PRICES, UPLOADED);

  it("doesn't list free chat themes", () => {
    expect(items.some((i) => i.id === "theme-lime")).toBe(false);
  });

  it("puts every item in exactly one tab", () => {
    for (const i of items) {
      expect(MARKET_TABS.filter((t) => inTab(items, t).includes(i)), i.id).toHaveLength(1);
    }
    expect(inTab(items, marketTab("bubbles")!)).toHaveLength(17);
  });

  it("finds a thing by its name, whatever kind it is", () => {
    expect(searchItems(items, " CROWN ").map((i) => i.id)).toEqual(["deco-crown"]);
    expect(searchItems(items, "zzzz")).toEqual([]);
  });

  it("knows what's yours", () => {
    const crown = items.find((i) => i.id === "deco-crown")!;
    const halo = items.find((i) => i.id === "deco-halo")!;
    expect(isOwned(crown, ["deco-crown"], false)).toBe(true);
    expect(isOwned(halo, [], false)).toBe(false);
    expect(isOwned(halo, [], true)).toBe(true);
    // Premium includes the Shop: a Premium member has the crown without buying it,
    // and without Premium only a purchase unlocks it.
    expect(isOwned(crown, [], true)).toBe(true);
    expect(isOwned(crown, [], false)).toBe(false);
  });
});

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
const wide = vi.hoisted(() => ({ value: false }));
vi.mock("@/lib/wide-shots", () => ({ useWideShots: () => wide.value }));
const bought = vi.hoisted(() => ({ ids: [] as string[] }));
vi.mock("@/lib/billing/checkout", () => ({
  buyItem: async (id: string) => {
    bought.ids.push(id);
    return { ok: true };
  },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push() {}, refresh() {} }) }));
vi.mock("@/components/ui/ToastProvider", () => ({ useToast: () => () => {} }));
/** Every change to what you wear, as [patch, your id]. */
const updates = vi.hoisted(() => ({ calls: [] as [Record<string, unknown>, string][], fail: false }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    from: () => ({
      update: (patch: Record<string, unknown>) => ({
        eq: async (_col: string, id: string) => {
          updates.calls.push([patch, id]);
          return { error: updates.fail ? { message: "nope" } : null };
        },
      }),
    }),
  }),
}));

const ME = { name: "Naitik Kushwaha", username: "naitik", avatarUrl: null, hue: 150, bannerUrl: null, isPremium: false };

describe("the Marketplace's tabs", () => {
  const items = buildItems(PRICES, UPLOADED);

  it("has an address for every tab, the old ones included, and none for anything else", () => {
    // Chat themes are not among them: one belongs to a conversation, and is
    // picked inside it. See ChatThemePicker.
    expect(MARKET_TABS.map((t) => t.slug)).toEqual(["nameplates", "bubbles", "names", "glows", "frames"]);
    expect(marketTab("themes")).toBeUndefined();
  });

  it("opens on what you wear, then the showcase, then the first thing there is", () => {
    const plates = marketTab("nameplates")!;
    expect(firstPick(items, plates, { ...NOTHING_WORN, nameplate: "plate-aurora" })?.id).toBe("plate-aurora");
    expect(firstPick(items, plates, NOTHING_WORN)?.id).toBe("plate-city");
    expect(firstPick(items, { ...plates, showcase: "plate-retired" }, NOTHING_WORN)?.id).toBe(inTab(items, plates)[0].id);
  });

  it("says how a thing stands with you, on its tile and beside the button", () => {
    const crown = items.find((i) => i.id === "deco-crown")!;
    const halo = items.find((i) => i.id === "deco-halo")!;
    const price = (p: number) => `Rs ${p / 100}`;
    const say = (i: typeof crown, ctx: Partial<Parameters<typeof itemAction>[1]>) =>
      standing(i, itemAction(i, { owned: false, native: false, ...ctx }), price);
    expect(say(crown, {})).toEqual({ word: "Rs 49", line: "Frame, yours to keep" });
    expect(say(crown, { owned: true })).toEqual({ word: "Owned", line: "Frame, already yours" });
    expect(say(crown, { owned: true, worn: true })).toEqual({ word: "Equipped", line: "Frame, on you now" });
    expect(say({ ...crown, tier: "free" }, { owned: true }).word).toBe("Free");
    expect(say(halo, {})).toEqual({ word: "Premium", line: "Comes with Premium" });
    expect(say(crown, { native: true })).toEqual({ word: "Rs 49", line: "Not available in the app" });
    expect(say({ ...crown, pricePaise: undefined }, {})).toEqual({ word: "Soon", line: "Coming soon" });
  });
});

describe("what the button on an item does", () => {
  const items = buildItems(PRICES, UPLOADED);
  const crown = items.find((i) => i.id === "deco-crown")!;
  const halo = items.find((i) => i.id === "deco-halo")!;

  it("wears what is yours right there, and takes off what is on", () => {
    expect(itemAction(crown, { owned: true, native: false })).toEqual({ kind: "wear", column: "avatar_decoration" });
    expect(itemAction(crown, { owned: true, native: false, worn: true })).toEqual({ kind: "wearing", column: "avatar_decoration" });
  });

  it("does not stock chat themes at all", () => {
    expect(items.some((i) => i.id.startsWith("theme-"))).toBe(false);
  });

  it("knows which of the four things each item is", () => {
    const by = (id: string) => items.find((i) => i.id === id)!;
    expect(wornColumn(by("deco-crown"))).toBe("avatar_decoration");
    expect(wornColumn(by("font-script"))).toBe("name_font");
    // A glow is a name item too, worn separately from the face.
    expect(wornColumn(by("glow-lime"))).toBe("name_glow");
    expect(wornColumn(by("bubble-sunset"))).toBe("bubble_style");
    expect(wornColumn(by("plate-aurora"))).toBe("nameplate");
    expect(isWorn(crown, { ...NOTHING_WORN, avatar_decoration: "deco-crown" })).toBe(true);
    expect(isWorn(crown, { ...NOTHING_WORN, avatar_decoration: "deco-halo" })).toBe(false);
  });

  it("sends a Premium item you lack to Premium, in the app too", () => {
    expect(itemAction(halo, { owned: false, native: false })).toEqual({ kind: "premium", href: "/premium" });
    expect(itemAction(halo, { owned: false, native: true })).toEqual({ kind: "premium", href: "/premium" });
  });

  it("sells a priced item on the web, and never inside the Android app", () => {
    expect(itemAction(crown, { owned: false, native: false })).toEqual({ kind: "buy", pricePaise: 4900 });
    expect(itemAction(crown, { owned: false, native: true })).toEqual({ kind: "blocked", why: "app" });
  });

  it("offers no Buy where there is no way to pay", () => {
    expect(itemAction(crown, { owned: false, native: false, configured: false })).toEqual({ kind: "blocked", why: "soon" });
    // What is already yours is still yours to wear.
    expect(itemAction(crown, { owned: true, native: false, configured: false }).kind).toBe("wear");
  });

  it("says why, without pointing anyone in the app at a purchase somewhere else", () => {
    expect(blockedReason("app")).toBe("Not available in the app");
    expect(blockedReason("soon")).toBe("Coming soon");
    // Both stores refuse an app that sends people to buy outside their billing.
    for (const f of ["MarketBrowse.tsx", "LookStage.tsx", "PremiumPlans.tsx"]) {
      const src = readFileSync(`src/components/billing/${f}`, "utf8");
      expect(src, f).not.toMatch(/on the website/i);
      expect(src, f).not.toContain("Payments are coming soon");
    }
  });

  it("and the rule reaches the second client, which it did not", () => {
    /*
     * **A real gap, found by reading rather than by a failure.** The three
     * assertions above are about three WEB components. The Expo app was
     * written months later and its Profile tab said "the marketplace
     * browses here; buying stays on the web" — the exact copy the website
     * had deliberately removed, in the one client that is actually
     * submitted to a store.
     *
     * Nothing could have caught it: the check named the files it knew
     * about. A rule that is a store-policy position has to be stated over
     * every client, not over the files that existed when it was written.
     */
    const mobile = [
      "apps/mobile/app/(tabs)/profile.tsx",
      "apps/mobile/src/Placeholder.tsx",
    ].filter((p) => existsSync(p));
    expect(mobile.length, "the phone's profile screen has moved").toBeGreaterThan(0);
    for (const p of mobile) {
      const src = readFileSync(p, "utf8")
        // The explanation of the rule lives beside the code it governs, and
        // would otherwise break the rule's own assertion — the comment trap,
        // which this repository has now hit nine times.
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/^\s*\/\/.*$/gm, "");
      expect(src, p).not.toMatch(/buying stays on the web/i);
      expect(src, p).not.toMatch(/on the website/i);
      expect(src, p).not.toMatch(/buy (it )?on the web/i);
    }
  });

  it("and forbids an outbound link, not merely the word for one", () => {
    /*
     * The scope error, in the assertions above. They forbid specific COPY.
     * A "Claim" button whose href is https://app.hypefy.chat/marketplace
     * contains none of those words and passes every one of them — while
     * being the thing the policy is actually about, and while taking on
     * Play's service fee and its October 2026 transaction-reporting
     * obligation, neither of which anybody would notice had begun.
     *
     * So: no link to this product's own site anywhere in the billing UI.
     * Relative links are fine — they stay inside whichever client is
     * rendering them.
     */
    const SITE = /https?:\/\/(?:[\w-]+\.)*hypefy\.chat/i;
    for (const f of ["MarketBrowse.tsx", "LookStage.tsx", "PremiumPlans.tsx"]) {
      const src = readFileSync(`src/components/billing/${f}`, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/^\s*\/\/.*$/gm, "");
      expect(src, `${f} links out to a purchase`).not.toMatch(SITE);
      // `window.open` and a native browser plugin are the other two ways
      // out, and neither reads as a link in a review of the diff.
      expect(src, `${f} opens an external window`).not.toMatch(/window\.open|Browser\.open/);
    }
  });

  it("does not sell something with no price set", () => {
    const unpriced = { ...crown, pricePaise: undefined };
    expect(itemAction(unpriced, { owned: false, native: false })).toEqual({ kind: "blocked", why: "soon" });
  });
});

describe("the Marketplace page", () => {
  let root: Root;
  let host: HTMLDivElement;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    native.value = false;
    wide.value = false;
    updates.calls.length = 0;
    updates.fail = false;
    bought.ids.length = 0;
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
  });

  async function open(start: string, owned: string[] = [], worn: Partial<Worn> = {}, isPremium = false) {
    const { MarketBrowse } = await import("@/components/billing/MarketBrowse");
    await act(async () =>
      root.render(
        createElement(MarketBrowse, {
          items: buildItems(PRICES, UPLOADED), start, configured: true, isPremium, owned,
          me: ME, verified: false, userId: "me", worn: { ...NOTHING_WORN, ...worn },
        }),
      ),
    );
  }
  const click = (el: Element) => act(async () => void (el as HTMLElement).click());
  const tiles = () => [...host.querySelectorAll("li button")];
  const tile = (name: string) => tiles().find((b) => b.textContent?.includes(name))!;
  const tabButton = (slug: string) => host.querySelector(`[data-tab="${slug}"]`)!;
  const bar = () => host.querySelector("[data-market-buy]")!;
  const main = () => bar().querySelector("button, a")!;
  const name = () => host.querySelector<HTMLElement>("[data-wall-name]")!;
  const bubble = () => host.querySelector<HTMLElement>("[data-wall-bubble]")!;
  const picture = () => host.querySelector('section[aria-label="You, trying it on"]')!;

  it("opens with one tab chosen, showing only its things", async () => {
    await open("frames");
    expect(tabButton("frames").getAttribute("aria-pressed")).toBe("true");
    expect(host.querySelectorAll('[data-tab][aria-pressed="true"]')).toHaveLength(1);
    expect(tiles()).toHaveLength(11);
    await click(tabButton("bubbles"));
    expect(tiles()).toHaveLength(17);
    expect(host.textContent).not.toContain("Crown");
  });

  it("puts a thing on the picture when it is tapped, and saves nothing", async () => {
    await open("names");
    await click(tile("Block"));
    expect(name().style.fontFamily).toContain("--font-name-block");
    expect(tile("Block").getAttribute("aria-pressed")).toBe("true");
    expect(host.querySelectorAll('li [aria-pressed="true"]')).toHaveLength(1);
    expect(bar().textContent).toContain("Block");
    expect(updates.calls).toEqual([]);
    expect(bought.ids).toEqual([]);
  });

  it("keeps what you tried on as you move between tabs", async () => {
    await open("names");
    await click(tile("Block"));
    const plain = name().style.textShadow;
    await click(tabButton("glows"));
    await click(tile("Ice"));
    expect(name().style.textShadow).not.toBe(plain);
    expect(name().style.fontFamily).toContain("--font-name-block");
    await click(tabButton("bubbles"));
    const before = bubble().className + bubble().getAttribute("style");
    await click(tile("Gold"));
    expect(bubble().className + bubble().getAttribute("style")).not.toBe(before);
    const html = picture().innerHTML;
    await click(tabButton("nameplates"));
    await click(tile("Aurora"));
    expect(picture().innerHTML).not.toBe(html);
  });

  it("frames your photo, and wears the star only if you have it", async () => {
    await open("nameplates");
    const photo = () => picture().innerHTML;
    const bare = photo();
    expect(picture().querySelectorAll("svg.h-5.w-5")).toHaveLength(0);
    // With no style chosen, the plain bubble every chat starts with.
    expect(bubble().className).toContain("bg-accent ");
    await click(tabButton("frames"));
    await click(tile("Bolt"));
    expect(photo()).not.toBe(bare);

    const { LookStage } = await import("@/components/billing/LookStage");
    const look = { frame: null, font: null, glow: null, plate: null, bubble: null };
    await act(async () => root.render(createElement(LookStage, { me: ME, look, wide: false, label: "x", verified: true })));
    expect(host.querySelectorAll("svg.h-5.w-5")).toHaveLength(1);
  });

  it("shows what you wear to begin with", async () => {
    await open("frames", [], { name_font: "font-block" });
    expect(name().style.fontFamily).toContain("--font-name-block");
  });

  it("has one button, about the last thing tapped", async () => {
    await open("frames", ["deco-crown"]);
    await click(tile("Flames"));
    expect(main().textContent).toBe("Buy ₹49");
    await click(tile("Halo"));
    expect(main().textContent).toBe("See Premium");
    expect(main().getAttribute("href")).toBe("/premium");
    await click(tile("Crown"));
    expect(tile("Crown").textContent).toContain("Owned");
    expect(main().getAttribute("aria-label")).toBe("Equip Crown");
    expect(bar().querySelectorAll("button, a")).toHaveLength(1);
  });

  it("buys the thing it names, and then offers to equip it", async () => {
    await open("frames");
    await click(tile("Flames"));
    await click(main());
    expect(bought.ids).toEqual(["deco-flames"]);
    expect(tile("Flames").textContent).toContain("Owned");
    expect(main().getAttribute("aria-label")).toBe("Equip Flames");
  });

  it("equips and takes off right there", async () => {
    await open("names", [], { name_font: "font-script" }, true);
    await click(tile("Block"));
    await click(main());
    expect(updates.calls).toEqual([[{ name_font: "font-block" }, "me"]]);
    expect(main().getAttribute("aria-label")).toBe("Block is equipped. Take it off");
    expect(tile("Block").textContent).toContain("Equipped");
    await click(main());
    expect(updates.calls[1]).toEqual([{ name_font: null }, "me"]);
    expect(main().getAttribute("aria-label")).toBe("Equip Block");
    // Off you, so off the picture.
    expect(name().style.fontFamily).not.toContain("--font-name-block");
  });

  it("goes back to how it was if it could not be saved", async () => {
    updates.fail = true;
    await open("frames", ["deco-crown"]);
    await click(tile("Crown"));
    await click(main());
    expect(updates.calls).toHaveLength(1);
    expect(main().getAttribute("aria-label")).toBe("Equip Crown");
    expect(tile("Crown").textContent).toContain("Owned");
  });

  it("draws a thing to do lighter than a thing already done, squircle, and neither in lime", async () => {
    await open("frames", ["deco-crown", "deco-flames"], { avatar_decoration: "deco-crown" });
    const equipped = main().className;
    await click(tile("Flames"));
    const equip = main().className;
    // Follow and Following's rule: filled to act, hollow and grey once it is so.
    expect(equip).toMatch(/(^| )bg-white\/\[/);
    expect(equipped).toContain("bg-transparent");
    expect(equipped).toContain("text-muted");
    for (const c of [equip, equipped]) expect(c).toMatch(/(^| )rounded-2xl( |$)/);
    for (const el of host.querySelectorAll("button, a")) expect(el.className).not.toMatch(/(bg|text)-accent/);
  });

  it("sells nothing where the stores forbid it, but still tries everything on", async () => {
    // `native.value` drives which environment the registry is resolved
    // against, rather than what isNative() returns.
    native.value = true;
    await open("names");
    await click(tabButton("frames"));
    await click(tile("Flames"));
    expect(bar().textContent).toContain("Not available in the app");
    expect(bar().querySelector("button, a")).toBeNull();
    expect(host.textContent).not.toMatch(/website/i);
    expect(tile("Flames").getAttribute("aria-pressed")).toBe("true");
  });

  it("on a phone, scrolls the things and holds you and the button still", async () => {
    await open("frames");
    expect(host.querySelector("[data-desktop-wide]")).toBeNull();
    // The page's own bar has the title here; two would be one too many.
    expect(host.querySelector("h1")).toBeNull();
    const scroller = host.querySelector("ul")!.parentElement!;
    expect(scroller.className).toContain("overflow-y-auto");
    expect(scroller.contains(bar())).toBe(false);
    expect(scroller.contains(picture())).toBe(false);
    expect(host.querySelector("ul")!.className).toContain("grid-cols-2");
  });

  it("on a desktop, stands you beside the things, with a search over every kind", async () => {
    wide.value = true;
    await open("nameplates");
    expect(host.querySelector("[data-desktop-wide]")).not.toBeNull();
    expect(host.querySelector("h1")?.textContent).toBe("Marketplace");
    expect(host.querySelector("ul")!.className).toContain("grid-cols-3");
    const box = host.querySelector('input[aria-label="Search the marketplace"]') as HTMLInputElement;
    const type = (text: string) =>
      act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(box, text);
        box.dispatchEvent(new Event("input", { bubbles: true }));
      });
    await type("crown");
    expect(tiles()).toEqual([tile("Crown")]);
    expect(host.querySelector('[data-tab][aria-pressed="true"]')).toBeNull();
    await type("zzzz");
    expect(host.textContent).toContain("Nothing matches");
    // A tab is the way out of a search.
    await click(tabButton("frames"));
    expect(tiles()).toHaveLength(11);
    expect(box.value).toBe("");
  });

  it("puts the page's own bar away while the desktop draws its heading", () => {
    // A stylesheet and a server page: neither runs here, so both are read,
    // comments stripped, and the rule and its hook are checked as a pair.
    const bare = (f: string) => readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const rule = /:root:has\(\[data-desktop-wide\]\) \[data-market-bar\] \{\s*display: none;\s*\}/g;
    expect(bare("src/app/globals.css").match(rule)).toHaveLength(1);
    expect(bare("src/app/(app)/marketplace/screen.tsx")).toMatch(
      /<div data-market-bar className="contents">\s*<PageHeader title="Marketplace" showBack \/>\s*<\/div>/,
    );
  });
});
