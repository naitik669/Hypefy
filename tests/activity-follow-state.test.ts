// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { lookupFollowStates, mergeFollowStates, followRowActors } from "@/lib/activity-follow";

/**
 * A "started following you" row says where you stand with that person now.
 *
 * Naitik, 2 Dec 2026: AMAN's row said Follow although he follows Aman, so
 * it read as if he had unfollowed him. The page did look the answer up, but
 * after the row had drawn, and FollowButton read its starting state once
 * and never again. Rows from older pages and from realtime were never
 * looked up at all.
 *
 * Driven end to end: the real page, rendered, against a fake database.
 */

const ME = "me";
const AMAN = "aman";
const PRIYA = "priya";
const OLD = "old-friend";

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({
  follows: [] as Row[],
  follow_requests: [] as Row[],
  page1: [] as Row[],
  page2: [] as Row[],
  failFollows: false,
  /** Holds the follows lookup until released, to draw the row before it answers. */
  gate: null as null | Promise<void>,
}));
const live: { push: null | ((p: { new: Row }) => unknown) } = { push: null };
type IoCb = (e: { isIntersecting: boolean }[]) => void;
const io = vi.hoisted(() => ({ cbs: [] as ((e: { isIntersecting: boolean }[]) => void)[] }));

function query(table: string) {
  const f: { eq: Record<string, unknown>; in: Record<string, unknown[]>; lt?: unknown } = { eq: {}, in: {} };
  const q: Record<string, unknown> = {};
  const self = () => q;
  for (const m of ["select", "order", "limit", "update", "maybeSingle"]) q[m] = self;
  q.eq = (c: string, v: unknown) => ((f.eq[c] = v), q);
  q.in = (c: string, v: unknown[]) => ((f.in[c] = v), q);
  q.lt = (_c: string, v: unknown) => ((f.lt = v), q);
  q.then = (res: (r: unknown) => unknown, rej?: (e: unknown) => unknown) =>
    answer(table, f).then(res, rej);
  return q;
}
async function answer(table: string, f: { eq: Record<string, unknown>; in: Record<string, unknown[]>; lt?: unknown }) {
  const match = (rows: Row[]) =>
    rows.filter(
      (r) =>
        Object.entries(f.eq).every(([k, v]) => r[k] === v) &&
        Object.entries(f.in).every(([k, v]) => v.includes(r[k])),
    );
  if (table === "notifications") return { data: f.lt ? db.page2 : db.page1, error: null };
  if (table === "follows") {
    if (db.gate) await db.gate;
    return db.failFollows ? { data: null, error: { message: "boom" } } : { data: match(db.follows), error: null };
  }
  if (table === "follow_requests") return { data: match(db.follow_requests), error: null };
  return { data: [], error: null };
}

const client = {
  from: query,
  rpc: async () => ({ data: null, error: null }),
  auth: { getUser: async () => ({ data: { user: { id: ME } } }) },
  channel: () => {
    const ch = {
      on: (_e: string, _f: unknown, cb: (p: { new: Row }) => unknown) => ((live.push = cb), ch),
      subscribe: () => ch,
    };
    return ch;
  },
  removeChannel() {},
};

vi.mock("@/lib/supabase/client", () => ({ createClient: () => client }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push() {}, back() {}, replace() {}, refresh() {} }),
  usePathname: () => "/notifications",
}));
vi.mock("@/components/ui/ToastProvider", () => ({ useToast: () => () => {} }));
vi.mock("@/components/pwa/PushNudge", () => ({ PushNudge: () => null }));

function followNotif(id: string, actor: string, name: string, hoursAgo = 2): Row {
  return {
    id,
    type: "follow",
    target_type: null,
    target_id: null,
    actor_id: actor,
    body: "started following you",
    is_read: true,
    created_at: new Date(Date.now() - hoursAgo * 3600_000).toISOString(),
    actor: { display_name: name, username: name.toLowerCase(), avatar_hue: 100, avatar_url: null },
  };
}

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  db.follows = [];
  db.follow_requests = [];
  db.page1 = [];
  db.page2 = [];
  db.failFollows = false;
  db.gate = null;
  io.cbs = [];
  (globalThis as unknown as { IntersectionObserver: unknown }).IntersectionObserver = class {
    constructor(private cb: IoCb) {}
    observe() {
      io.cbs.push(this.cb);
    }
    unobserve() {}
    disconnect() {
      io.cbs = io.cbs.filter((c) => c !== this.cb);
    }
  };
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

async function renderPage() {
  const { default: Page } = await import("@/app/(app)/notifications/page");
  await act(async () => root.render(createElement(Page)));
  // Let the follow-state lookup land.
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

/** The visible word on the follow button in the row naming `name`. */
function buttonFor(name: string): string | null {
  const row = [...host.querySelectorAll("a")].find((a) => a.textContent?.includes(name));
  const btn = row?.querySelector("button[data-follow-button]") ?? null;
  if (!btn) return null;
  const shown = [...btn.querySelectorAll("span[aria-hidden='false']")];
  return shown.map((s) => s.textContent).join("");
}

describe("the follow row on Activity", () => {
  it("says Following for somebody you already follow", async () => {
    db.follows = [{ follower_id: ME, following_id: AMAN }];
    db.page1 = [followNotif("n1", AMAN, "AMAN")];
    await renderPage();
    expect(buttonFor("AMAN")).toBe("Following");
  });

  it("says Follow for somebody you don't", async () => {
    db.page1 = [followNotif("n1", AMAN, "AMAN")];
    await renderPage();
    expect(buttonFor("AMAN")).toBe("Follow");
  });

  it("says Requested while your request to a private account is pending", async () => {
    db.follow_requests = [{ requester_id: ME, target_id: PRIYA }];
    db.page1 = [followNotif("n1", PRIYA, "Priya")];
    await renderPage();
    expect(buttonFor("Priya")).toBe("Requested");
  });

  it("draws no button until the answer is in, rather than a Follow that may be wrong", async () => {
    let release!: () => void;
    db.gate = new Promise<void>((r) => (release = r));
    db.follows = [{ follower_id: ME, following_id: AMAN }];
    db.page1 = [followNotif("n1", AMAN, "AMAN")];
    await renderPage();
    expect(host.textContent).toContain("AMAN");
    expect(buttonFor("AMAN")).toBeNull();
    await act(async () => {
      release();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(buttonFor("AMAN")).toBe("Following");
  });

  it("and draws none at all if the lookup fails, rather than calling everyone unfollowed", async () => {
    db.failFollows = true;
    db.follows = [{ follower_id: ME, following_id: AMAN }];
    db.page1 = [followNotif("n1", AMAN, "AMAN")];
    await renderPage();
    expect(host.textContent).toContain("AMAN");
    expect(buttonFor("AMAN")).toBeNull();
  });

  it("looks up rows from older pages too", async () => {
    db.follows = [{ follower_id: ME, following_id: OLD }];
    db.page1 = Array.from({ length: 50 }, (_, i) => ({
      ...followNotif(`p${i}`, `x${i}`, `Person${i}x`, 1),
      type: "hype",
      body: "hyped your post",
    }));
    db.page2 = [followNotif("old", OLD, "Oldfriend", 24 * 30)];
    await renderPage();
    expect(io.cbs.length).toBeGreaterThan(0);
    await act(async () => {
      for (const cb of [...io.cbs]) cb([{ isIntersecting: true }]);
      await new Promise((r) => setTimeout(r, 0));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(buttonFor("Oldfriend")).toBe("Following");
  });

  it("looks up a follow that arrives live", async () => {
    db.follows = [{ follower_id: ME, following_id: AMAN }];
    await renderPage();
    expect(live.push).not.toBeNull();
    const { actor: _a, ...row } = followNotif("live1", AMAN, "AMAN", 0);
    await act(async () => {
      await live.push!({ new: row });
      await new Promise((r) => setTimeout(r, 0));
    });
    // The fake profiles table is empty, so the row has no name; find it by
    // what it says instead.
    const btn = [...host.querySelectorAll("a")]
      .find((a) => a.textContent?.includes("started following you"))
      ?.querySelector("button[data-follow-button] span[aria-hidden='false']");
    expect(btn?.textContent).toBe("Following");
  });

  it("follows a change made elsewhere in the same visit", async () => {
    db.follows = [{ follower_id: ME, following_id: AMAN }];
    db.page1 = [followNotif("n1", AMAN, "AMAN")];
    await renderPage();
    expect(buttonFor("AMAN")).toBe("Following");
    // Unfollowed from a card or a profile sheet: FollowButton announces it.
    await act(async () => {
      window.dispatchEvent(new CustomEvent("hypefy:follow", { detail: { target: AMAN, state: "none" } }));
    });
    expect(buttonFor("AMAN")).toBe("Follow");
    await act(async () => {
      window.dispatchEvent(new CustomEvent("hypefy:follow", { detail: { target: AMAN, state: "following" } }));
    });
    expect(buttonFor("AMAN")).toBe("Following");
  });
});

describe("lookupFollowStates", () => {
  const fake = () => ({ from: query });

  it("answers for every id asked, following beating a stale request", async () => {
    db.follows = [{ follower_id: ME, following_id: AMAN }];
    db.follow_requests = [
      { requester_id: ME, target_id: PRIYA },
      { requester_id: ME, target_id: AMAN },
    ];
    expect(await lookupFollowStates(fake(), ME, [AMAN, PRIYA, OLD])).toEqual({
      [AMAN]: "following",
      [PRIYA]: "requested",
      [OLD]: "none",
    });
  });

  it("only counts follows that are yours", async () => {
    db.follows = [{ follower_id: "someone-else", following_id: AMAN }];
    expect(await lookupFollowStates(fake(), ME, [AMAN])).toEqual({ [AMAN]: "none" });
  });

  it("is null when a table can't be read", async () => {
    db.failFollows = true;
    expect(await lookupFollowStates(fake(), ME, [AMAN])).toBeNull();
  });
});

describe("mergeFollowStates", () => {
  it("replaces what a lookup covers, so an unfollow elsewhere shows on refresh", () => {
    expect(mergeFollowStates({ [AMAN]: "following", [PRIYA]: "following" }, { [AMAN]: "none" })).toEqual({
      [AMAN]: "none",
      [PRIYA]: "following",
    });
  });

  it("keeps what it had when the lookup failed", () => {
    const prev = { [AMAN]: "following" as const };
    expect(mergeFollowStates(prev, null)).toBe(prev);
  });
});

describe("followRowActors", () => {
  it("each follow-row actor once, and nobody else", () => {
    expect(
      followRowActors([
        { type: "follow", actor_id: AMAN },
        { type: "follow_accepted", actor_id: AMAN },
        { type: "follow", actor_id: PRIYA },
        { type: "hype", actor_id: OLD },
        { type: "follow", actor_id: null },
      ]),
    ).toEqual([AMAN, PRIYA]);
  });
});

describe("FollowButton takes a late answer", () => {
  it("adopts a starting state its parent learns after drawing it", async () => {
    const { FollowButton } = await import("@/components/profile/FollowButton");
    const draw = (initialFollowing: boolean, initialRequested = false) =>
      act(async () =>
        root.render(createElement(FollowButton, { targetUserId: AMAN, initialFollowing, initialRequested, variant: "inline" })),
      );
    const word = () =>
      [...host.querySelectorAll("button[data-follow-button] span[aria-hidden='false']")].map((s) => s.textContent).join("");
    await draw(false);
    expect(word()).toBe("Follow");
    await draw(true);
    expect(word()).toBe("Following");
    await draw(false, true);
    expect(word()).toBe("Requested");
  });
});

describe("the inline button's shape", () => {
  // Styles can't be run, so this reads the source — with comments stripped
  // so a note mentioning a class can't satisfy or trip the check.
  it("is the house rounded square, like every other FollowButton, not a pill", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/components/profile/FollowButton.tsx", "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|[^:])\/\/.*$/gm, "$1");
    const inline = src.match(/variant === "inline"\s*\?\s*"([^"]*)"/);
    expect(inline).not.toBeNull();
    expect(inline![1].split(/\s+/)).toContain("rounded-[10px]");
    expect(src).not.toContain("rounded-pill");
  });
});
