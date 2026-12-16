// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";

/**
 * The signed-out front door on a desktop (L1, picked 9 Dec). The landing is
 * rendered and its ways in are read off it; which one shows at which width
 * is CSS on the route, so that is read with comments stripped.
 */
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}));

let root: Root | undefined;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
});

describe("DesktopLanding", () => {
  async function render() {
    const { DesktopLanding } = await import("@/components/onboarding/DesktopLanding");
    const host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => root!.render(createElement(DesktopLanding)));
    return host;
  }

  it("offers sign-up and sign-in at the top, in the hero and at the end, and nothing else", async () => {
    const host = await render();
    const hrefs = [...host.querySelectorAll("a")].map((a) => [a.getAttribute("href"), a.textContent]);
    // No "look around first": the app is behind an invite code (Naitik, 16 Dec).
    expect(hrefs).toEqual([
      ["/signin", "Sign in"],
      ["/signup", "Get started"],
      ["/signup", "Create your profile"],
      ["/signin", "Sign in"],
      ["/signup", "Create your profile"],
      ["/signin", "Sign in"],
    ]);
    expect(host.querySelector("h1")!.textContent).toBe("Where yourpersonalitylives.");
  });

  it("fades the leaning wall out from the page's left edge, so no tile shows left of the fade (16 Dec black band)", async () => {
    const host = await render();
    const fade = host.querySelector("[data-landing-fade]")!;
    const cls = fade.className.split(/\s+/);
    // Starts at the edge and stays solid until 260px before its end.
    expect(cls).toContain("left-0");
    expect(cls).toContain("w-[calc(max(480px,40%)+260px)]");
    expect(cls).toContain("bg-[linear-gradient(to_right,var(--color-background)_calc(100%-260px),transparent)]");
    // Above the wall, below the words.
    expect(fade.compareDocumentPosition(host.querySelector("[data-landing-wall]")!) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });

  it("has the moving wall and the six sections of V6, in order", async () => {
    const host = await render();
    const wall = host.querySelector("[data-landing-wall]")!;
    expect(wall.getAttribute("aria-hidden")).toBe("true");
    // Three columns, each list drawn twice so the loop has no seam.
    const { WALL } = await import("@/components/onboarding/DesktopLanding");
    expect(wall.children).toHaveLength(3);
    WALL.forEach((col, i) => {
      expect(wall.children[i].querySelectorAll("img")).toHaveLength(col.tiles.length * 2);
      expect(wall.children[i].firstElementChild!.className).toBe(col.dir === "up" ? "landing-up" : "landing-down");
    });
    const kickers = [...host.querySelectorAll("[data-landing-section] h2")].map((h) => h.previousElementSibling!.textContent);
    expect(kickers).toEqual(["DRESS IT", "TRY IT", "POST IT", "HYPE IT", "CHAT", "STICKERS"]);
    expect(host.querySelector("[data-landing-compare]")).not.toBeNull();
  });

  it("draws every face as a squircle and uses no system emoji", async () => {
    const host = await render();
    const text = host.textContent!;
    expect(text).not.toMatch(/\p{Extended_Pictographic}/u);
    const faces = [...host.querySelectorAll("span.rounded-\\[30\\%\\]")];
    expect(faces.length).toBeGreaterThan(10);
    expect(host.querySelectorAll(".rounded-full > img")).toHaveLength(0);
  });

  it("loads the pictures below the hero lazily", async () => {
    const host = await render();
    const imgs = [...host.querySelectorAll("img")];
    const wallImgs = new Set(host.querySelectorAll("[data-landing-wall] img"));
    const below = imgs.filter((i) => !wallImgs.has(i));
    expect(below.length).toBeGreaterThan(20);
    expect(below.every((i) => i.getAttribute("loading") === "lazy")).toBe(true);
    expect(imgs.every((i) => i.getAttribute("src")!.startsWith("/onboarding/"))).toBe(true);
  });
});

describe("LandingCompare", () => {
  it("sweeps on its own, follows the mouse, and lets go when it leaves", async () => {
    const { LandingCompare } = await import("@/components/onboarding/LandingCompare");
    const host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => root!.render(createElement(LandingCompare, { width: 400 })));
    const box = host.querySelector("[data-landing-compare]") as HTMLElement;
    const plain = box.children[1] as HTMLElement;
    expect(plain.className).toContain("landing-sweep");
    box.getBoundingClientRect = () => ({ left: 100, width: 400, top: 0, height: 700, right: 500, bottom: 700, x: 100, y: 0, toJSON() {} });
    await act(async () => {
      box.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 200 }));
    });
    expect(plain.className).not.toContain("landing-sweep");
    expect(plain.style.width).toBe("25%");
    await act(async () => {
      box.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 900 }));
    });
    expect(plain.style.width).toBe("100%");
    await act(async () => {
      box.dispatchEvent(new MouseEvent("pointerout", { bubbles: true, relatedTarget: document.body }));
    });
    expect(plain.className).toContain("landing-sweep");
  });
});

describe("the landing's motion", () => {
  const css = readFileSync("src/app/globals.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  it("stops for anyone who asked for less motion", () => {
    const reduce = css.slice(css.lastIndexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reduce).toMatch(/\.landing-up, \.landing-down, \.landing-spin, \.landing-pulse, \.landing-bar, \.landing-rise, \.landing-sweep \{\s*animation: none;/);
  });
  it("pauses the wall under the mouse", () => {
    expect(css).toMatch(/\[data-landing-wall\]:hover \.landing-up,\s*\[data-landing-wall\]:hover \.landing-down \{ animation-play-state: paused; \}/);
  });
});

describe("scrollbars with a mouse", () => {
  const css = readFileSync("src/app/globals.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  it("every scroller gets the thin faint bar, in the base layer so utilities still win", () => {
    expect(css).toMatch(/@layer base \{\s*@media \(pointer: fine\) \{\s*:where\(\*\) \{\s*scrollbar-width: thin;\s*scrollbar-color: rgba\(255, 255, 255, 0\.14\) transparent;/);
  });
});

describe("the onboarding route", () => {
  const src = readFileSync("src/app/onboarding/page.tsx", "utf8")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

  it("shows the phone carousel below lg and the desktop landing from lg, chosen in CSS", () => {
    expect(src).toMatch(/<div data-intro-phone className="lg:hidden">\s*<IntroCarousel \/>\s*<\/div>/);
    expect(src).toMatch(/<div data-intro-desktop className="hidden lg:block">\s*<DesktopLanding \/>\s*<\/div>/);
  });

  it("still sends a signed-in visitor on before rendering either", () => {
    const guard = src.indexOf("if (user)");
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(src.indexOf("<DesktopLanding"));
  });
});
