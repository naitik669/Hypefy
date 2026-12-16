// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";

/**
 * Activity as a drawer from the rail (his pick AP1, 16 Dec). The star slides
 * a panel over the page instead of going to /notifications; /notifications
 * stays a page for phones and links. Rendered, except the Activity screen's
 * own choice of pane, which is JSX inside a page that needs Supabase.
 */

const pathname = vi.hoisted(() => ({ value: "/home" }));
vi.mock("next/navigation", () => ({
  usePathname: () => pathname.value,
  useRouter: () => ({ push() {}, replace() {}, back() {} }),
}));
vi.mock("@/lib/switch-account", () => ({ switchToSavedAccount: async () => "ok" }));
vi.mock("@/components/auth/AccountSwitchOverlay", () => ({
  AccountSwitchOverlay: () => createElement("div", { "data-overlay": "" }),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}));
// The Activity screen itself stands in as a marker that says whether it was
// told it is inside the drawer.
vi.mock("@/app/(app)/notifications/page", async () => {
  const { useInActivityDrawer } = await import("@/lib/activity-drawer");
  return {
    default: function Stub() {
      return createElement("div", { "data-stub-activity": useInActivityDrawer() ? "drawer" : "page" });
    },
  };
});

import { isActivityDrawerOpen, setActivityDrawerOpen, subscribeActivityDrawer } from "@/lib/activity-drawer";

const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/^import .*$/gm, "");

describe("activity drawer store", () => {
  afterEach(() => setActivityDrawerOpen(false));
  it("toggles and tells listeners only on a change", () => {
    let calls = 0;
    const off = subscribeActivityDrawer(() => calls++);
    setActivityDrawerOpen(true);
    expect(isActivityDrawerOpen()).toBe(true);
    setActivityDrawerOpen(true);
    expect(calls).toBe(1);
    setActivityDrawerOpen(false);
    expect(isActivityDrawerOpen()).toBe(false);
    expect(calls).toBe(2);
    off();
    setActivityDrawerOpen(true);
    expect(calls).toBe(2);
  });
});

describe("the rail's star and the drawer", () => {
  let root: Root | undefined;
  let host: HTMLDivElement;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.appendChild(host);
    localStorage.clear();
  });
  afterEach(() => {
    act(() => setActivityDrawerOpen(false));
    act(() => root?.unmount());
    host.remove();
  });
  async function render(path: string) {
    pathname.value = path;
    const { SideNav } = await import("@/components/layout/SideNav");
    root = createRoot(host);
    await act(async () =>
      root!.render(createElement(SideNav, { currentUserId: "me", username: "naitik", avatarUrl: null, avatarHue: 120, displayName: "Naitik" })),
    );
  }
  const star = () => host.querySelector<HTMLAnchorElement>('nav a[data-sidenav="/notifications"]')!;
  const home = () => host.querySelector<HTMLAnchorElement>('nav a[data-sidenav="/home"]')!;
  const drawer = () => document.querySelector("[data-activity-drawer]");
  function click(el: Element, init: MouseEventInit = {}) {
    const e = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...init });
    // Read whether the rail stopped the link, then stop it here so jsdom
    // does not try to navigate (it can't).
    let prevented = false;
    const after = (ev: Event) => {
      prevented = ev.defaultPrevented;
      ev.preventDefault();
    };
    document.addEventListener("click", after);
    act(() => {
      el.dispatchEvent(e);
    });
    document.removeEventListener("click", after);
    return { defaultPrevented: prevented };
  }

  it("a plain click on the star opens the drawer over the page instead of following the link", async () => {
    await render("/home");
    expect(drawer()).toBeNull();
    const e = click(star());
    expect(e.defaultPrevented).toBe(true);
    expect(drawer()?.getAttribute("data-activity-drawer")).toBe("open");
    expect(document.querySelector('[data-activity-drawer-panel][role="dialog"]')).not.toBeNull();
    // The Activity screen inside it is told it is in the drawer.
    expect(document.querySelector("[data-stub-activity]")?.getAttribute("data-stub-activity")).toBe("drawer");
  });

  it("while open, the star is where you are (filled, expanded) and the page's own item is not", async () => {
    await render("/home");
    expect(home().getAttribute("aria-current")).toBe("page");
    expect(star().getAttribute("aria-expanded")).toBe("false");
    click(star());
    expect(star().getAttribute("aria-current")).toBe("page");
    expect(star().getAttribute("aria-expanded")).toBe("true");
    expect(star().querySelector("[data-rail-mark]")?.getAttribute("data-rail-mark")).toBe("on");
    expect(home().getAttribute("aria-current")).toBeNull();
  });

  it("takes focus as it opens, so the rail can fold back, and Esc hands it back to the star", async () => {
    await render("/home");
    star().focus();
    click(star());
    expect(document.activeElement?.hasAttribute("data-activity-drawer-panel")).toBe(true);
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(document.activeElement).toBe(star());
  });

  it("the star again slides it shut, and it leaves once the slide ends", async () => {
    await render("/home");
    click(star());
    click(star());
    expect(drawer()?.getAttribute("data-activity-drawer")).toBe("closing");
    act(() => {
      document.querySelector("[data-activity-drawer-panel]")!.dispatchEvent(new Event("animationend", { bubbles: true }));
    });
    expect(drawer()).toBeNull();
  });

  it("Esc and a click on the dimmed page close it", async () => {
    await render("/home");
    click(star());
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(isActivityDrawerOpen()).toBe(false);
    click(star());
    expect(isActivityDrawerOpen()).toBe(true);
    click(document.querySelector("[data-activity-drawer-veil]")!);
    expect(isActivityDrawerOpen()).toBe(false);
  });

  it("going to another page closes it", async () => {
    await render("/home");
    click(star());
    pathname.value = "/shots";
    const { SideNav } = await import("@/components/layout/SideNav");
    await act(async () =>
      root!.render(createElement(SideNav, { currentUserId: "me", username: "naitik", avatarUrl: null, avatarHue: 120, displayName: "Naitik" })),
    );
    expect(isActivityDrawerOpen()).toBe(false);
  });

  it("a ctrl-click (new tab) or a click on the Activity page itself stays a link", async () => {
    await render("/home");
    expect(click(star(), { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(isActivityDrawerOpen()).toBe(false);
    act(() => root!.unmount());
    root = undefined;
    await render("/notifications");
    expect(click(star()).defaultPrevented).toBe(false);
    expect(isActivityDrawerOpen()).toBe(false);
  });

  it("other rail items are plain links", async () => {
    await render("/home");
    expect(click(host.querySelector('nav a[data-sidenav="/shots"]')!).defaultPrevented).toBe(false);
    expect(isActivityDrawerOpen()).toBe(false);
  });
});

describe("the Activity screen inside the drawer", () => {
  const src = strip(readFileSync("src/app/(app)/notifications/page.tsx", "utf8"));
  it("keeps the detail pane and row picking to the wide page, not the drawer", () => {
    expect(src).toMatch(/const split = wide && !inDrawer;/);
    expect(src.match(/onPick=\{(\w+) \?/g)).toEqual(["onPick={split ?", "onPick={split ?"]);
    expect(src).toMatch(/\{split && \(\s*<ActivityDetailPane/);
    expect(src).not.toMatch(/\{wide && \(\s*<ActivityDetailPane/);
  });
  it("has no back button in the drawer", () => {
    expect(src).toMatch(/showBack=\{!inDrawer\}/);
  });
});
