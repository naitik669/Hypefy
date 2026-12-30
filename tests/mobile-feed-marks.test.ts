import { act, createElement, useImperativeHandle, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { rowBox } from "@hypefy/core/hold-row";
import { centreOf, OFF, rowHeight, SHARE_HOLD_MS } from "../apps/mobile/src/share/quick";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * What you did to a post is still there when its card comes back (25 Dec
 * 2026). The list throws cards away as they scroll off, and each held its own
 * star, so a hyped post came back unlit and the next tap took the hype away.
 *
 * The real card, hooks, store and loaders, with React Native's parts swapped
 * for plain ones and a database whose answers the test gives out.
 */
type Props = Record<string, unknown> & { children?: ReactNode };
type Answer = { data: unknown; error: unknown };
const live = vi.hoisted(() => ({
  calls: [] as { fn: string; args: Record<string, unknown>; answer: (a: { data?: unknown; error?: unknown }) => void }[],
  went: [] as unknown[],
  layouts: [] as ((e: unknown) => void)[],
  /** The buttons that answer a hold, by name: a finger landing, and what follows it. */
  fingers: {} as Record<string, { lands: () => void; finger: Record<string, (e?: unknown) => unknown> }>,
  people: [] as unknown[],
}));

vi.mock("react-native", () => {
  const flat = (s: unknown): Record<string, unknown> => Object.assign({}, ...[s].flat(9).filter(Boolean).map((x) => x as object));
  const Box = ({ children, accessibilityLabel, accessibilityState, style, onLayout, finger, onTouchStart, ref }: Props) => {
    useImperativeHandle(ref as never, () => ({ measureInWindow: (f: (...at: number[]) => void) => f(200, 600, 40, 40) }));
    if (onLayout) live.layouts.push(onLayout as never);
    if (finger) {
      const held = { lands: onTouchStart as () => void, finger: finger as Record<string, (e?: unknown) => unknown> };
      live.fingers[accessibilityLabel as string] = held;
      const spot = { nativeEvent: { pageX: 210, pageY: 610 } };
      const tap = () => (held.lands(), held.finger.onPanResponderGrant(spot), held.finger.onPanResponderRelease(spot));
      return createElement("div", { role: "button", onClick: tap, "aria-label": accessibilityLabel as string, "aria-selected": (accessibilityState as { selected?: boolean }).selected }, children);
    }
    const s = typeof style === "function" ? {} : flat(style);
    return createElement("div", { "aria-label": accessibilityLabel as string, "data-w": s.width as string, "data-h": s.height as string }, children);
  };
  const Pressable = ({ children, onPress, accessibilityLabel, accessibilityState, disabled, style, onLongPress }: Props) => {
    const s = typeof style === "function" ? {} : flat(style);
    return createElement(
      "div",
      {
        role: "button",
        onClick: disabled ? undefined : (e: Event) => (e.stopPropagation(), (onPress as ((e: unknown) => void) | undefined)?.({ nativeEvent: { pageX: 0, pageY: 0 } })),
        onContextMenu: onLongPress as never,
        "aria-label": accessibilityLabel as string,
        "aria-selected": (accessibilityState as { selected?: boolean } | undefined)?.selected,
        "data-w": s.width as string,
        "data-h": s.height as string,
        "data-off": disabled ? "true" : undefined,
      },
      children,
    );
  };
  class Value {
    setValue() {}
    interpolate() {
      return 0;
    }
  }
  const run = () => ({ start: (done?: () => void) => done?.(), stop() {} });
  const Text = ({ children, onPress, numberOfLines }: Props) =>
    createElement("span", { onClick: onPress ? (e: Event) => (e.stopPropagation(), (onPress as () => void)()) : undefined, "data-link": onPress ? "" : undefined, "data-lines": numberOfLines as number }, children);
  return {
    ActivityIndicator: () => null,
    AccessibilityInfo: { isReduceMotionEnabled: async () => true, addEventListener: () => ({ remove() {} }) },
    Animated: { Value, View: Box, Text, timing: run, parallel: run, sequence: run },
    Easing: { bezier: () => (t: number) => t, linear: (t: number) => t },
    FlatList: ({ data, renderItem }: { data: unknown[]; renderItem: (i: { item: unknown; index: number }) => ReactNode }) =>
      createElement("section", null, data.map((item, index) => createElement("div", { key: index }, renderItem({ item, index })))),
    Image: () => createElement("img"),
    PanResponder: { create: (finger: unknown) => ({ panHandlers: { finger } }) },
    Pressable,
    ScrollView: Box,
    StyleSheet: { create: (s: unknown) => s, absoluteFill: {}, flatten: flat },
    Text,
    View: Box,
    useWindowDimensions: () => ({ width: 400, height: 800 }),
  };
});
vi.mock("expo-router", () => ({ router: { push: (to: unknown) => void live.went.push(to) } }));
vi.mock("expo-haptics", () => ({
  selectionAsync: async () => {},
  impactAsync: async () => {},
  notificationAsync: async () => {},
  ImpactFeedbackStyle: {},
  NotificationFeedbackType: {},
}));
vi.mock("expo-video", () => ({
  VideoView: () => null,
  useVideoPlayer: () => ({ play() {}, pause() {}, addListener: () => ({ remove() {} }) }),
}));
vi.mock("lucide-react-native", () => {
  const none = () => null;
  return { MoreHorizontal: none, Bookmark: none, Play: none, Volume2: none, VolumeX: none, ChevronDown: none, Check: none, Plus: none, Share2: none };
});
vi.mock("../apps/mobile/node_modules/react/index.js", () => import("react"));
vi.mock("../apps/mobile/node_modules/react/jsx-runtime.js", () => import("react/jsx-runtime"));
vi.mock("../apps/mobile/node_modules/react/jsx-dev-runtime.js", () => import("react/jsx-dev-runtime"));
const none = vi.hoisted(() => () => null);
const M = "../apps/mobile/src";
vi.mock("../apps/mobile/src/glyphs", () => ({ CommentIcon: none, ShareIcon: none, VerifiedStar: none, RehypeIcon: none, HypeIcon: none }));
vi.mock("../apps/mobile/src/theme", () => ({ palette: {}, type: {}, family: {} }));
vi.mock("../apps/mobile/src/avatar", () => ({ Avatar: none }));
vi.mock("../apps/mobile/src/cosmetics/AvatarFrame", () => ({ AvatarFrame: none }));
vi.mock("../apps/mobile/src/motion/Appear", () => ({ Appear: ({ children }: Props) => createElement("div", null, children) }));
vi.mock("../apps/mobile/src/library/FolderArt", () => ({ FolderArt: none }));
vi.mock("../apps/mobile/src/library/FolderEditor", () => ({ FolderEditor: none }));
// "Save it to", from the Saved again toast: its real sheet pulls in the
// whole modal stack, which is not what this test drives.
vi.mock("../apps/mobile/src/library/PickSheet", () => ({ PickSheet: none }));
// 30 Dec: the card raises the comments itself now, and the whole comment
// stack behind that import is more than this harness stands up.
vi.mock("../apps/mobile/src/feed/PostCommentsSheet", () => ({ PostCommentsSheet: none }));
vi.mock("../apps/mobile/src/spotlight/files", () => ({ deviceFiles: { read: async () => "true", write: async () => {} } }));
vi.mock("../apps/mobile/src/safety/SafetyMenu", () => ({ SafetyMenu: none }));
vi.mock("../apps/mobile/src/own/PostMenu", () => ({ PostMenu: none }));
vi.mock("../apps/mobile/src/share/ShareSheet", () => ({ ShareSheet: none }));
vi.mock("../apps/mobile/src/feed/PostPeek", () => ({ PostPeek: none }));
vi.mock("../apps/mobile/src/feed/PeekFor", () => ({ PeekFor: none, openComments: none }));
vi.mock("../apps/mobile/src/music/preview", () => ({ preview: { claim: () => () => {} } }));
vi.mock("../apps/mobile/src/supabase", () => {
  /** The menus' own reads, answered at once and not counted: the tests here are about what is written. */
  const FOLDERS = [{ id: "f1", name: "Food", color: null, emoji: null, item_count: 2 }];
  const ask = (fn: string, args: Record<string, unknown>): Promise<unknown> =>
    fn === "share_suggestions" ? Promise.resolve({ data: live.people, error: null }) : fn === "get_folders" ? Promise.resolve({ data: FOLDERS, error: null }) : new Promise((ok) => live.calls.push({ fn, args, answer: (a) => ok({ data: null, error: null, ...a }) }));
  return {
    supabase: {
      rpc: ask,
      from: (table: string) => ({
        insert: (row: Record<string, unknown>) => ask(`insert ${table}`, row),
        delete: () => ({ eq: () => ({ eq: (_c: string, id: string) => ask(`delete ${table}`, { id }) }) }),
        upsert: (row: Record<string, unknown>) => ask(`upsert ${table}`, row),
        select: () => ({
          eq: (column: string, id: string) => ({
            maybeSingle: () => ask(`select ${table}`, {}),
            then: (ok: (a: unknown) => void) => (live.went.push(`${table} ${column}=${id}`), ok({ data: [], error: null })),
          }),
        }),
      }),
    },
  };
});

// By name, not by path: the website's type check would follow a path into the phone's own imports.
const at = (path: string) => import(/* @vite-ignore */ `${M}/${path}`);
const marks = (await at("feed/marks.ts")) as typeof import("../apps/mobile/src/feed/marks");
const { FeedCard } = await at("feed/FeedCard.tsx");
const { ShotFeedCard } = await at("feed/ShotFeedCard.tsx");
const { loadFeed, loadHyped, POST_COLUMNS } = await at("feed/load.ts");
const { loadSaved } = await at("feed/post-view.ts");
const { loadShotViewer } = await at("shots/viewer.ts");
const { currentToast, clearToast } = await at("ui/toast.ts");

const { AboveHost } = await at("nav/Above.tsx");
const { forgetFolders } = await at("library/filing.ts");
const { forgetQuickTargets } = await at("share/quick.ts");
const SAVED = "In your Library. Tap for playlists, hold to file";

const post = (id: string, over: object = {}) => ({
  id,
  user_id: "ann",
  caption: "hello",
  body: null,
  image_url: null,
  image_urls: null,
  media: null,
  aspect_ratio: null,
  created_at: new Date().toISOString(),
  hype_count: 4,
  comment_count: 7,
  save_count: 0,
  share_count: 0,
  repost_count: 2,
  hashtags: [],
  profiles: { id: "ann", display_name: "Ann", username: "ann" },
  ...over,
});

let root: Root;
let box: HTMLElement;
const draw = (...cards: ReactNode[]) => act(async () => root.render(createElement("main", null, ...cards.map((c, i) => createElement("article", { key: i }, c)), createElement("aside", { key: "above" }, createElement(AboveHost)))));
const card = (over: object = {}, props: object = {}) => createElement(FeedCard, { post: post("p1", over), viewerId: "me", ...props });
const by = (label: string) => box.querySelector<HTMLElement>(`[role="button"][aria-label="${label}"]`);
const press = (label: string) => act(async () => by(label)!.click());
const answer = (a: { data?: unknown; error?: unknown }, i = live.calls.length - 1) => act(async () => live.calls[i].answer(a));
/** Scrolled away, and back. */
const away = async (...cards: ReactNode[]) => {
  await draw();
  await draw(...cards);
};

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  live.calls.length = 0;
  live.went.length = 0;
  live.layouts.length = 0;
  live.people = [];
  forgetFolders();
  forgetQuickTargets();
  marks.belongTo(null);
  marks.belongTo("me");
  clearToast();
  box = document.createElement("div");
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

describe("scrolled off and back", () => {
  it("a hype stays lit with its count, and the next tap is the one that takes it back", async () => {
    await draw(card());
    await press("Hype this post");
    await answer({ data: { hyped: true, hype_count: 9 } });
    await away(card());
    expect(by("Remove your hype")!.textContent).toBe("9");
    await press("Remove your hype");
    expect(by("Hype this post")!.textContent).toBe("8");
  });

  it("a save and a rehype stay", async () => {
    await draw(card());
    await press("Save");
    await answer({});
    await press("Rehype");
    await answer({});
    await away(card());
    expect(by(SAVED)).toBeTruthy();
    expect(by("Rehyped. Tap to undo")!.textContent).toBe("3");
  });

  it("a tap still being written shows, and cannot be sent twice", async () => {
    await draw(card());
    await press("Hype this post");
    await away(card());
    await press("Remove your hype");
    expect(live.calls).toHaveLength(1);
    await answer({ data: { hyped: true, hype_count: 5 } });
    expect(by("Remove your hype")!.textContent).toBe("5");
  });

  it("a refused hype, save and rehype go back, on a card drawn since", async () => {
    await draw(card());
    for (const label of ["Hype this post", "Save", "Rehype"]) await press(label);
    await away(card());
    await answer({ error: { message: "no" } }, 0);
    expect(currentToast()?.text).toBe("Couldn't hype. Try again.");
    for (const i of [1, 2]) await answer({ error: { message: "no" } }, i);
    expect(by("Hype this post")!.textContent).toBe("4");
    expect(by("Save")).toBeTruthy();
    expect(by("Rehype")!.textContent).toBe("2");
  });

  it("a Shot's hype on Home stays, apart from a post with the same id", async () => {
    const shot = { id: "p1", user_id: "ann", hype_count: 1, media_url: "v", poster_url: null, caption: null, created_at: new Date().toISOString(), profiles: null, hide_hype_count: false, allow_rehype: true };
    const shots = createElement(ShotFeedCard, { shot, active: false, hyped: false });
    await draw(shots, card());
    await press("Hype this Shot");
    expect(live.calls[0].args.p_target_type).toBe("shot");
    await answer({ data: { hyped: true, hype_count: 2 } });
    await away(shots, card());
    expect(by("Remove your hype")!.textContent).toBe("2");
    expect(by("Hype this post")!.textContent).toBe("4");
  });
});

describe("following somebody", () => {
  it("shows on every card of theirs, and only theirs", async () => {
    const cards = () => [card(), createElement(FeedCard, { post: post("p2"), viewerId: "me" }), createElement(FeedCard, { post: post("p3", { user_id: "bob" }), viewerId: "me" })];
    await draw(...cards());
    const chips = () => [...box.querySelectorAll("[role=button]")].map((b) => b.getAttribute("aria-label")).filter((l) => /^(Follow|Following|Requested)$/.test(l ?? ""));
    await press("Follow");
    expect(live.calls[0]).toMatchObject({ fn: "follow_user", args: { p_target: "ann" } });
    await answer({ data: "requested" });
    expect(chips()).toEqual(["Requested", "Requested", "Follow"]);
    await away(...cards());
    expect(chips()).toEqual(["Requested", "Requested", "Follow"]);
    // Taking the request back.
    await press("Requested");
    expect(live.calls[1].fn).toBe("unfollow_user");
    await answer({ error: { message: "no" } });
    expect(chips()).toEqual(["Requested", "Requested", "Follow"]);
  });

  it("a read cannot see requests, so it does not take one away; an accepted one shows", () => {
    marks.tap("author", "ann", { follow: "following" }, { follow: "none" })!.settle({ follow: "requested" });
    marks.noteRead(marks.beginRead("me"), "author", [["ann", { follow: "none" }]]);
    expect(marks.readMark("author", "ann", "follow")).toBe("requested");
    marks.noteRead(marks.beginRead("me"), "author", [["ann", { follow: "following" }]]);
    expect(marks.readMark("author", "ann", "follow")).toBe("following");
    marks.noteRead(marks.beginRead("me"), "author", [["ann", { follow: "none" }]]);
    expect(marks.readMark("author", "ann", "follow")).toBe("none");
  });
});

/** A table whose rows are handed over when the test says so. */
function held() {
  const waiting: { table: string; ok: (a: Answer) => void }[] = [];
  const chain = (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in", "order", "limit"]) q[m] = () => q;
    q.then = (ok: (a: Answer) => void) => void waiting.push({ table, ok });
    return q;
  };
  return { db: { from: chain, rpc: async () => ({ data: [], error: null }) }, waiting };
}

describe("a load and a tap", () => {
  it("one that began before the tap does not undo it, whenever it answers", async () => {
    await draw(card());
    const early = held();
    const reading = loadHyped(early.db, "me", ["p1"]);
    await Promise.resolve();
    await press("Hype this post");
    await answer({ data: { hyped: true, hype_count: 5 } });
    await act(async () => {
      early.waiting[0].ok({ data: [], error: null });
      await reading;
    });
    expect(by("Remove your hype")).toBeTruthy();
  });

  it("one that answers while the tap is unanswered waits under it, and is what a refusal goes back to", async () => {
    await draw(card());
    const early = held();
    const reading = loadSaved(early.db, "me", ["p1"]);
    await Promise.resolve();
    await press("Save");
    await act(async () => {
      early.waiting[0].ok({ data: [], error: null });
      await reading;
    });
    expect(by(SAVED)).toBeTruthy();
    await answer({ error: { message: "no" } });
    expect(by("Save")).toBeTruthy();
  });

  it("a later load wins, on the card that is already there", async () => {
    await draw(card());
    await press("Hype this post");
    await answer({ data: { hyped: true, hype_count: 5 } });
    const later = held();
    const reading = loadHyped(later.db, "me", ["p1"]);
    await act(async () => {
      await Promise.resolve();
      later.waiting[0].ok({ data: [], error: null });
      await reading;
    });
    expect(by("Hype this post")).toBeTruthy();
  });

  it("of two loads the one that began later wins, whichever answers last", () => {
    const first = marks.beginRead("me");
    const second = marks.beginRead("me");
    marks.noteRead(second, "post", [["p1", { hypes: 20 }]]);
    marks.noteRead(first, "post", [["p1", { hypes: 10 }]]);
    expect(marks.readMark("post", "p1", "hypes")).toBe(20);
  });

  it("the feed's own load tells the cards their counts and who you follow", async () => {
    const rows: Record<string, unknown[]> = {
      follows: [{ following_id: "ann" }],
      posts: [post("p1", { hype_count: 40, comment_count: 12, repost_count: 6 }), post("p2", { user_id: "bob" })],
    };
    const chain = (table: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "is", "or", "gt", "order", "limit"]) q[m] = () => q;
      q.then = (ok: (a: Answer) => void) => ok({ data: rows[table] ?? [], error: null });
      return q;
    };
    await draw(card());
    await act(async () => void (await loadFeed({ from: chain, rpc: async () => ({ data: [], error: null }) }, "me")));
    expect(by("Hype this post")!.textContent).toBe("40");
    expect(by("Comments, 12")).toBeTruthy();
    expect(by("Rehype")!.textContent).toBe("6");
    // The chip itself is gone once you follow, on both clients, so what the
    // load told the card is read off the mark it wrote.
    expect(by("Following")).toBeNull();
    expect(marks.readMark("author", "ann", "follow")).toBe("following");
    expect(marks.readMark("author", "bob", "follow")).toBe("none");
  });

  it("which Shots you hyped is told too", async () => {
    const chain = (table: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in"]) q[m] = () => q;
      q.then = (ok: (a: Answer) => void) => ok({ data: table === "hypes" ? [{ target_id: "s1" }] : [], error: null });
      return q;
    };
    await loadShotViewer({ from: chain }, "me", ["s1", "s2"]);
    expect([marks.readMark("shot", "s1", "hyped"), marks.readMark("shot", "s2", "hyped")]).toEqual([true, false]);
  });
});

describe("another account", () => {
  it("starts empty, and nothing on its way for the last one lands", async () => {
    let said: (e: string, s: { user: { id: string } } | null) => void = () => {};
    const off = vi.fn();
    const stop = marks.followOwner({ onAuthStateChange: (fn) => ((said = fn), { data: { subscription: { unsubscribe: off } } }) });
    await act(async () => said("INITIAL_SESSION", { user: { id: "me" } }));
    await draw(card());
    await press("Hype this post");
    const reading = marks.beginRead("me");
    said("TOKEN_REFRESHED", { user: { id: "me" } });
    expect(marks.readMark("post", "p1", "hyped")).toBe(true);
    await act(async () => said("SIGNED_OUT", null));
    expect(by("Hype this post")!.textContent).toBe("4");
    await answer({ data: { hyped: true, hype_count: 5 } });
    marks.noteRead(reading, "post", [["p1", { hyped: true }]]);
    expect(marks.readMark("post", "p1", "hyped")).toBeUndefined();
    // A switch with no sign-out between: the next account's first read is enough.
    marks.noteDone("post", "p1", { saved: true });
    marks.beginRead("somebody");
    expect(marks.readMark("post", "p1", "saved")).toBeUndefined();
    stop();
    expect(off).toHaveBeenCalledOnce();
  });

  it("a refusal for the last account is not said to the next", async () => {
    await draw(card());
    await press("Hype this post");
    await act(async () => marks.belongTo("somebody"));
    await answer({ error: { message: "no" } });
    expect(currentToast()).toBeNull();
  });
});

describe("a poll under a post", () => {
  it("comes with the feed and the post page, which read the same columns", () => {
    expect(POST_COLUMNS.split(", ")).toContain("poll");
    expect(readFileSync("apps/mobile/src/post/page.ts", "utf8")).toContain("select(POST_COLUMNS)");
  });

  const POLL = { poll: { options: ["Tea", "Coffee", "Water"] } };
  const seen = () => box.textContent!;
  const called = (fn: string) => live.calls.filter((c) => c.fn === fn);
  /** Answers the poll's two reads. */
  const tell = async (votes: [number, number][], mine: number | null) => {
    await act(async () => {
      called("get_poll_counts").at(-1)!.answer({ data: votes.map(([option_idx, n]) => ({ option_idx, votes: String(n) })) });
      called("select poll_votes").at(-1)!.answer({ data: mine === null ? null : { option_idx: mine } });
    });
    await act(async () => void (await new Promise((ok) => setTimeout(ok, 40))));
  };

  it("asks for the counts, shows none until you vote, folds to two rows, and cannot be voted on before they arrive", async () => {
    await draw(card(POLL));
    expect(called("get_poll_counts")[0].args).toEqual({ p_post_id: "p1" });
    expect(by("Tea")!.dataset.off).toBe("true");
    await tell([[0, 3], [1, 1]], null);
    expect(by("Tea")!.dataset.off).toBeUndefined();
    expect(seen()).toContain("3 OPTIONS");
    expect(seen()).toContain("Tap to vote");
    expect(seen()).not.toMatch(/%|VOTE|TOP/);
    expect(by("Water")).toBeNull();
    await act(async () => [...box.querySelectorAll<HTMLElement>("[role=button]")].find((b) => b.textContent === "Show 1 more")!.click());
    expect(by("Water")).toBeTruthy();
    expect(seen()).toContain("Show less");
  });

  it("a vote shows at once, is written as yours, and can be moved", async () => {
    await draw(card(POLL));
    await tell([[0, 3], [1, 1]], null);
    await press("Coffee");
    expect(called("upsert poll_votes")[0].args).toEqual({ post_id: "p1", voter_id: "me", option_idx: 1 });
    expect(by("Coffee, 40%")!.getAttribute("aria-selected")).toBe("true");
    expect(by("Tea, 60%, top")).toBeTruthy();
    expect(seen()).toContain("5 VOTES");
    // Not again while that one is on its way.
    await press("Tea, 60%, top");
    expect(called("upsert poll_votes")).toHaveLength(1);
    await answer({});
    await press("Tea, 60%, top");
    expect(by("Tea, 80%, top")).toBeTruthy();
    expect(seen()).toContain("Tap another to change");
  });

  it("a refused vote goes back and says so", async () => {
    await draw(card(POLL));
    await tell([[0, 3]], null);
    await press("Coffee");
    await answer({ error: { message: "row level" } });
    expect(seen()).toContain("Couldn't save your vote. Try again.");
    expect(by("Coffee")).toBeTruthy();
    expect(seen()).toContain("3 OPTIONS");
  });

  it("one that did not load says so, never a false 0, and is asked for again when it comes back", async () => {
    await draw(card(POLL, { viewerId: "ann" }));
    await act(async () => {
      called("get_poll_counts")[0].answer({ error: { message: "down" } });
      called("select poll_votes")[0].answer({});
    });
    expect(seen()).toContain("Couldn't load this poll");
    expect(seen()).not.toMatch(/0%|0 VOTES/);
    await away(card(POLL, { viewerId: "ann" }));
    expect(called("get_poll_counts")).toHaveLength(2);
    // Your own: the counts at once, and no voting.
    await tell([[0, 1]], null);
    expect(seen()).toContain("1 VOTE");
    expect(seen()).toContain("Your poll");
    expect(by("Tea, 100%, top")!.dataset.off).toBe("true");
  });

  it("scrolled away and back it is not read again, and stands as it was", async () => {
    await draw(card(POLL));
    await tell([[0, 3]], 0);
    await away(card(POLL));
    expect(called("get_poll_counts")).toHaveLength(1);
    expect(by("Tea, 100%, top")!.textContent).toContain("100%");
  });

  it("after a minute it is asked for again with the old counts up, and a vote made meanwhile is not undone by the answer", async () => {
    await draw(card(POLL));
    await tell([[0, 3]], 0);
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 61_000);
    await away(card(POLL));
    vi.restoreAllMocks();
    expect(called("get_poll_counts")).toHaveLength(2);
    expect(by("Tea, 100%, top")).toBeTruthy();
    await press("Coffee, 0%");
    await answer({});
    await tell([[0, 3]], 0);
    expect(by("Coffee, 33%")!.getAttribute("aria-selected")).toBe("true");
  });

  it("one asked for again that does not answer keeps the counts it had", async () => {
    await draw(card(POLL));
    await tell([[0, 3]], 0);
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 61_000);
    await away(card(POLL));
    vi.restoreAllMocks();
    await act(async () => {
      called("get_poll_counts")[1].answer({ error: { message: "down" } });
      called("select poll_votes")[1].answer({});
    });
    expect(by("Tea, 100%, top")).toBeTruthy();
    expect(seen()).not.toContain("Couldn't load");
  });

  it("another account starts with none of it", async () => {
    await draw(card(POLL));
    await tell([[0, 3]], 0);
    await act(async () => marks.belongTo("bob"));
    expect(seen()).not.toMatch(/%/);
    await away(card(POLL, { viewerId: "bob" }));
    expect(called("get_poll_counts")).toHaveLength(2);
  });

  it("a post without one, or with a broken one, draws none", async () => {
    await draw(card(), card({ id: "p2", poll: { options: ["only"] } }));
    expect(seen()).not.toContain("POLL");
    expect(live.calls).toHaveLength(0);
  });
});

describe("the words under a card", () => {
  const links = () => [...box.querySelectorAll<HTMLElement>("[data-link]")];
  const tapOn = (words: string) => act(async () => links().find((l) => l.textContent === words)!.click());
  const TAG = (tag: string) => ({ pathname: "/tag/[tag]", params: { tag } });
  const NAME = (username: string) => ({ pathname: "/u/[username]", params: { username } });

  it("#tags and @names open, in the caption and the body; the plain words do nothing", async () => {
    await draw(card({ caption: "Off to #Goa with @Bob.k today", body: null }), card({ id: "p2", caption: null, body: "see #sun and @cy" }));
    expect(links().map((l) => l.textContent)).toEqual(["@ann", "#Goa", "@Bob.k", "#sun", "@cy"]);
    expect(box.textContent).toContain("@ann Off to #Goa with @Bob.k today");
    for (const l of ["#Goa", "@Bob.k", "#sun", "@cy"]) await tapOn(l);
    expect(live.went).toEqual([TAG("goa"), NAME("bob.k"), TAG("sun"), NAME("cy")]);
    live.went.length = 0;
    await act(async () => links()[1].parentElement!.click());
    expect(live.went).toEqual([]);
  });

  it("a Shot's caption too, and a tap on one does not open the Shot", async () => {
    const shot = { id: "s1", user_id: "ann", hype_count: 1, media_url: "v", poster_url: null, caption: "at #Goa", created_at: new Date().toISOString(), profiles: null };
    await draw(createElement(ShotFeedCard, { shot, active: false, hyped: false }));
    await tapOn("#Goa");
    expect(live.went).toEqual([TAG("goa")]);
  });

  it("still fold to two lines, and more opens them all", async () => {
    await draw(card({ caption: "one #two", body: "three @four" }));
    const caption = () => links().find((l) => l.textContent === "#two")!.parentElement!;
    expect(caption().dataset.lines).toBe("2");
    expect(box.textContent).not.toContain("@four");
    await tapOn("more");
    expect(caption().dataset.lines).toBeUndefined();
    expect(box.textContent).toContain("three @four");
    await tapOn("less");
    expect(caption().dataset.lines).toBe("2");
  });
});

describe("a card's picture", () => {
  const photo = { image_url: "https://x/a.jpg", aspect_ratio: 0.8 };
  const tile = () => box.querySelector<HTMLElement>("section [role=button]");

  it("holds its space on the first draw, before anything is measured, at the post's own shape", async () => {
    await draw(card(photo));
    // 400 across, less the 16 on each side.
    expect([tile()?.dataset.w, tile()?.dataset.h]).toEqual(["368", "460"]);
  });

  it("takes the measured width when it differs", async () => {
    await draw(card(photo));
    await act(async () => live.layouts[0]({ nativeEvent: { layout: { width: 300 } } }));
    expect([tile()?.dataset.w, tile()?.dataset.h]).toEqual(["300", "375"]);
  });
});

describe("holding Share and the bookmark", () => {
  const at = (x: number, y: number) => ({ nativeEvent: { pageX: x, pageY: y } });
  const above = () => box.querySelector("aside")!;
  /** Lands on a button and stays there until its hold does. */
  const hold = async (label: string, ms: number) => {
    await act(async () => {
      live.fingers[label].lands();
      live.fingers[label].finger.onPanResponderGrant(at(210, 610));
    });
    await act(async () => void (await new Promise((ok) => setTimeout(ok, ms + 40))));
  };
  const move = (label: string, x: number, y: number) => act(async () => void live.fingers[label].finger.onPanResponderMove(at(x, y)));
  const lift = (label: string, x: number, y: number) => act(async () => void live.fingers[label].finger.onPanResponderRelease(at(x, y)));
  const called = (fn: string) => live.calls.filter((c) => c.fn === fn).map((c) => c.args);
  const two = { image_urls: ["https://x/a.jpg", "https://x/b.jpg"], aspect_ratio: 1 };

  it("Share, held, offers faces over the page; let go on one, it is sent the post, not a Shot", async () => {
    live.people = [{ kind: "person", id: "maya", name: "Maya", username: "maya", avatar_hue: 1, avatar_url: null }];
    await draw(card(two));
    await hold("Share", SHARE_HOLD_MS);
    expect(above().textContent).toContain("Slide to a friend");
    // The row runs out to the right of a button on the left of the card.
    const { left, width, tile } = rowBox({ left: 200, right: 240 }, 2, 400, "start");
    const row = { left, width, tile, top: 600 - OFF - rowHeight(tile) };
    await move("Share", centreOf(row, 0), row.top + 20);
    await lift("Share", centreOf(row, 0), row.top + 20);
    expect(called("get_or_create_dm")).toEqual([{ p_other: "maya" }]);
    await answer({ data: "chat" });
    expect(called("send_message")).toEqual([{ p_conversation_id: "chat", p_kind: "post", p_post_id: "p1", p_metadata: { slide: 0 } }]);
    await answer({ data: {} }, live.calls.findIndex((c) => c.fn === "send_message"));
    expect(currentToast()?.text).toBe("Sent to Maya");
  });

  it("the bookmark, held, fans out your playlists; the post is filed as a post and shows as saved", async () => {
    await draw(card());
    await hold("Save", 420);
    expect(live.went).toContain("collection_items post_id=p1");
    expect(above().textContent).toContain("Food");
    await lift("Save", 210, 610);
    await act(async () => above().querySelector<HTMLElement>('[aria-label="Save to Food"]')!.click());
    expect(called("set_item_folders")).toEqual([{ p_post: "p1", p_folders: ["f1"] }]);
    expect(called("insert saved_posts")).toEqual([]);
    expect(by(SAVED)).toBeTruthy();
    await answer({});
    expect(currentToast()?.text).toBe("Saved to Food");
    await away(card());
    expect(by(SAVED)).toBeTruthy();
  });

  it("a refused filing is not left looking saved", async () => {
    await draw(card());
    await hold("Save", 420);
    await lift("Save", 210, 610);
    await act(async () => above().querySelector<HTMLElement>('[aria-label="Save to Food"]')!.click());
    await answer({ error: { message: "no" } });
    expect(by("Save")).toBeTruthy();
    expect(currentToast()?.text).toBe("Couldn't update playlists");
  });

  it("a tap saves and opens the playlists, where Library takes it back out; a refused save says so and opens nothing", async () => {
    await draw(card());
    await press("Save");
    expect(called("insert saved_posts")).toEqual([{ user_id: "me", post_id: "p1" }]);
    await answer({ error: { message: "no" } });
    expect(currentToast()?.text).toBe("Couldn't save");
    expect(above().textContent).toBe("");
    await press("Save");
    await answer({});
    expect(above().textContent).toContain("Everything you keep");
    await act(async () => above().querySelector<HTMLElement>('[aria-label="Library"]')!.click());
    expect(called("delete saved_posts")).toEqual([{ id: "p1" }]);
    await answer({});
    expect(by("Save")).toBeTruthy();
  });

  it("the page under them cannot scroll the finger away, and a card that goes takes its menu with it", async () => {
    await draw(card());
    for (const label of ["Share", "Save"]) expect(live.fingers[label].finger.onShouldBlockNativeResponder()).toBe(true);
    await hold("Save", 420);
    expect(above().textContent).toContain("Food");
    await draw();
    expect(box.textContent).toBe("");
  });
});
