// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";

/**
 * Discover on a desktop (his pick DX3, 15 Dec): the topics as a list down the
 * left, the grid four across beside it, search on top, across the width
 * beside the rail. Phones keep the search row with the filter button and
 * three columns.
 */

let wideNow = false;
vi.mock("@/lib/wide-shots", () => ({ useWideShots: () => wideNow }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh() {}, push() {}, back() {}, replace() {} }),
  usePathname: () => "/discover",
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}));
vi.mock("@/components/ui/PullToRefresh", () => ({
  PULL_EVENT: "hypefy:pulled",
  PullToRefresh: ({ children }: { children: unknown }) => createElement("div", null, children as never),
}));
vi.mock("@/components/ui/SearchBar", () => ({ SearchBar: () => createElement("input", { "data-search": "" }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));
vi.mock("@/components/discover/PinFeed", async (orig) => {
  const real = await orig<typeof import("@/components/discover/PinFeed")>();
  return { ...real, PinFeed: ({ posts }: { posts: unknown[] }) => createElement("ol", { "data-feed": posts.length }) };
});

const post = (i: number) => ({
  id: `p${i}`, user_id: "u", caption: null, body: null, image_url: null, image_urls: null,
  aspect_ratio: 1, hype_count: 0, comment_count: 0, created_at: "2026-11-01T00:00:00Z", profiles: null,
});

let root: Root | undefined;
let host: HTMLDivElement;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.appendChild(host);
});
afterEach(() => {
  act(() => root?.unmount());
  host.remove();
});

async function renderView(wide: boolean) {
  wideNow = wide;
  const { DiscoverView } = await import("@/components/discover/DiscoverView");
  root = createRoot(host);
  await act(async () =>
    root!.render(
      createElement(DiscoverView, {
        currentUserId: "me", rankedPosts: [post(1), post(2)], feedCursor: null, blockedIds: [],
        trendingPosts: [post(3)], trendingShots: [], feedShots: [], people: [], tags: [],
        categoryRails: [{ label: "Gaming", posts: [post(4)] }, { label: "Cooking", posts: [post(5)] }],
      } as never),
    ),
  );
}

describe("Discover's layout", () => {
  it("on a wide window: topics down the side, search on top, no filter button, the page marked wide", async () => {
    await renderView(true);
    const wide = host.querySelector("[data-desktop-wide]")!;
    expect(wide).not.toBeNull();
    const nav = wide.querySelector("[data-discover-topics]")!;
    expect([...nav.querySelectorAll("button")].map((b) => b.textContent)).toEqual([
      "For You", "Blowing Up", "Shots", "People", "Tags", "Gaming", "Cooking",
    ]);
    expect(nav.querySelector('button[aria-pressed="true"]')?.textContent).toBe("For You");
    expect(host.querySelector("[data-search]")).not.toBeNull();
    expect(host.querySelector('button[aria-label="Filter"]')).toBeNull();
  });

  it("picking a topic on the side turns the grid into it", async () => {
    await renderView(true);
    const gaming = [...host.querySelectorAll("[data-discover-topics] button")].find((b) => b.textContent === "Gaming")!;
    await act(async () => (gaming as HTMLButtonElement).click());
    expect(gaming.getAttribute("aria-pressed")).toBe("true");
    expect(host.querySelector("h2")?.textContent).toBe("Gaming");
    expect(host.querySelector("[data-feed]")?.getAttribute("data-feed")).toBe("1");
  });

  it("on a phone: the filter button, no side list, nothing marked wide", async () => {
    await renderView(false);
    expect(host.querySelector("[data-desktop-wide]")).toBeNull();
    expect(host.querySelector("[data-discover-topics]")).toBeNull();
    expect(host.querySelector('button[aria-label="Filter"]')).not.toBeNull();
  });
});

describe("the grid", () => {
  const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const pin = strip(readFileSync("src/components/discover/PinFeed.tsx", "utf8"));
  it("is four across on a wide window, three on a phone", () => {
    expect(pin).toMatch(/const COLUMNS = 3;/);
    expect(pin).toMatch(/const WIDE_COLUMNS = 4;/);
    expect(pin).toMatch(/distribute\(visible, wide \? WIDE_COLUMNS : COLUMNS, /);
  });
});

describe("the page around it", () => {
  const css = readFileSync("src/app/globals.css", "utf8");
  const block = css.slice(css.indexOf("Pages across the width"), css.indexOf("The full-screen screens"));
  it("widens the column and drops the spare right-hand column only while Discover is wide, with a mouse", () => {
    expect(block).toMatch(/@media \(min-width: 1024px\) and \(pointer: fine\) \{\s*:root:has\(\[data-desktop-wide\]\) \.app-column:not\(\.fixed\) \{\s*max-width: none;/);
    expect(block).toMatch(/:root:has\(\[data-desktop-wide\]\) \[data-desktop-aside\] \{\s*display: none;/);
  });
  it("puts --col-shift back to half the rail, after the rule it overrides", () => {
    expect(block).toMatch(/:root:has\(\[data-sidenav-rail\]\):has\(\[data-desktop-wide\]\) \{\s*--col-shift: calc\(var\(--sidenav-w\) \/ 2\);/);
    expect(css.indexOf("Pages across the width")).toBeGreaterThan(css.indexOf("--col-shift: calc((var(--sidenav-w) - var(--aside-w)) / 2);"));
  });
});
