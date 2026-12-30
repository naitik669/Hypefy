// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { didFirstThing, firstThings, isNewAccount, loadFirstState, wantsFirstThings } from "@hypefy/core/first-things";
import { wordDifferences } from "./helpers/screen-words";

/** The first days: "Make it yours" at the top of Home, and the hello in Activity (29 Dec 2026). */
const live = vi.hoisted(() => ({
  rows: {} as Record<string, unknown[]>,
  refused: "" as string,
  hideError: null as unknown,
  hides: [] as unknown[],
  toasts: [] as string[],
  user: { id: "me", created_at: new Date().toISOString() },
}));
vi.mock("@/lib/supabase/client", () => {
  const from = (table: string) => {
    const answer = () => (table === live.refused ? { data: null, error: { message: "no" } } : { data: live.rows[table] ?? [], error: null });
    const q = {
      select: () => q,
      eq: () => q,
      limit: (n: number) => Promise.resolve({ ...answer(), data: answer().data?.slice(0, n) ?? null }),
      maybeSingle: () => Promise.resolve({ data: { display_name: "Elena Kowalska", username: "elena.k" }, error: null }),
    };
    return q;
  };
  const client = {
    from,
    auth: {
      getUser: async () => ({ data: { user: live.user } }),
      updateUser: async (change: unknown) => (live.hides.push(change), { error: live.hideError }),
    },
  };
  return { createClient: () => client };
});
vi.mock("@/components/ui/ToastProvider", () => ({ useToast: () => (words: string) => live.toasts.push(words) }));
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: unknown }) => createElement("a", { href, ...rest }, children as never) }));

let host: HTMLElement;
let root: Root;
const NOTHING = { followed: 0, hyped: false, posted: false };
const DAY = 24 * 60 * 60 * 1000;
beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  live.rows = {};
  live.refused = "";
  live.hideError = null;
  live.hides.length = live.toasts.length = 0;
  live.user = { id: "me", created_at: new Date().toISOString() };
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("what a new account is offered", () => {
  it("for a week, unless they hid it", () => {
    const now = Date.now();
    const made = (ago: number) => new Date(now - ago).toISOString();
    expect(isNewAccount({ created_at: made(6 * DAY) }, now)).toBe(true);
    expect(isNewAccount({ created_at: made(8 * DAY) }, now)).toBe(false);
    expect(wantsFirstThings({ created_at: made(DAY) }, now)).toBe(true);
    expect(wantsFirstThings({ created_at: made(8 * DAY) }, now)).toBe(false);
    expect(wantsFirstThings({ created_at: made(DAY), user_metadata: { first_things_hidden: true } }, now)).toBe(false);
  });

  it("each is ticked by itself, and all three done is no card at all", () => {
    const done = (s: Parameters<typeof firstThings>[0]) => firstThings(s).filter((r) => r.done).map((r) => r.key);
    expect(done(NOTHING)).toEqual([]);
    expect(done({ followed: 2, hyped: true, posted: false })).toEqual(["hype"]);
    expect(firstThings({ followed: 2, hyped: false, posted: false })[0].sub).toBe("2 of 3 so far.");
    expect(done({ followed: 3, hyped: false, posted: true })).toEqual(["follow", "post"]);
    expect(firstThings({ followed: 3, hyped: true, posted: true })).toEqual([]);
  });
});

describe("the card on Home", () => {
  const open = async (initial = NOTHING) => {
    const { FirstThings } = await import("@/components/home/FirstThings");
    await act(async () => root.render(createElement(FirstThings, { userId: "me", name: "Elena Kowalska", initial })));
  };
  const card = () => host.querySelector("[data-first-things]");

  it("a Show or a Shot counts as posting, and a refused read says nothing", async () => {
    const { createClient } = await import("@/lib/supabase/client");
    const read = () => loadFirstState(createClient() as never, "me");
    for (const table of ["posts", "shots", "shows"]) {
      live.rows = { [table]: [{ id: "1" }] };
      expect((await read())?.posted, table).toBe(true);
    }
    live.rows = { follows: [1, 2, 3, 4, 5], hypes: [1] };
    expect(await read()).toEqual({ followed: 3, hyped: true, posted: false });
    vi.spyOn(console, "error").mockImplementation(() => {});
    live.refused = "hypes";
    expect(await read()).toBeNull();
  });

  it("ticks a row the moment it happens, and leaves once all are done", async () => {
    await open();
    expect(card()!.textContent).toContain("Make it yours, Elena");
    expect([...host.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual(["/people", "/create/post"]);
    live.rows = { follows: [1, 2, 3], hypes: [1] };
    await act(async () => didFirstThing());
    expect([...host.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual(["/create/post"]);
    live.rows.shows = [1];
    await act(async () => didFirstThing());
    expect(card()).toBeNull();
  });

  it("brings the first post up for the one that is done in the feed", async () => {
    const post = document.createElement("div");
    post.dataset.feedAnchor = "p1";
    const seen: unknown[] = [];
    post.scrollIntoView = (how) => void seen.push(how);
    document.body.appendChild(post);
    await open();
    await act(async () => [...host.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Hype a post"))!.click());
    expect(seen).toEqual([{ behavior: "smooth", block: "center" }]);
    post.remove();
  });

  it("hides for good, on the account, and comes back when that did not save", async () => {
    await open();
    const x = () => host.querySelector('[aria-label="Hide this"]') as HTMLButtonElement;
    live.hideError = { message: "no" };
    await act(async () => x().click());
    expect(card()).not.toBeNull();
    expect(live.toasts).toEqual(["Couldn't hide that. Try again."]);
    live.hideError = null;
    await act(async () => x().click());
    expect(card()).toBeNull();
    expect(live.hides[1]).toEqual({ data: { first_things_hidden: true } });
  });
});

describe("the hello in Activity", () => {
  const open = async () => {
    const { WelcomeRow } = await import("@/components/notifications/WelcomeRow");
    await act(async () => root.render(createElement(WelcomeRow)));
  };
  it("greets a new account by name, and nobody else", async () => {
    await open();
    expect(host.textContent).toBe("Welcome to Hypefy, Elena. Hypes, follows and comments land here.");
    live.user = { id: "me", created_at: new Date(Date.now() - 8 * DAY).toISOString() };
    await act(async () => root.unmount());
    root = createRoot(host);
    await open();
    expect(host.textContent).toBe("");
  });
});

describe("the phone has them too", () => {
  const strip = (p: string) => readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1").replace(/^import .*$/gm, "");
  it("in the same words", () => {
    for (const [web, phone] of [
      ["src/components/home/FirstThings.tsx", "apps/mobile/src/home/FirstThings.tsx"],
      ["src/components/notifications/WelcomeRow.tsx", "apps/mobile/src/notifications/WelcomeRow.tsx"],
    ]) {
      const diff = wordDifferences([web], [phone]);
      expect({ web: diff.web, phone: diff.phone }, web).toEqual({ web: [], phone: [] });
      expect(diff.shared, web).toBeGreaterThan(0);
    }
  });

  it("drawn on both screens, and told of a hype and a follow on both", () => {
    expect(strip("src/app/(app)/home/page.tsx")).toMatch(/wantsFirstThings\(user\) \? loadFirstState\(supabase, user\.id\) : null[\s\S]*\{firstState && <FirstThings /);
    // 30 Dec 2026: on For You, which is the tab it belongs to.
    expect(strip("apps/mobile/app/(tabs)/home.tsx")).toMatch(/tab === "foryou" \? \(\s*<View onLayout=\{\(e\) => void \(above\.current = e\.nativeEvent\.layout\.height\)\}>\s*<ShowsRow[^>]*\/>\s*<FirstThings toFirstPost=\{toFirstPost\} \/>/);
    expect(strip("apps/mobile/src/home/FirstThings.tsx")).toMatch(/if \(!user \|\| !wantsFirstThings\(user\)\) \{/);
    expect(strip("src/app/(app)/notifications/page.tsx")).toMatch(/<PushNudge \/>\s*<WelcomeRow \/>/);
    expect(strip("apps/mobile/app/notifications.tsx")).toMatch(/<PushNudge \/>\s*<WelcomeRow \/>/);
    expect(strip("src/components/feed/FeedCard.tsx")).toMatch(/if \(next\.hyped\) didFirstThing\(\);/);
    expect(strip("apps/mobile/src/feed/useHype.ts")).toMatch(/if \(next\.hyped\) didFirstThing\(\);/);
    // The feed's own hype, which is not the Shots reel's (testers, 29 Dec 2026).
    expect(strip("apps/mobile/src/feed/useMarks.ts")).toMatch(/if \(now\.hyped\) didFirstThing\(\);/);
    const phone = strip("apps/mobile/src/home/FirstThings.tsx");
    expect(phone).toMatch(/row\.key === "hype" \? toFirstPost : GO\[row\.key\]/);
    expect(phone).toContain('router.push("/create/post")');
    expect(strip("apps/mobile/app/(tabs)/home.tsx")).toMatch(/if \(items\.length > 0\) list\.current\?\.scrollToOffset\(\{ offset: above\.current,/);
    expect(strip("src/components/profile/FollowButton.tsx")).toMatch(/announce\(settleFollow\(data\)\);\s*didFirstThing\(\);/);
    expect(strip("apps/mobile/src/feed/useMarks.ts")).toMatch(/if \(action === "follow_user"\) didFirstThing\(\);/);
  });
});
