// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";

/**
 * Home on the desktop (3 Dec picks): no top bar, the feeds as tabs at the top
 * of a 600px column. The tabs are run; the page's JSX is read, with comments
 * stripped, because it is a server component that needs a session to render.
 */

const nav = vi.hoisted(() => ({ feed: null as string | null, replaced: [] as string[] }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: (href: string) => nav.replaced.push(href), push() {}, back() {} }),
  useSearchParams: () => new URLSearchParams(nav.feed ? `feed=${nav.feed}` : ""),
}));

const code = (src: string) => src.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

describe("FeedTabs", () => {
  let root: Root | undefined;
  let host: HTMLDivElement;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    nav.replaced.length = 0;
    host = document.createElement("div");
    document.body.appendChild(host);
  });
  afterEach(() => {
    act(() => root?.unmount());
    host.remove();
  });

  async function render(feed: string | null) {
    nav.feed = feed;
    const { FeedTabs } = await import("@/components/layout/FeedTabDropdown");
    root = createRoot(host);
    await act(async () => root!.render(createElement(FeedTabs)));
  }
  const tabs = () => [...host.querySelectorAll<HTMLAnchorElement>("[data-feed-tab]")];

  it("offers the same three feeds as the phone's menu, each with its own link", async () => {
    await render(null);
    expect(tabs().map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["For You", "/home"],
      ["Following", "/home?feed=following"],
      ["Hype buddies", "/home?feed=hypers"],
    ]);
  });

  it("marks the feed in the URL as current, For You when there is none", async () => {
    await render(null);
    expect(tabs().map((a) => a.getAttribute("aria-current"))).toEqual(["page", null, null]);
    act(() => root?.unmount());
    await render("hypers");
    expect(tabs().map((a) => a.getAttribute("aria-current"))).toEqual([null, null, "page"]);
  });

  it("switches in place on a plain click", async () => {
    await render(null);
    act(() => tabs()[1].dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 })));
    expect(nav.replaced).toEqual(["/home?feed=following"]);
  });

  it("leaves a modified click to the browser, so it can open a new tab", async () => {
    await render(null);
    const ev = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ctrlKey: true });
    act(() => tabs()[1].dispatchEvent(ev));
    expect(nav.replaced).toEqual([]);
    expect(ev.defaultPrevented).toBe(false);
  });
});

describe("Home's desktop shape", () => {
  const page = code(readFileSync("src/app/(app)/home/page.tsx", "utf8"));

  it("hides the phone's top bar from lg up, and only there", () => {
    expect(page).toMatch(/<HideOnScroll className="lg:hidden">\s*<TopBar \/>/);
  });

  it("shows the tabs in the column only between lg and xl, where there is no right-hand column", () => {
    // From xl the switch is a pill in DesktopAside (tests/desktop-aside.test.ts).
    const cls = page.match(/<HideOnScroll className="([^"]+)">\s*<FeedTabs \/>/)?.[1] ?? "";
    expect(cls.split(" ")).toEqual(expect.arrayContaining(["hidden", "lg:block", "xl:hidden"]));
  });

  it("centres the feed at 520px with a line each side on the desktop, and leaves the phone column alone", () => {
    // Since the 9 Dec audit every page reads at Home's 520 with the lines,
    // so the shell draws them (tests/desktop-reading-width.test.ts) and
    // Home's wrapper carries no width of its own, or the lines would double.
    expect(page).toMatch(/<div data-home-feed>/);
    const shell = readFileSync("src/app/(app)/layout.tsx", "utf8");
    const width = shell.match(/const pageWidth = [^;]+;/)?.[0] ?? "";
    const cls = width.match(/: "([^"]+)";$/)?.[1] ?? "";
    expect(cls.split(" ")).toEqual(expect.arrayContaining(["lg:border-border/60", "lg:border-x", "lg:max-w-[520px]", "lg:mx-auto", "lg:w-full"]));
  });

  it("draws a line under the Shows, on the desktop only", () => {
    const m = page.match(/<div data-home-shows className="([^"]+)">\s*<ShowsRow /);
    expect(m?.[1].split(" ").sort()).toEqual(["lg:border-b", "lg:border-border/60"]);
  });

  it("puts the tabs and the feed inside that wrapper", () => {
    const at = page.indexOf("<div data-home-feed");
    expect(at).toBeGreaterThan(-1);
    expect(page.indexOf("<FeedTabs />")).toBeGreaterThan(at);
    expect(page.indexOf("<FeedList")).toBeGreaterThan(at);
  });
});
