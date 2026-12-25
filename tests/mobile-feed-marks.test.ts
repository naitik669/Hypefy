import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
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
}));

vi.mock("react-native", () => {
  const flat = (s: unknown): Record<string, unknown> => Object.assign({}, ...[s].flat(9).filter(Boolean).map((x) => x as object));
  const box = ({ children, accessibilityLabel, style, onLayout }: Props) => {
    if (onLayout) live.layouts.push(onLayout as never);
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
    Animated: { Value, View: box, Text, timing: run, parallel: run, sequence: run },
    Easing: { bezier: () => (t: number) => t, linear: (t: number) => t },
    FlatList: ({ data, renderItem }: { data: unknown[]; renderItem: (i: { item: unknown; index: number }) => ReactNode }) =>
      createElement("section", null, data.map((item, index) => createElement("div", { key: index }, renderItem({ item, index })))),
    Image: () => createElement("img"),
    Pressable,
    StyleSheet: { create: (s: unknown) => s, absoluteFill: {}, flatten: flat },
    Text,
    View: box,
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
  return { MoreHorizontal: none, Bookmark: none, Play: none, Volume2: none, VolumeX: none, ChevronDown: none };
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
vi.mock("../apps/mobile/src/safety/SafetyMenu", () => ({ SafetyMenu: none }));
vi.mock("../apps/mobile/src/own/PostMenu", () => ({ PostMenu: none }));
vi.mock("../apps/mobile/src/share/ShareSheet", () => ({ ShareSheet: none }));
vi.mock("../apps/mobile/src/feed/PostPeek", () => ({ PostPeek: none }));
vi.mock("../apps/mobile/src/feed/PeekFor", () => ({ PeekFor: none, openComments: none }));
vi.mock("../apps/mobile/src/music/preview", () => ({ preview: { claim: () => () => {} } }));
vi.mock("../apps/mobile/src/supabase", () => {
  const ask = (fn: string, args: Record<string, unknown>) =>
    new Promise((ok) => live.calls.push({ fn, args, answer: (a) => ok({ data: null, error: null, ...a }) }));
  return {
    supabase: {
      rpc: ask,
      from: (table: string) => ({
        insert: (row: Record<string, unknown>) => ask(`insert ${table}`, row),
        delete: () => ({ eq: () => ({ eq: (_c: string, id: string) => ask(`delete ${table}`, { id }) }) }),
        upsert: (row: Record<string, unknown>) => ask(`upsert ${table}`, row),
        select: () => ({ eq: () => ({ maybeSingle: () => ask(`select ${table}`, {}) }) }),
      }),
    },
  };
});

// By name, not by path: the website's type check would follow a path into the phone's own imports.
const at = (path: string) => import(/* @vite-ignore */ `${M}/${path}`);
const marks = (await at("feed/marks.ts")) as typeof import("../apps/mobile/src/feed/marks");
const { FeedCard } = await at("feed/FeedCard.tsx");
const { ShotFeedCard } = await at("feed/ShotFeedCard.tsx");
const { loadFeed, loadHyped } = await at("feed/load.ts");
const { loadSaved } = await at("feed/post-view.ts");
const { loadShotViewer } = await at("shots/viewer.ts");
const { currentToast, clearToast } = await at("ui/toast.ts");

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
const draw = (...cards: ReactNode[]) => act(async () => root.render(createElement("main", null, ...cards.map((c, i) => createElement("article", { key: i }, c)))));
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
    await press("Save to Library");
    await answer({});
    await press("Rehype");
    await answer({});
    await away(card());
    expect(by("Remove from Library")).toBeTruthy();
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
    for (const label of ["Hype this post", "Save to Library", "Rehype"]) await press(label);
    await away(card());
    for (const i of [0, 1, 2]) await answer({ error: { message: "no" } }, i);
    expect(by("Hype this post")!.textContent).toBe("4");
    expect(by("Save to Library")).toBeTruthy();
    expect(by("Rehype")!.textContent).toBe("2");
    expect(currentToast()?.text).toBe("Couldn't hype. Try again.");
  });

  it("a Shot's hype on Home stays, apart from a post with the same id", async () => {
    const shot = { id: "p1", user_id: "ann", hype_count: 1, media_url: "v", poster_url: null, caption: null, created_at: new Date().toISOString(), profiles: null };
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
    await press("Save to Library");
    await act(async () => {
      early.waiting[0].ok({ data: [], error: null });
      await reading;
    });
    expect(by("Remove from Library")).toBeTruthy();
    await answer({ error: { message: "no" } });
    expect(by("Save to Library")).toBeTruthy();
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
    expect(by("Following")).toBeTruthy();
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
