// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { SETTINGS_NAV, openNavHref } from "@/lib/settings-nav";

/**
 * Settings on a desktop (his pick ST1, 16 Dec): the sections listed down the
 * left, the open one filling the rest. Phones keep one list.
 */

let path = "/settings/security";
vi.mock("next/navigation", () => ({ usePathname: () => path }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}));

describe("which section is open", () => {
  it("is the page or its parent, by whole segments, and none on the overview", () => {
    expect(openNavHref("/settings/security")).toBe("/settings/security");
    expect(openNavHref("/settings/profile/photo")).toBe("/settings/profile");
    expect(openNavHref("/settings")).toBeNull();
    expect(openNavHref("/settings/profiles")).toBeNull();
    expect(openNavHref("/library")).toBe("/library");
  });
});

describe("the list", () => {
  const page = readFileSync("src/app/(app)/settings/page.tsx", "utf8");
  it("only offers rows the Settings page itself has", () => {
    for (const item of SETTINGS_NAV.flat()) {
      expect(page.includes(`href: "${item.href}",`) || page.includes(`href="${item.href}"`), item.href).toBe(true);
    }
  });
  it("names each row as the page does", () => {
    for (const item of SETTINGS_NAV.flat()) {
      expect(page.includes(`label: "${item.label}"`) || page.includes(`label="${item.label}"`), item.label).toBe(true);
    }
  });
});

describe("DesktopSettingsNav", () => {
  let root: Root | undefined;
  let host: HTMLDivElement;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.append(host);
  });
  afterEach(() => {
    act(() => root?.unmount());
    host.remove();
  });
  it("lists every section and marks the open one", async () => {
    path = "/settings/security";
    const { DesktopSettingsNav } = await import("@/components/settings/DesktopSettingsNav");
    root = createRoot(host);
    await act(async () => root!.render(createElement(DesktopSettingsNav)));
    const nav = host.querySelector("[data-settings-nav]")!;
    const rows = [...nav.querySelectorAll("a")].slice(1);
    expect(rows.map((a) => a.getAttribute("href"))).toEqual(SETTINGS_NAV.flat().map((i) => i.href));
    expect(nav.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
    expect(nav.querySelector('[aria-current="page"]')?.textContent).toBe("Security");
    expect(nav.querySelector("a")?.getAttribute("href")).toBe("/settings");
  });
});

describe("the page around it", () => {
  const layout = readFileSync("src/app/(app)/settings/layout.tsx", "utf8");
  const css = readFileSync("src/app/globals.css", "utf8");
  const block = css.slice(css.indexOf("Settings in two panes"), css.indexOf("The full-screen screens"));
  it("draws the list on every Settings page", () => {
    expect(layout).toMatch(/<DesktopSettingsNav \/>\s*\{children\}/);
  });
  it("hides the list except with a mouse and room", () => {
    expect(block).toMatch(/\*\/\s*\[data-settings-nav\] \{\s*display: none;\s*\}\s*@media \(min-width: 1024px\) and \(pointer: fine\) \{\s*\[data-settings-nav\] \{\s*display: flex;/);
  });
  it("pins the open page beside the list, and centres the column's fixed surfaces on it", () => {
    expect(block).toMatch(/:root:has\(\[data-settings-nav\]\) \[data-desktop-page\] \{[^}]*position: fixed;[^}]*left: calc\(var\(--sidenav-w\) \+ 280px\);[^}]*right: 0;[^}]*overflow-y: auto;/);
    expect(block).toMatch(/:root:has\(\[data-sidenav-rail\]\):has\(\[data-settings-nav\]\) \{\s*--col-shift: calc\(\(var\(--sidenav-w\) \+ 280px\) \/ 2\);/);
    expect(css.indexOf("Settings in two panes")).toBeGreaterThan(css.indexOf("--col-shift: calc((var(--sidenav-w) - var(--aside-w)) / 2);"));
  });
});
