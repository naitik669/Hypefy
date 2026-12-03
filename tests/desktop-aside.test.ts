// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { asideShownOn, asideShowsSearch } from "@/lib/desktop-aside";

/**
 * The right-hand column on a wide desktop.
 *
 * Two guarantees, both run rather than read: which pages get it, and that on
 * the others it renders NOTHING — because the column's fixed surfaces re-centre
 * off whether `[data-desktop-aside]` is in the page (globals.css). An aside
 * that rendered an empty box on /shots would leave the Shots stage 40px off.
 */

const pathname = vi.hoisted(() => ({ value: "/home" }));
const rpcCalls = vi.hoisted(() => [] as string[]);
const trending = vi.hoisted(() => ({ value: [] as { tag: string; recent: number; score: number }[] }));
vi.mock("next/navigation", () => ({
  usePathname: () => pathname.value,
  useRouter: () => ({ back() {}, push() {}, replace() {}, refresh() {} }),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    rpc: async (fn: string) => {
      rpcCalls.push(fn);
      return {
        data:
          fn === "get_suggested_people"
            ? [
                { id: "me", display_name: "Me", username: "me", avatar_hue: 1, avatar_url: null },
                { id: "a", display_name: "Mayo", username: "mayo", avatar_hue: 2, avatar_url: null },
              ]
            : fn === "get_trending_tags"
              ? trending.value
              : null,
        error: null,
      };
    },
    auth: { getUser: async () => ({ data: { user: { id: "me" } } }) },
  }),
}));
vi.mock("@/components/profile/FollowButton", () => ({
  FollowButton: ({ targetUserId }: { targetUserId: string }) =>
    createElement("button", { "data-follow": targetUserId }, "Follow"),
}));

describe("asideShownOn", () => {
  it("shows on the reading pages", () => {
    for (const p of ["/home", "/discover", "/u/mayo", "/p/123", "/profile", "/marketplace", "/library", "/search"]) {
      expect(asideShownOn(p), p).toBe(true);
    }
  });

  it("not on the stage, the inbox, a chat, the composer, settings or admin", () => {
    for (const p of ["/shots", "/shots/1", "/messages", "/messages/abc", "/create", "/create/post", "/settings", "/admin", "/showcase/1"]) {
      expect(asideShownOn(p), p).toBe(false);
    }
  });

  it("matches whole segments, not prefixes", () => {
    expect(asideShownOn("/homework")).toBe(false);
    expect(asideShownOn("/up")).toBe(false);
    expect(asideShownOn("/shopping")).toBe(false);
  });

  it("leaves its search box out on the search page only", () => {
    expect(asideShowsSearch("/search")).toBe(false);
    expect(asideShowsSearch("/search/tags")).toBe(false);
    expect(asideShowsSearch("/home")).toBe(true);
    expect(asideShowsSearch("/searching")).toBe(true);
  });
});

describe("DesktopAside", () => {
  let root: Root | undefined;
  let host: HTMLDivElement;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    rpcCalls.length = 0;
    host = document.createElement("div");
    document.body.appendChild(host);
  });
  afterEach(() => {
    act(() => root?.unmount());
    host.remove();
  });

  async function render(path: string) {
    pathname.value = path;
    const { DesktopAside } = await import("@/components/layout/DesktopAside");
    root = createRoot(host);
    await act(async () => {
      root!.render(createElement(DesktopAside, { currentUserId: "me" }));
    });
    await act(async () => {});
  }

  it("renders the marker the column re-centres on, on a reading page", async () => {
    await render("/home");
    expect(host.querySelector("aside[data-desktop-aside]")).not.toBeNull();
  });

  it("renders nothing at all elsewhere, and asks the database for nothing", async () => {
    await render("/shots");
    expect(host.innerHTML).toBe("");
    expect(rpcCalls).toEqual([]);
  });

  it("lists suggested people, never the viewer", async () => {
    await render("/home");
    const follows = [...host.querySelectorAll("[data-follow]")].map((b) => b.getAttribute("data-follow"));
    expect(follows).toEqual(["a"]);
    expect(rpcCalls).toContain("get_suggested_people");
  });

  it("draws trending tags as links to their tag pages", async () => {
    trending.value = [
      { tag: "nameplates", recent: 4, score: 3 },
      { tag: "fit check", recent: 1, score: 1 },
    ];
    await render("/home");
    const links = [...host.querySelectorAll('a[href^="/tag/"]')].map((a) => [a.getAttribute("href"), a.textContent]);
    expect(links).toEqual([
      ["/tag/nameplates", "#nameplates4 posts today"],
      ["/tag/fit%20check", "#fit check1 post today"],
    ]);
  });

  it("leaves the Trending card out entirely on a day with nothing tagged", async () => {
    trending.value = [];
    await render("/home");
    expect(host.textContent).not.toContain("Trending");
  });

  it("links the search box to /search, and drops it on /search", async () => {
    await render("/home");
    expect(host.querySelector('a[href="/search"]')).not.toBeNull();
    act(() => root?.unmount());
    root = undefined;
    await render("/search");
    expect(host.querySelector('a[href="/search"]')).toBeNull();
  });
});
