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

  it("centres the feed at 520px on the desktop with no lines round it, and leaves the phone column alone", () => {
    // Since the 9 Dec audit every page reads at Home's 520 with the lines,
    // so the shell draws them (tests/desktop-reading-width.test.ts) and
    // Home's wrapper carries no width of its own, or the lines would double.
    expect(page).toMatch(/<div data-home-feed>/);
    const shell = readFileSync("src/app/(app)/layout.tsx", "utf8");
    const width = shell.match(/const pageWidth = [^;]+;/)?.[0] ?? "";
    const cls = width.match(/: "([^"]+)";$/)?.[1] ?? "";
    expect(cls.split(" ").sort()).toEqual(["lg:max-w-[520px]", "lg:min-h-dvh", "lg:mx-auto", "lg:w-full"]);
  });

  it("draws no line under the Shows or the desktop tabs (K2, 10 Dec)", () => {
    expect(page).toMatch(/<div data-home-shows>[\s\S]{0,240}?<SinceLastNight /);
    const tabs = page.match(/<HideOnScroll className="([^"]+)">\s*<FeedTabs \/>/)?.[1] ?? "";
    expect(tabs).not.toMatch(/border/);
  });

  it("draws no line down the right-hand column's edge (K2, 10 Dec)", () => {
    const aside = code(readFileSync("src/components/layout/DesktopAside.tsx", "utf8"));
    const cls = aside.match(/<aside[\s\S]*?className="([^"]+)"/)?.[1] ?? "";
    expect(cls).toMatch(/sticky/);
    expect(cls.split(" ").filter((c) => c.startsWith("border"))).toEqual([]);
  });

  it("keeps the Shows row inside the wrapper, where the wide-strip rule finds it", () => {
    expect(page).toMatch(/<div data-home-feed>[\s\S]*<div data-home-shows>/);
  });

  it("puts the tabs and the feed inside that wrapper", () => {
    const at = page.indexOf("<div data-home-feed");
    expect(at).toBeGreaterThan(-1);
    expect(page.indexOf("<FeedTabs />")).toBeGreaterThan(at);
    expect(page.indexOf("<FeedList")).toBeGreaterThan(at);
  });
});

/**
 * The Shows strip runs wider than the feed on a desktop (his pick A, 10 Dec)
 * with its Shows centred over the feed (K2, 10 Dec). The rule is CSS, so it
 * is read; its margins are then worked out for real window widths, the way
 * the browser would, and the strip's edges checked against where the rail,
 * the 520 box and the right-hand column are.
 */
describe("The wide Shows strip", () => {
  const css = readFileSync("src/app/globals.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const RAIL = 72, ASIDE = 320, BOX = 520, COLUMN = 680;

  function block(media: string, selector: string) {
    const at = css.indexOf(`@media ${media} {`);
    expect(at, media).toBeGreaterThan(-1);
    const body = css.slice(at, css.indexOf("\n}", at));
    const start = body.indexOf(`${selector} {`);
    expect(start, selector).toBeGreaterThan(-1);
    const rule = body.slice(start + selector.length);
    return rule.slice(0, rule.indexOf("}"));
  }
  const prop = (rule: string, name: string) => rule.match(new RegExp(`(?:^|\\s|\\{)${name}:\\s*([^;]+);`))?.[1] ?? "";

  /** Evaluates one calc() for a window `w` wide, with the shift the shell uses. */
  function px(expr: string, w: number, shift: number) {
    const body = expr.replace(/^calc\((.*)\)$/, "$1")
      .replace(/var\(--sidenav-w\)/g, `${RAIL}`)
      .replace(/var\(--col-shift\)/g, `(${shift})`)
      .replace(/(\d+(?:\.\d+)?)vw/g, (_, n) => `(${n}*${w}/100)`)
      .replace(/px/g, "");
    expect(body).toMatch(/^[\d\s+\-*/().]+$/);
    return Function(`return (${body});`)() as number;
  }

  const LG = "(min-width: 1024px) and (pointer: fine)";
  const XL = "(min-width: 1280px) and (pointer: fine)";
  const lg = block(LG, ":root:has([data-sidenav-rail]) [data-home-shows]");
  const xl = block(XL, ":root:has([data-sidenav-rail]):has([data-desktop-aside]) [data-home-shows]");

  it("below 1280 reaches from the rail to the window's edge, the same distance out each side", () => {
    // Layout width w plus a classic scrollbar of 0 or 15px, which 50vw counts.
    for (const w of [1024, 1100, 1279]) for (const sb of [0, 15]) {
      const shift = RAIL / 2;
      const boxLeft = w / 2 + shift - BOX / 2;
      const outL = -px(prop(lg, "margin-left"), w + sb, shift);
      const outR = -px(prop(lg, "margin-right"), w + sb, shift);
      expect(outL, `${w}+${sb}`).toBe(outR);
      expect(boxLeft - outL, `${w}+${sb}`).toBeGreaterThanOrEqual(RAIL - 8);
      expect(boxLeft - outL, `${w}+${sb}`).toBeLessThanOrEqual(RAIL + 8);
      expect(boxLeft + BOX + outR, `${w}+${sb}`).toBeLessThanOrEqual(w);
    }
  });

  it("from 1280, beside the right-hand column, spans the 680 column, centred on the feed", () => {
    expect(px(prop(xl, "margin-left"), 1440, 0)).toBe(-(COLUMN - BOX) / 2);
    expect(px(prop(xl, "margin-right"), 1440, 0)).toBe(-(COLUMN - BOX) / 2);
  });

  it("starts the first Show 16px inside the feed, in line with the post cards, at every desktop width", () => {
    const padL = (w: number, sb: number, shift: number, rule: string) => px(prop(rule, "padding-left"), w + sb, shift);
    const inner = block(LG, ":root:has([data-sidenav-rail]) [data-home-shows] > div");
    for (const w of [1024, 1100, 1279]) for (const sb of [0, 15]) {
      const shift = RAIL / 2;
      const boxLeft = w / 2 + shift - BOX / 2;
      const stripLeft = boxLeft + px(prop(lg, "margin-left"), w + sb, shift);
      expect(stripLeft + padL(w, sb, shift, inner), `${w}+${sb}`).toBe(boxLeft + 16);
    }
    const innerXl = block(XL, ":root:has([data-sidenav-rail]):has([data-desktop-aside]) [data-home-shows] > div");
    expect(px(prop(xl, "margin-left"), 1440, 0) + px(prop(innerXl, "padding-left"), 1440, 0)).toBe(16);
  });

  it("does not centre the Shows (10 Dec: shift them left)", () => {
    expect(css).not.toMatch(/\[data-home-shows\][^{]*\{[^}]*(justify-content|margin-left:\s*auto)/);
  });
});
