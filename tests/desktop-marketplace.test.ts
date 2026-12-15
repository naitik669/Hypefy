// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { buildItems, CATEGORY_PAGES, NOTHING_WORN, showcaseOf } from "@/lib/marketplace";

/**
 * The Marketplace front on a desktop (his pick MZ2, 15 Dec): across the
 * width, a featured banner, then a shelf per kind with See all. A search or
 * a chip turns it back into one grid, five across. Phones keep their page.
 */

const wide = vi.hoisted(() => ({ value: false }));
vi.mock("@/lib/wide-shots", () => ({ useWideShots: () => wide.value }));
vi.mock("@/lib/use-feature", () => ({ useFeature: () => ({ state: "available" }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push() {}, refresh() {} }) }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}));
vi.mock("@/components/ui/ToastProvider", () => ({ useToast: () => () => {} }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));
vi.mock("@/components/billing/MarketItemPreview", () => ({
  MarketItemPreview: ({ item }: { item: { id: string } }) => createElement("i", { "data-preview": item.id }),
}));

const PRICES = { "deco-flames": 4900, "bubble-gold": 5900 };
const UPLOADED = [
  { id: "deco-crown", label: "Crown", tier: "shop" as const },
  { id: "deco-flames", label: "Flames", tier: "shop" as const },
];
const ME = { name: "Naitik", username: "naitik", avatarUrl: null, hue: 150 };
const ALL = buildItems(PRICES, UPLOADED);

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

async function render(isWide: boolean, browse = true) {
  wide.value = isWide;
  const { MarketBrowse } = await import("@/components/billing/MarketBrowse");
  await act(async () =>
    root.render(
      createElement(MarketBrowse, {
        items: ALL, columns: 3, browse, configured: true, isPremium: false, owned: [], prices: PRICES,
        me: ME, userId: "me", worn: NOTHING_WORN,
      }),
    ),
  );
}

describe("the Marketplace front on a desktop", () => {
  it("is a shop window: the featured set, then a shelf per kind with See all", async () => {
    await render(true);
    expect(host.querySelector("[data-desktop-wide]")).not.toBeNull();
    const featured = host.querySelector("[data-featured]")!;
    const plates = CATEGORY_PAGES.find((c) => c.slug === "nameplates")!;
    const pick = showcaseOf(plates, ALL)!;
    expect(featured.textContent).toContain("Featured");
    expect(featured.textContent).toContain(pick.label);
    expect(featured.querySelector("[data-preview]")?.getAttribute("data-preview")).toBe(pick.id);
    expect(featured.querySelector('a[href="/marketplace/nameplates"]')?.textContent).toBe("See the set");

    const shelves = [...host.querySelectorAll("[data-market-shelf]")];
    expect(shelves.map((s) => s.getAttribute("data-market-shelf"))).toEqual(
      CATEGORY_PAGES.filter((p) => ALL.some((i) => i.category === p.category)).map((p) => p.slug),
    );
    for (const s of shelves) {
      const slug = s.getAttribute("data-market-shelf")!;
      const page = CATEGORY_PAGES.find((p) => p.slug === slug)!;
      expect(s.querySelector(`a[href="/marketplace/${slug}"]`)?.textContent).toBe("See all");
      const tiles = s.querySelectorAll("li");
      const ofKind = ALL.filter((i) => i.category === page.category).length;
      expect(tiles.length, slug).toBe(Math.min(ofKind, page.columns === 3 ? 6 : 4));
    }
    // The shelves replace the kinds at the foot.
    expect(host.textContent).not.toContain("Browse by kind");
  });

  it("turns back into one grid, five across, for a chip", async () => {
    await render(true);
    await act(async () => (host.querySelector('[data-shelf="free"]') as HTMLElement).click());
    expect(host.querySelector("[data-shop-window]")).toBeNull();
    expect(host.querySelector("ul")!.className).toContain("grid-cols-5");
  });

  it("turns back into one grid for a search", async () => {
    await render(true);
    const input = host.querySelector('input[aria-label="Search the marketplace"]') as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "crown");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(host.querySelector("[data-shop-window]")).toBeNull();
  });

  it("leaves the phone page alone", async () => {
    await render(false);
    expect(host.querySelector("[data-desktop-wide]")).toBeNull();
    expect(host.querySelector("[data-shop-window]")).toBeNull();
    expect(host.textContent).toContain("Browse by kind");
    expect(host.querySelectorAll("li")).toHaveLength(ALL.length);
  });

  it("leaves a kind's own page alone, even on a desktop", async () => {
    await render(true, false);
    expect(host.querySelector("[data-desktop-wide]")).toBeNull();
    expect(host.querySelector("[data-shop-window]")).toBeNull();
  });
});
