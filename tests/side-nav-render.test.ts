// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";

/**
 * The desktop rail as asked for on 3 Dec: Home, Discover, Shots, Messages,
 * Activity (a star), Create, and your own photo at the foot. Rendered, not
 * read, except the icon choice, which is an import.
 */

const pathname = vi.hoisted(() => ({ value: "/home" }));
const pushed = vi.hoisted(() => [] as string[]);
const switched = vi.hoisted(() => ({ calls: [] as string[], result: "ok" as "ok" | "expired" }));
vi.mock("next/navigation", () => ({
  usePathname: () => pathname.value,
  useRouter: () => ({ push: (h: string) => pushed.push(h), replace() {}, back() {} }),
}));
vi.mock("@/lib/switch-account", () => ({
  switchToSavedAccount: async (a: { userId: string }) => {
    switched.calls.push(a.userId);
    return switched.result;
  },
}));
vi.mock("@/components/auth/AccountSwitchOverlay", () => ({
  AccountSwitchOverlay: () => createElement("div", { "data-overlay": "" }),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}));

function pointer(type: string, el: Element, pointerType: string, related: Element | null = null) {
  const e = new MouseEvent(type, { bubbles: true, relatedTarget: related });
  Object.defineProperty(e, "pointerType", { value: pointerType });
  el.dispatchEvent(e);
}

describe("SideNav", () => {
  let root: Root | undefined;
  let host: HTMLDivElement;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.appendChild(host);
    pushed.length = 0;
    switched.calls.length = 0;
    switched.result = "ok";
    localStorage.clear();
  });
  afterEach(() => {
    act(() => root?.unmount());
    host.remove();
  });
  async function render(path: string) {
    pathname.value = path;
    const { SideNav } = await import("@/components/layout/SideNav");
    root = createRoot(host);
    await act(async () => root!.render(createElement(SideNav, { currentUserId: "me", username: "naitik", avatarUrl: null, avatarHue: 120, displayName: "Naitik" })));
  }

  it("links, in order: the logo, the five places, Create, then you", async () => {
    await render("/home");
    expect([...host.querySelectorAll("nav a")].map((a) => a.getAttribute("href"))).toEqual([
      "/home",
      "/home",
      "/discover",
      "/shots",
      "/messages",
      "/notifications",
      "/create",
      "/marketplace",
      "/library",
      "/settings",
      "/profile",
    ]);
  });

  it("puts Marketplace, Library and Settings in a group at the foot, under a line, marked when you are on one", async () => {
    await render("/settings/privacy");
    const foot = host.querySelector("[data-rail-foot]")!;
    expect(foot.className.split(" ")).toEqual(expect.arrayContaining(["mt-auto", "border-t"]));
    expect([...foot.querySelectorAll("a")].map((a) => [a.getAttribute("href"), a.getAttribute("aria-current")])).toEqual([
      ["/marketplace", null],
      ["/library", null],
      ["/settings", "page"],
    ]);
  });

  it("names you beside the photo as the rail opens: name over @username", async () => {
    await render("/home");
    const label = host.querySelector("[data-sidenav-me] [data-me-label]")!;
    expect(label.textContent).toBe("Naitik@naitik");
    expect(label.className).toContain("group-hover/rail:opacity-100");
  });

  it("has no Search entry", async () => {
    await render("/home");
    const hrefs = [...host.querySelectorAll("nav a")].map((a) => a.getAttribute("href"));
    expect(hrefs).not.toContain("/search");
  });

  it("puts your photo at the foot, linking to your profile, marked when you are on it", async () => {
    await render("/home");
    // Last in the rail, after the foot group.
    expect(host.querySelector("nav")!.lastElementChild!.hasAttribute("data-rail-account")).toBe(true);
    const me = host.querySelector("[data-sidenav-me]")!;
    expect(me.getAttribute("href")).toBe("/profile");
    expect(me.getAttribute("aria-current")).toBeNull();
    act(() => root?.unmount());
    await render("/profile/edit");
    expect(host.querySelector("[data-sidenav-me]")!.getAttribute("aria-current")).toBe("page");
  });

  it("the notch sits behind your row, hidden until you are hovered or it has focus", async () => {
    await render("/home");
    const notch = host.querySelector("[data-account-notch]")!;
    const cls = notch.className.split(" ");
    expect(cls).toEqual(expect.arrayContaining(["opacity-0", "group-hover/me:opacity-100", "focus-visible:opacity-100", "z-10"]));
    expect(host.querySelector("[data-sidenav-me]")!.className.split(" ")).toContain("z-20");
    expect(notch.textContent).toBe("Switch account");
    expect(notch.querySelector("svg")!.getAttribute("class")).toContain("text-muted");
    // Your row turns the notch's grey while hovered, so the two are one shape.
    expect(host.querySelector("[data-sidenav-me]")!.className.split(" ")).toContain("group-hover/me:bg-[#323232]");
    expect(cls).toContain("bg-[#323232]");
  });

  it("opens when the notch is clicked, not when a mouse merely reaches it, and closes when it leaves you", async () => {
    localStorage.setItem(
      "hypefy_accounts",
      JSON.stringify([{ userId: "b", email: "b@x", displayName: "Hypefy", username: "hypefy", avatarHue: 2, avatarUrl: null, accessToken: "a", refreshToken: "r" }]),
    );
    await render("/home");
    await act(async () => pointer("pointerover", host.querySelector("[data-account-notch]")!, "mouse"));
    // Hover shows the notch only (9 Dec: open on click).
    expect(host.querySelector("[data-account-card]")).toBeNull();
    await act(async () => (host.querySelector("[data-account-notch]") as HTMLButtonElement).click());
    const card = host.querySelector("[data-account-card]")!;
    expect(card).not.toBeNull();
    expect([...card.querySelectorAll("[data-switch-to]")].map((b) => b.getAttribute("data-switch-to"))).toEqual(["b"]);
    // Moving within it keeps it open; leaving it closes it.
    await act(async () => pointer("pointerout", card, "mouse", host.querySelector("[data-sidenav-me]")));
    expect(host.querySelector("[data-account-card]")).not.toBeNull();
    await act(async () => pointer("pointerout", card, "mouse", document.body));
    expect(host.querySelector("[data-account-card]")).toBeNull();
  });

  it("a finger lifting off does not close it, and the rail is never held open by it", async () => {
    await render("/home");
    await act(async () => (host.querySelector("[data-account-notch]") as HTMLButtonElement).click());
    await act(async () => pointer("pointerout", host.querySelector("[data-account-card]")!, "touch", document.body));
    expect(host.querySelector("[data-account-card]")).not.toBeNull();
    // Nothing pins the rail wide: it is open only while hovered or focused.
    const nav = host.querySelector("nav")!;
    expect([...nav.attributes].map((a) => a.name).filter((n) => n.startsWith("data-account"))).toEqual([]);
    expect(nav.className.split(" ").filter((c) => c.includes("w-[var(--sidenav-open-w)]")).sort()).toEqual([
      "has-[:focus-visible]:w-[var(--sidenav-open-w)]",
      "hover:w-[var(--sidenav-open-w)]",
    ]);
  });

  it("clicking the notch opens the sheet in its place, moves focus into it, and lists you and your saved accounts", async () => {
    localStorage.setItem(
      "hypefy_accounts",
      JSON.stringify([
        { userId: "me", email: "m@x", displayName: "Naitik", username: "naitik", avatarHue: 1, avatarUrl: null, accessToken: "a", refreshToken: "r" },
        { userId: "b", email: "b@x", displayName: "Hypefy", username: "hypefy", avatarHue: 2, avatarUrl: null, accessToken: "a", refreshToken: "r" },
      ]),
    );
    await render("/home");
    expect(host.querySelector("[data-account-card]")).toBeNull();
    await act(async () => (host.querySelector("[data-account-notch]") as HTMLButtonElement).click());
    const card = host.querySelector("[data-account-card]")!;
    expect(card).not.toBeNull();
    expect(host.querySelector("[data-account-notch]")).toBeNull();
    expect(card.className.split(" ")).toContain("z-10");
    await act(async () => new Promise<void>((r) => requestAnimationFrame(() => r())));
    expect(card.contains(document.activeElement)).toBe(true);
    expect([...card.querySelectorAll("[data-switch-to]")].map((b) => b.getAttribute("data-switch-to"))).toEqual(["b"]);
    expect(card.textContent).toContain("Naitik");
    expect(card.textContent).toContain("@naitik");
    expect(card.textContent).toContain("@hypefy");
  });

  it("switches through the shared step, and drops an expired account with a message", async () => {
    localStorage.setItem(
      "hypefy_accounts",
      JSON.stringify([{ userId: "b", email: "b@x", displayName: "Hypefy", username: "hypefy", avatarHue: 2, avatarUrl: null, accessToken: "a", refreshToken: "r" }]),
    );
    switched.result = "expired";
    await render("/home");
    await act(async () => (host.querySelector("[data-account-notch]") as HTMLButtonElement).click());
    await act(async () => (host.querySelector('[data-switch-to="b"]') as HTMLButtonElement).click());
    expect(switched.calls).toEqual(["b"]);
    expect(host.querySelector('[data-switch-to="b"]')).toBeNull();
    expect(host.querySelector("[data-overlay]")).toBeNull();
  });

  it("Add account goes to sign-in in add mode; Escape closes the card", async () => {
    await render("/home");
    await act(async () => (host.querySelector("[data-account-notch]") as HTMLButtonElement).click());
    await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    expect(host.querySelector("[data-account-card]")).toBeNull();
    await act(async () => (host.querySelector("[data-account-notch]") as HTMLButtonElement).click());
    await act(async () => (host.querySelector("[data-add-account]") as HTMLButtonElement).click());
    expect(pushed).toEqual(["/signin?add=1"]);
  });

  it("draws Activity as a star", () => {
    const src = readFileSync("src/components/layout/SideNav.tsx", "utf8").replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(src).toMatch(/"\/notifications":\s*Star,/);
  });
});
