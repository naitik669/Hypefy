import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { FEED_TABS, FEED_TAB_EMPTY, asFeedTab } from "@hypefy/core/feed-tabs";

/**
 * Following and Hype buddies on the phone (30 Dec 2026).
 *
 * The audit's worst finding on the app: both feeds existed on the website
 * and there was no way to reach either one from the phone at all.
 */
const code = (path: string) =>
  readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
const BAR = code("apps/mobile/src/TopBar.tsx");
const HOME = code("apps/mobile/app/(tabs)/home.tsx");
const LOAD = code("apps/mobile/src/feed/load.ts");

describe("the three feeds", () => {
  it("are named once, for both clients", () => {
    expect(FEED_TABS.map((t) => t.value)).toEqual(["foryou", "following", "hypers"]);
    expect(FEED_TABS.map((t) => t.label)).toEqual(["For You", "Following", "Hype buddies"]);
    expect(code("src/components/layout/FeedTabDropdown.tsx")).toContain("const OPTIONS = FEED_TABS;");
  });

  it("and anything else is For You, however it arrives", () => {
    expect(asFeedTab("hypers")).toBe("hypers");
    expect(asFeedTab("favourite")).toBe("foryou");
    expect(asFeedTab(null)).toBe("foryou");
    expect(code("src/components/layout/FeedTabDropdown.tsx")).toContain('asFeedTab(params.get("feed"))');
  });

  it("each says its own thing when it is empty", () => {
    expect(FEED_TAB_EMPTY.following.title).toBe("Nothing from the people you follow");
    expect(FEED_TAB_EMPTY.hypers.title).toBe("No Hype buddies yet");
    expect(HOME).toContain("{FEED_TAB_EMPTY[tab].title}");
    expect(HOME).toContain("{FEED_TAB_EMPTY[tab].body}");
  });
});

describe("the switcher", () => {
  it("is the wordmark, on Home only", () => {
    expect(BAR).toContain('const onHome = path === "/" || path === "/home";');
    expect(BAR).toContain("{onHome ? (");
    expect(BAR).toContain("onPress={() => setOpen(true)}");
    expect(BAR).toContain("<ChevronDown size={16}");
  });

  it("says which feed you are on, in the label as well as the word", () => {
    expect(BAR).toContain("accessibilityLabel={`Feed: ${FEED_TABS.find((t) => t.value === tab)?.label}. Switch it`}");
    expect(BAR).toContain('{tab === "foryou" ? "Hypefy" : FEED_TABS.find((t) => t.value === tab)?.label}');
  });

  it("offers all three, ticks the one you are on, and switches on a tap", () => {
    expect(BAR).toContain("{FEED_TABS.map((option) => (");
    expect(BAR).toContain("accessibilityState={{ selected: option.value === tab }}");
    expect(BAR).toContain("feedTab.set(option.value);");
    expect(BAR).toContain("{option.value === tab && <Check size={15}");
  });
});

describe("what each tab reads", () => {
  it("the scoped tabs are newest first, nobody ranked, and never yourself", () => {
    const fn = LOAD.slice(LOAD.indexOf("export async function loadScoped"), LOAD.indexOf("export async function hypersOf"));
    expect(fn).toContain('.order("created_at", { ascending: false })');
    expect(fn).not.toContain("rankBatch");
    expect(fn).toContain("id !== userId");
    expect(fn).toContain("SCOPED_PAGE");
  });

  it("a failed page says so rather than claiming the feed is empty", () => {
    const fn = LOAD.slice(LOAD.indexOf("export async function loadScoped"), LOAD.indexOf("export async function hypersOf"));
    expect(fn).toContain("return null;");
    expect(HOME).toContain("showing?.failed ? (");
    expect(HOME).toContain("<Text style={base.title}>That did not load</Text>");
  });

  it("they leave out the same people For You does", () => {
    expect(LOAD).toContain("isQuieted(p, \"post\", { muted: blocked as Set<string>");
    expect(HOME).toContain("blocked, new Set()");
    expect(HOME).toContain("blocked: context.blocked ?? new Set<string>(),");
  });

  it("Hype buddies are read from the list the website writes", () => {
    const fn = LOAD.slice(LOAD.indexOf("export async function hypersOf"));
    expect(fn).toContain('.from("close_friends")');
    expect(fn).toContain('.select("friend_id")');
    expect(fn).toContain("FOLLOW_CAP");
  });

  it("the Shows row and the warm-up card stay on For You", () => {
    expect(HOME).toContain('tab === "foryou" ? (');
    expect(HOME).toContain("<ShowsRow own={ring?.own ?? null}");
  });
});

/** The store, run: the bar and the screen are not each other's parents. */
describe("where the chosen tab lives", () => {
  it("tells everyone watching, and only when it changes", async () => {
    const { feedTab } = await import("../apps/mobile/src/feed/tab");
    const told = vi.fn();
    const stop = feedTab.subscribe(told);
    expect(feedTab.get()).toBe("foryou");
    feedTab.set("following");
    expect(feedTab.get()).toBe("following");
    expect(told).toHaveBeenCalledTimes(1);
    feedTab.set("following");
    expect(told).toHaveBeenCalledTimes(1);
    stop();
    feedTab.set("hypers");
    expect(told).toHaveBeenCalledTimes(1);
    feedTab.set("foryou");
  });
});

/** The read itself, driven: it takes its client, so the test is the caller. */
describe("one page of a scoped feed", () => {
  function db(answer: { data: unknown[] | null; error: unknown }) {
    const seen: { table: string; calls: string[] } = { table: "", calls: [] };
    const builder: Record<string, unknown> = {};
    for (const m of ["select", "in", "order", "limit", "lt", "eq"]) {
      builder[m] = (...args: unknown[]) => {
        seen.calls.push(`${m}:${args.map((a) => (Array.isArray(a) ? a.join("|") : JSON.stringify(a))).join(",")}`);
        return builder;
      };
    }
    builder.then = (ok: (v: unknown) => void) => Promise.resolve(answer).then(ok);
    return { seen, client: { from: (t: string) => ((seen.table = t), builder) } as never };
  }

  const post = (id: string, at: string) => ({
    id,
    user_id: "nia",
    created_at: at,
    body: "hello",
    profiles: { username: "nia", display_name: "Nia" },
  });

  it("asks for those people's posts, newest first, a page at a time", async () => {
    const { loadScoped, SCOPED_PAGE } = await import("../apps/mobile/src/feed/load");
    const { seen, client } = db({ data: [post("a", "2026-12-30T09:00:00Z")], error: null });
    const got = await loadScoped(client, "me", ["nia", "leo", "me"], null, new Set(), new Set());
    expect(seen.table).toBe("posts");
    expect(seen.calls).toContain('in:"user_id",nia|leo');
    expect(seen.calls).toContain(`limit:${SCOPED_PAGE}`);
    expect(seen.calls.some((c) => c.startsWith("lt:"))).toBe(false);
    expect(got?.posts.map((p) => p.id)).toEqual(["a"]);
    // A short page is the end of this feed.
    expect(got?.done).toBe(true);
  });

  it("pages from the oldest card it already holds", async () => {
    const { loadScoped } = await import("../apps/mobile/src/feed/load");
    const { seen, client } = db({ data: [], error: null });
    await loadScoped(client, "me", ["nia"], "2026-12-29T08:00:00Z", new Set(), new Set());
    expect(seen.calls).toContain('lt:"created_at","2026-12-29T08:00:00Z"');
  });

  it("asks nothing when the scope is only you, and says there is nothing", async () => {
    const { loadScoped } = await import("../apps/mobile/src/feed/load");
    const { seen, client } = db({ data: [post("a", "x")], error: null });
    expect(await loadScoped(client, "me", ["me"], null, new Set(), new Set())).toEqual({ posts: [], done: true });
    expect(seen.table).toBe("");
  });

  it("a refused read is null, which is not an empty feed", async () => {
    const { loadScoped } = await import("../apps/mobile/src/feed/load");
    const { client } = db({ data: null, error: { message: "nope" } });
    expect(await loadScoped(client, "me", ["nia"], null, new Set(), new Set())).toBeNull();
  });

  it("and a blocked author's post does not come through it", async () => {
    const { loadScoped } = await import("../apps/mobile/src/feed/load");
    const { client } = db({ data: [post("a", "2026-12-30T09:00:00Z")], error: null });
    const got = await loadScoped(client, "me", ["nia"], null, new Set(["nia"]), new Set());
    expect(got?.posts).toEqual([]);
  });
});
