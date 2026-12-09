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
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
});

describe("DesktopLanding", () => {
  it("offers sign-up, sign-in and a way to look around, and says what Hypefy is for", async () => {
    const { DesktopLanding } = await import("@/components/onboarding/DesktopLanding");
    const host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => root!.render(createElement(DesktopLanding)));
    const hrefs = [...host.querySelectorAll("a")].map((a) => [a.getAttribute("href"), a.textContent]);
    expect(hrefs).toEqual([
      ["/signin", "Sign in"],
      ["/signup", "Get started"],
      ["/signup", "Create your profile"],
      ["/signin", "Sign in"],
      ["/explore", "Or look around first"],
    ]);
    expect(host.querySelector("h1")!.textContent).toBe("Where yourpersonality lives.");
    // Three drawn profiles, hidden from screen readers.
    expect(host.querySelectorAll('[aria-hidden="true"].absolute')).toHaveLength(3);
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
