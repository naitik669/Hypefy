// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { nextReelPage, reelFrom, type ShotsQuery } from "@hypefy/core/shot-queue";
import { reelExclusions } from "@hypefy/core/reel-people";
import { shotAfter } from "@hypefy/core/shot-dismiss";
import type { Reel } from "@/components/shots/ReelsFeed";

/**
 * Muted and blocked people leave the Shots reel at once and stay gone, and
 * no Shot is skipped past the first page. Run through the real reel: the
 * fault was that it kept its own copy of the list, so asking the server to
 * redraw it changed nothing on screen.
 */

type Row = Reel & { removed_at: null };
const at = (n: number) => new Date(Date.UTC(2026, 11, 1) - n * 3_600_000).toISOString();
const row = (id: string, who: string, n: number, over: Partial<Reel> = {}): Row => ({
  id, user_id: who, media_url: `https://x/${id}.mp4`, poster_url: null, caption: `words of ${id}`, created_at: at(n),
  hype_count: 0, comment_count: 0, repost_count: 0, removed_at: null,
  hide_hype_count: false, hide_share_count: false, allow_rehype: true,
  profiles: { display_name: who, username: who, avatar_hue: 1, avatar_url: null }, ...over,
});

const world = vi.hoisted(() => ({
  table: [] as Record<string, unknown>[],
  rpc: {} as Record<string, { data: unknown; error: unknown }>,
  calls: [] as string[],
  hypeRead: { data: null as unknown, error: null as unknown },
  pageError: null as unknown,
}));
const toasts = vi.hoisted(() => [] as { text: string; action?: { label: string; onClick: () => void } }[]);
const nav = vi.hoisted(() => ({ left: 0, refreshed: 0 }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push() {}, replace() {}, refresh: () => { nav.refreshed += 1; }, back() {} }) }));
vi.mock("@/lib/safe-back", () => ({ safeBack: () => { nav.left += 1; } }));
vi.mock("@/lib/haptics", () => ({ haptics: { tap() {}, select() {}, success() {} } }));
vi.mock("@/components/ui/ToastProvider", () => ({ useToast: () => (text: string, _k?: string, action?: { label: string; onClick: () => void }) => void toasts.push({ text, action }) }));
vi.mock("@/components/feed/CommentsSheet", () => ({ CommentsSheet: () => null }));
vi.mock("@/components/feed/ShareSheet", () => ({ ShareSheet: () => null }));
vi.mock("@/components/feed/QuickShare", () => ({ ShareButton: () => null }));
vi.mock("@/components/saved/SaveMenus", () => ({ useSaveMenus: () => ({ handlers: {}, menus: null }) }));
vi.mock("@/lib/hype-proof", () => ({ hypersToDeck: () => [], fetchHypeProof: async () => new Map() }));
vi.mock("@/lib/use-rehype-deck", () => ({ useRehypeDeck: () => [] }));
vi.mock("@/lib/rehype", async (orig) => ({ ...(await orig<object>()), isRehyped: async () => false }));
vi.mock("@/components/feed/useAdSlots", () => ({ useAdFill: () => "off", useAdSlots: () => [] }));
vi.mock("@/lib/wide-shots", () => ({ useWideShots: () => false }));
vi.mock("@/lib/media-release-client", () => ({ releaseMedia: async () => {} }));
vi.mock("@/lib/came-back", () => ({ rememberHere() {}, resumeHere: () => null }));
/** The card a menu opens in, drawn flat: what each row runs is what matters here. */
vi.mock("@/components/shots/ShotSoundMenu", () => ({
  MoreGroup: (p: { children: unknown }) => p.children,
  MoreSwitch: () => null,
  MoreRow: (p: { label: string; onClick: () => void }) => createElement("button", { onClick: p.onClick }, p.label),
  ShotSoundMenu: (p: { onMute: () => void; more: unknown }) =>
    createElement("div", { "data-menu": true }, createElement("button", { onClick: p.onMute }, "Mute them"), p.more as never),
}));

/** The tables, in memory, answering the builder steps the reel asks for. */
function client() {
  const query = (table: string, rows: Record<string, unknown>[], write: string | null): unknown => {
    const q: Record<string, unknown> = {
      select: () => q,
      eq: (c: string, v: unknown) => query(table, table === "shots" ? rows.filter((r) => r[c] === v) : rows, write),
      lt: (c: string, v: string) => query(table, rows.filter((r) => (r[c] as string) < v), write),
      gt: (c: string, v: string) => query(table, rows.filter((r) => (r[c] as string) > v), write),
      is: () => q,
      order: () => query(table, [...rows].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))), write),
      limit: async (n: number) => (world.pageError ? { data: null, error: world.pageError } : { data: rows.slice(0, n), error: null }),
      maybeSingle: async () => (table === "hypes" ? world.hypeRead : { data: rows[0] ?? null, error: null }),
      delete: () => query(table, rows, "delete"),
      update: () => query(table, rows, "update"),
      then: (res: (v: unknown) => unknown) => {
        if (write) world.calls.push(`${write} ${table}`);
        return Promise.resolve({ data: rows, error: null }).then(res);
      },
    };
    return q;
  };
  return {
    from: (t: string) => query(t, t === "shots" ? world.table : [], null),
    rpc: async (fn: string) => {
      world.calls.push(fn);
      return world.rpc[fn] ?? { data: null, error: null };
    },
  };
}
const shared = client();
vi.mock("@/lib/supabase/client", () => ({ createClient: () => shared }));

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  HTMLMediaElement.prototype.play = (() => Promise.resolve()) as never;
  HTMLMediaElement.prototype.pause = () => {};
  Object.assign(world, { table: [], rpc: {}, hypeRead: { data: null, error: null }, pageError: null });
  world.calls.length = 0;
  toasts.length = 0;
  Object.assign(nav, { left: 0, refreshed: 0 });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
});
const settle = () => act(async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); });
async function open(reels: Reel[], props: Record<string, unknown> = {}) {
  const { ReelsFeed } = await import("@/components/shots/ReelsFeed");
  await act(async () => root.render(createElement(ReelsFeed, { reels, currentUserId: "me", ...props } as never)));
  await settle();
}
/** The slide the track stands on. */
function onScreen(): HTMLElement {
  const slide = [...host.querySelectorAll<HTMLElement>("div.absolute.inset-0")].find(
    (d) => d.style.transform.startsWith("translate3d(0, ") && !d.className.includes("pointer-events-none") && !d.className.includes("will-change"),
  );
  if (!slide) throw new Error("nothing on screen");
  return slide;
}
const words = () => host.textContent ?? "";
async function press(label: string, within: HTMLElement = onScreen()) {
  const b = [...within.querySelectorAll("button")].find((x) => x.textContent?.trim() === label || x.getAttribute("aria-label") === label);
  if (!b) throw new Error(`no "${label}" in ${within.textContent}`);
  await act(async () => b.click());
  await settle();
}
const swipe = () => press("Next Shot", host);

describe("muting or blocking someone from the reel", () => {
  const reels = () => [row("j1", "jay", 1), row("j2", "jay", 2), row("t1", "tara", 3), row("j3", "jay", 4), row("k1", "kai", 5)];

  it("Mute takes every Shot of theirs off at once, and lands on the next person's", async () => {
    await open(reels());
    await press("Mute them");
    expect(words()).not.toContain("@jay");
    expect(onScreen().textContent).toContain("words of t1");
    expect(nav.left).toBe(0);
  });

  it("Mute can be undone, which brings back the Shot you were on", async () => {
    world.rpc.mute_user = { data: null, error: null };
    await open(reels());
    await press("Mute them");
    const undo = toasts.at(-1)?.action;
    expect(undo?.label).toBe("Undo");
    await act(async () => undo!.onClick());
    await settle();
    expect(world.calls).toContain("delete muted_users");
    expect(onScreen().textContent).toContain("words of j1");
  });

  it("a mute that was refused takes nothing off", async () => {
    world.rpc.mute_user = { data: null, error: { message: "no" } };
    await open(reels());
    await press("Mute them");
    expect(onScreen().textContent).toContain("words of j1");
  });

  it("their Shots stay gone on the pages after it", async () => {
    world.table = [...Array.from({ length: 12 }, (_, i) => row(`jx${i}`, "jay", 10 + i)), row("k2", "kai", 40)];
    await open([row("j1", "jay", 1), row("t1", "tara", 3)]);
    await press("Mute them");
    await swipe();
    await swipe();
    expect(words()).not.toContain("@jay");
    expect(words()).toContain("words of k2");
  });
});

describe("every page asks who to leave out", () => {
  it("muted and blocked people, and hidden Shots, are left off later pages", async () => {
    world.rpc.feed_exclusions = { data: { muted: ["mo"], posts: [], shots: ["hid"] }, error: null };
    world.rpc.blocked_either_way = { data: ["bo"], error: null };
    world.table = [row("m9", "mo", 10), row("b9", "bo", 11), row("hid", "kai", 12), row("ok", "kai", 13)];
    await open([row("t1", "tara", 1)]);
    await swipe();
    expect(words()).toContain("words of ok");
    for (const gone of ["m9", "b9", "hid"]) expect(words()).not.toContain(`words of ${gone}`);
  });

  it("someone's own reel still shows them muted, never blocked", () => {
    const quiet = { muted: new Set(["mo"]), posts: new Set<string>(), shots: new Set(["s"]) };
    expect([...reelExclusions(new Set(["bo"]), quiet, "mo").muted]).toEqual(["bo"]);
    expect([...reelExclusions(new Set(["bo"]), quiet, "mo").shots]).toEqual([]);
    expect([...reelExclusions(new Set(["bo"]), quiet, null).muted].sort()).toEqual(["bo", "mo"]);
  });
});

describe("no Shot is skipped", () => {
  it("the next page starts after the newest ones, not after an old rehyped one", async () => {
    const old = row("old", "kai", 500, { _placed: true } as Partial<Reel>);
    world.table = [row("t1", "tara", 1), row("mid", "tara", 100), old];
    await open([row("t1", "tara", 1), old]);
    await swipe();
    await swipe();
    expect(onScreen().textContent).toContain("words of mid");
  });

  it("where it starts, and what it does when only placed Shots are held", () => {
    expect(reelFrom([])).toBeNull();
    expect(reelFrom([{ created_at: at(9), _placed: true }, { created_at: at(2) }, { created_at: at(5) }])).toBe(at(5));
    const now = new Date("2026-12-30T00:00:00Z");
    expect(reelFrom([{ created_at: at(9), _placed: true }], now)).toBe(now.toISOString());
  });

  const db = (rows: { id: string; created_at: string }[], error: unknown = null) => {
    let asked = 0;
    const from = () => ({ select: () => {
      let list = rows;
      const q = { is: () => q, eq: () => q, order: () => q, lt: (_c: string, v: string) => { list = list.filter((r) => r.created_at < v); return q; },
        limit: async (n: number) => { asked += 1; return { data: error ? null : list.slice(0, n), error }; } } as unknown as ShotsQuery;
      return q;
    } });
    return { from, get asked() { return asked; } };
  };

  it("reads past pages it leaves out whole, and carries on from what it read", async () => {
    const rows = Array.from({ length: 25 }, (_, i) => ({ id: `s${i}`, created_at: at(i) }));
    const d = db(rows);
    const got = await nextReelPage<{ id: string; created_at: string }>(d as never, "*", at(-1), null, (r) => Number(r.id.slice(1)) >= 15);
    expect(got.rows.map((r) => r.id)).toEqual(["s15", "s16", "s17", "s18", "s19"]);
    expect(got).toMatchObject({ from: at(19), last: false });
    expect(d.asked).toBe(2);
  });

  it("a refused page is not the end", async () => {
    const got = await nextReelPage(db([], { message: "down" }) as never, "*", at(3), null, () => true);
    expect(got).toMatchObject({ rows: [], from: at(3), last: false, error: { message: "down" } });
  });
});

describe("where the reel stands afterwards", () => {
  const post = (id: string, user_id: string) => ({ kind: "post", post: { id, user_id } });
  const slides = [post("a", "x"), { kind: "ad" }, post("b", "y"), post("c", "x"), { kind: "end" }];
  it("the next one kept, else the one before, else nothing", () => {
    expect(shotAfter(slides, 0, (p) => p.user_id === "x")).toBe("b");
    expect(shotAfter(slides, 3, (p) => p.user_id === "x")).toBe("b");
    expect(shotAfter(slides, 2, () => true)).toBeNull();
  });
});

describe("your own Shot, deleted or archived", () => {
  const mine = () => [row("m1", "me", 1), row("t1", "tara", 2), row("k1", "kai", 3)];

  it("Delete takes it off at once, keeps you in Shots, and Undo brings it back", async () => {
    vi.useFakeTimers();
    world.table = mine();
    await open(mine());
    await press("Delete Shot");
    expect(onScreen().textContent).toContain("words of t1");
    await act(async () => toasts.at(-1)!.action!.onClick());
    await settle();
    expect(onScreen().textContent).toContain("words of m1");
    await act(async () => { await vi.advanceTimersByTimeAsync(6000); });
    expect(world.calls).not.toContain("delete shots");

    await press("Delete Shot");
    await act(async () => { await vi.advanceTimersByTimeAsync(6000); });
    expect(world.calls).toContain("delete shots");
    expect(nav.left).toBe(0);
    expect(onScreen().textContent).toContain("words of t1");
  });

  it("Archive takes it off and stays in Shots", async () => {
    world.table = mine();
    world.rpc.set_shot_archived = { data: true, error: null };
    await open(mine());
    await press("Archive");
    expect(toasts.at(-1)?.text).toBe("Moved to your archive");
    expect(onScreen().textContent).toContain("words of t1");
    expect(nav.left).toBe(0);
  });
});

describe("a failure says so", () => {
  it("a refused page is asked for again, and never ends the reel", async () => {
    world.table = [row("t1", "tara", 1), row("k1", "kai", 9)];
    world.pageError = { message: "down" };
    await open([row("t1", "tara", 1), row("t2", "tara", 2), row("t3", "tara", 3)], { remember: true });
    await swipe();
    world.pageError = null;
    await swipe();
    expect(words()).toContain("words of k1");
  });

  it("a failed check for new Shots never reads as nothing new", async () => {
    await open([row("t1", "tara", 1)], { remember: true });
    await swipe(); // the end card
    world.pageError = { message: "down" };
    await swipe();
    expect(toasts.map((t) => t.text)).toEqual(["Couldn't check for new Shots. Try again."]);
    expect(words()).not.toContain("Nothing new");
  });

  it("a hype that did not go through is put back, and said", async () => {
    world.rpc.toggle_hype = { data: null, error: { message: "down" } };
    await open([row("t1", "tara", 1, { hype_count: 4 })]);
    await press("Hype, 4");
    expect(toasts.map((t) => t.text)).toEqual(["Couldn't hype. Try again."]);
    await press("Hype, 4");
  });

  it("a press before your own mark could be read never takes a hype away", async () => {
    world.hypeRead = { data: null, error: { message: "down" } };
    await open([row("t1", "tara", 1, { hype_count: 4 })]);
    // Still unreadable: nothing is sent, because it might be a take-back.
    await press("Hype, 4");
    expect(world.calls).not.toContain("toggle_hype");
    expect(toasts.map((t) => t.text)).toEqual(["Couldn't hype. Try again."]);
    // Readable now, and it was hyped all along: the star fills, nothing is sent.
    world.hypeRead = { data: { id: "h" }, error: null };
    await press("Hype, 4");
    expect(world.calls).not.toContain("toggle_hype");
    expect(host.querySelector(".text-hype")).not.toBeNull();
  });
});

describe("an edited caption", () => {
  it("is the one drawn on the Shot", async () => {
    world.table = [row("m1", "me", 1)];
    await open([row("m1", "me", 1)]);
    await press("Edit caption");
    const box = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Caption"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(box, "better words");
      box.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await press("Save caption", document.body);
    expect(onScreen().querySelector("[data-shot-words]")?.textContent).toContain("better words");
    expect(onScreen().querySelector("[data-shot-words]")?.textContent).not.toContain("words of m1");
  });
});

describe("what the author chose to hide", () => {
  const hidden = (who: string) => row("h1", who, 1, { hype_count: 7, repost_count: 3, hide_hype_count: true, hide_share_count: true, allow_rehype: false } as Partial<Reel>);
  const labels = () => [...onScreen().querySelectorAll("[data-shot-actions] button")].map((b) => b.getAttribute("aria-label"));

  it("no counts and no rehype for anyone else", async () => {
    world.table = [hidden("tara")];
    await open([hidden("tara")]);
    expect(labels()).toContain("Hype");
    expect(labels().join()).not.toMatch(/7|3|Rehype/);
  });

  it("the author still sees their own counts, and off means off for them too", async () => {
    world.table = [hidden("me")];
    await open([hidden("me")]);
    expect(labels()).toContain("Hype, 7");
    expect(labels().join()).not.toMatch(/Rehype/);
  });

  it("a Shot that came without its settings learns them, as a rehyped one does", async () => {
    world.table = [hidden("tara")];
    const bare = row("h1", "tara", 1, { hype_count: 7, hide_hype_count: undefined, allow_rehype: undefined });
    await open([bare]);
    expect(labels()).toContain("Hype");
  });
});

describe("signed out", () => {
  it("Hype and Comments say to sign in, and the buttons stay", async () => {
    world.table = [row("t1", "tara", 1)];
    await open([row("t1", "tara", 1)], { currentUserId: null });
    await press("Hype");
    await press("Comments");
    expect(toasts.map((t) => t.text)).toEqual(["Sign in to hype", "Sign in to comment"]);
    expect(world.calls).not.toContain("toggle_hype");
    expect(onScreen().querySelector("[data-shot-actions]")).not.toBeNull();
  });
});
