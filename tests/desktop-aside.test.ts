// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { asideShownOn, asideShowsSearch, asideSpaceKeptOn, peopleNotFollowed, popularTags } from "@/lib/desktop-aside";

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
const rpcArgs = vi.hoisted(() => ({} as Record<string, unknown>));
const trending = vi.hoisted(() => ({ value: [] as { tag: string; recent: number; score: number }[] }));
/** An answer held back until the test lets it go. */
const slow = vi.hoisted(() => ({ value: {} as Record<string, Promise<void> | undefined> }));
const suggested = vi.hoisted(() => ({
  value: [
    { id: "me", display_name: "Me", username: "me", avatar_hue: 1, avatar_url: null },
    { id: "a", display_name: "Mayo", username: "mayo", avatar_hue: 2, avatar_url: null },
  ] as { id: string; display_name: string; username: string; avatar_hue: number; avatar_url: null }[],
}));
/** Rows a table read returns, and the tables read, for the quiet-day fallbacks. */
const tables = vi.hoisted(() => ({
  rows: {} as Record<string, unknown[]>,
  read: [] as string[],
}));
vi.mock("next/navigation", () => ({
  usePathname: () => pathname.value,
  useRouter: () => ({ back() {}, push() {}, replace() {}, refresh() {} }),
  useSearchParams: () => new URLSearchParams(""),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    rpc: async (fn: string, args?: unknown) => {
      rpcCalls.push(fn);
      rpcArgs[fn] = args;
      await slow.value[fn];
      return {
        data: fn === "get_suggested_people" ? suggested.value : fn === "get_trending_tags" ? trending.value : null,
        error: null,
      };
    },
    from: (table: string) => {
      tables.read.push(table);
      const result = { data: tables.rows[table] ?? [], error: null };
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "eq", "is", "order", "limit", "neq"]) chain[m] = () => chain;
      chain.then = (ok: (v: unknown) => unknown) => Promise.resolve(result).then(ok);
      return chain;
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
    for (const p of ["/home", "/p/123", "/search"]) {
      expect(asideShownOn(p), p).toBe(true);
    }
  });

  it("not on the stage, the inbox, a chat, the composer, settings or admin", () => {
    // Discover (DX3), the Marketplace (MZ2) and Activity (AY2) take the width for their own layouts.
    for (const p of ["/discover", "/marketplace", "/notifications", "/library", "/profile", "/u/mayo", "/shots", "/shots/1", "/messages", "/messages/abc", "/create", "/create/post", "/settings", "/admin", "/showcase/1"]) {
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
    tables.rows = {};
    tables.read.length = 0;
    trending.value = [];
    suggested.value = [
      { id: "me", display_name: "Me", username: "me", avatar_hue: 1, avatar_url: null },
      { id: "a", display_name: "Mayo", username: "mayo", avatar_hue: 2, avatar_url: null },
    ];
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

  it("keeps an empty column of the same width elsewhere, still marked, and asks the database for nothing", async () => {
    await render("/shots");
    const el = host.querySelector("[data-desktop-aside]") as HTMLElement | null;
    expect(el?.getAttribute("data-desktop-aside")).toBe("empty");
    expect(el?.style.width).toBe("var(--aside-w)");
    expect(el?.textContent).toBe("");
    expect(rpcCalls).toEqual([]);
    expect(tables.read).toEqual([]);
  });

  it("renders nothing at all on the admin desk, which takes the whole window", async () => {
    await render("/admin/reports");
    expect(host.innerHTML).toBe("");
  });

  it("hides its scrollbar", async () => {
    await render("/home");
    const cls = host.querySelector("aside")!.className.split(" ");
    expect(cls).toEqual(expect.arrayContaining(["[scrollbar-width:none]", "[&::-webkit-scrollbar]:hidden"]));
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

  it("keeps whichever answer comes second: tags or people", async () => {
    // Setting the first used to cancel the read still out (24 Dec 2026).
    trending.value = [{ tag: "nameplates", recent: 4, score: 3 }];
    for (const late of ["get_trending_tags", "get_suggested_people"]) {
      let answer = () => {};
      slow.value = { [late]: new Promise<void>((r) => (answer = r)) };
      await render("/home");
      await act(async () => {
        answer();
        for (let i = 0; i < 12; i++) await Promise.resolve();
      });
      expect(host.querySelectorAll('a[href^="/tag/"]'), late).toHaveLength(1);
      expect(host.querySelectorAll("[data-follow]"), late).toHaveLength(1);
      act(() => root!.unmount());
    }
    slow.value = {};
  });

  it("on a quiet day, shows the most used recent tags, titled as popular rather than trending", async () => {
    trending.value = [];
    tables.rows.posts = [{ hashtags: ["Loml", "hot"] }, { hashtags: ["loml"] }, { hashtags: null }];
    await render("/home");
    expect(tables.read).toContain("posts");
    expect(host.querySelector("#aside-trending")?.textContent).toBe("Popular tags");
    const links = [...host.querySelectorAll('a[href^="/tag/"]')].map((a) => [a.getAttribute("href"), a.textContent]);
    expect(links).toEqual([
      ["/tag/loml", "#loml2 posts"],
      ["/tag/hot", "#hot1 post"],
    ]);
  });

  const tagHrefs = () =>
    [...host.querySelectorAll('section[aria-labelledby="aside-trending"] a[href^="/tag/"]')].map((a) => a.getAttribute("href"));
  const toggle = () =>
    [...host.querySelectorAll('section[aria-labelledby="aside-trending"] button')].find((b) => /See more|Show less/.test(b.textContent ?? "")) as HTMLButtonElement | undefined;

  it("shows three tags, and See more opens the card in place to ten at most, Show less folds it back", async () => {
    const twelve = "abcdefghijkl".split("");
    trending.value = twelve.map((tag) => ({ tag, recent: 2, score: 1 }));
    await render("/home");
    expect(rpcArgs.get_trending_tags).toEqual({ p_limit: 10 });
    expect(tagHrefs()).toEqual(["/tag/a", "/tag/b", "/tag/c"]);
    expect(toggle()?.textContent).toBe("See more");
    expect(toggle()?.getAttribute("aria-expanded")).toBe("false");
    await act(async () => toggle()!.click());
    expect(tagHrefs()).toEqual(twelve.slice(0, 10).map((t) => `/tag/${t}`));
    expect(toggle()?.textContent).toBe("Show less");
    expect(toggle()?.getAttribute("aria-expanded")).toBe("true");
    await act(async () => toggle()!.click());
    expect(tagHrefs()).toEqual(["/tag/a", "/tag/b", "/tag/c"]);
  });

  it("offers no See more when three or fewer tags exist", async () => {
    trending.value = ["a", "b", "c"].map((tag) => ({ tag, recent: 2, score: 1 }));
    await render("/home");
    expect(tagHrefs().length).toBe(3);
    expect(toggle()).toBeUndefined();
  });

  it("on a quiet day too, three popular tags, ten when opened", async () => {
    trending.value = [];
    tables.rows.posts = [{ hashtags: "abcdefghijkl".split("") }];
    await render("/home");
    expect(tagHrefs().length).toBe(3);
    await act(async () => toggle()!.click());
    expect(tagHrefs().length).toBe(10);
  });

  it("does not read posts when today has trending tags", async () => {
    trending.value = [{ tag: "nameplates", recent: 4, score: 3 }];
    await render("/home");
    expect(host.querySelector("#aside-trending")?.textContent).toBe("Trending");
    expect(tables.read).not.toContain("posts");
  });

  it("leaves the card out only when nothing recent is tagged at all", async () => {
    trending.value = [];
    tables.rows.posts = [{ hashtags: [] }, { hashtags: null }];
    await render("/home");
    expect(host.querySelector("#aside-trending")).toBeNull();
  });

  it("when the suggestion RPC has nobody, suggests the newest people the viewer does not follow", async () => {
    suggested.value = [];
    tables.rows.profiles = [
      { id: "me", display_name: "Me", username: "me", avatar_hue: 1, avatar_url: null },
      { id: "f1", display_name: "Followed", username: "f1", avatar_hue: 1, avatar_url: null },
      { id: "n1", display_name: "New", username: "n1", avatar_hue: 1, avatar_url: null },
      // On the excluded list (@devtestclaude): never suggested.
      { id: "7cb90d02-e11f-45b0-bad7-92a2e00232a1", display_name: "T", username: "t", avatar_hue: 1, avatar_url: null },
      { id: "n2", display_name: "Newer", username: "n2", avatar_hue: 1, avatar_url: null },
    ];
    tables.rows.follows = [{ following_id: "f1" }];
    await render("/home");
    const follows = [...host.querySelectorAll("[data-follow]")].map((b) => b.getAttribute("data-follow"));
    expect(follows).toEqual(["n1", "n2"]);
  });

  it("does not fall back when the RPC has someone", async () => {
    await render("/home");
    expect(tables.read).not.toContain("profiles");
  });

  it("carries the feed switch as a pill on Home, and nowhere else", async () => {
    await render("/home");
    const pill = host.querySelector('[data-feed-switch="pill"]');
    expect(pill).not.toBeNull();
    expect([...pill!.querySelectorAll("a")].map((a) => a.textContent)).toEqual(["For You", "Following"]);
    expect(pill!.className).toContain("rounded-[16px]");
    expect(pill!.className).not.toContain("rounded-full");
    act(() => root?.unmount());
    root = undefined;
    await render("/discover");
    expect(host.querySelector("[data-feed-switch]")).toBeNull();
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

describe("popularTags", () => {
  it("counts a tag once per post, case-folded, most used first, ties newest first", () => {
    expect(
      popularTags(
        [{ hashtags: ["B", "b", "a"] }, { hashtags: ["c"] }, { hashtags: ["a"] }, { hashtags: null }, { hashtags: [" "] }],
        5,
      ),
    ).toEqual([
      { tag: "a", count: 2 },
      { tag: "b", count: 1 },
      { tag: "c", count: 1 },
    ]);
  });

  it("stops at the limit", () => {
    expect(popularTags([{ hashtags: ["a", "b", "c"] }], 2).map((t) => t.tag)).toEqual(["a", "b"]);
  });
});

describe("peopleNotFollowed", () => {
  const p = (id: string) => ({ id });
  it("skips the viewer, the followed and the excluded, in order, up to the limit", () => {
    const out = peopleNotFollowed([p("me"), p("x"), p("f"), p("y"), p("z"), p("w")], ["f"], "me", (id) => id === "y", 2);
    expect(out.map((r) => r.id)).toEqual(["x", "z"]);
  });
});

describe("asideSpaceKeptOn", () => {
  it("everywhere, including the pages with no content for it, but the admin desk", () => {
    for (const p of ["/home", "/shots", "/messages/abc", "/create", "/settings", "/administer"]) expect(asideSpaceKeptOn(p), p).toBe(true);
    for (const p of ["/admin", "/admin/reports"]) expect(asideSpaceKeptOn(p), p).toBe(false);
  });
});
