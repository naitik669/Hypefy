// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LOAD_FAILED, REFRESH_FAILED, failedLoad, stillTheirs } from "../apps/mobile/src/ui/refresh-failure";
import { clearToast, currentToast } from "../apps/mobile/src/ui/toast";
import { button, drawsNothing, phone } from "./helpers/phone-screen";

/**
 * A refresh that fails keeps what is on screen. Defect (audit, 25 Dec 2026):
 * Home, a profile and Discover each put their error page over a list that had
 * already loaded. The three screens are run here with their loaders stood in.
 */
const live = vi.hoisted(() => ({
  user: "me" as string | null,
  fail: null as string | null,
  words: "first",
  username: "ana",
  isOwn: false,
  reload: async () => {},
  /** Home's reads after the posts, in the order they are asked. */
  asked: [] as string[],
  held: null as null | Promise<void>,
  refuse: [] as string[],
}));
const read = vi.hoisted(() => (name: string, value: unknown) => async () => {
  live.asked.push(name);
  await live.held;
  // A sentence a person could read: the screen now replaces a machine's own
  // words (refresh-failure's LOAD_FAILED), and this test is about which read
  // failed, not about that.
  if (live.refuse.includes(name)) throw new Error(`Reading ${name} stopped.`);
  return value;
});
const answer = vi.hoisted(() => () => {
  if (live.fail) throw new Error(live.fail);
});

vi.mock("react-native", async () => (await import("./helpers/phone-screen")).reactNative());
vi.mock("expo-router", async () => (await import("./helpers/phone-screen")).expoRouter(() => ({ username: live.username })));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
vi.mock("react-native-svg", async () => {
  const none = () => null;
  return { default: none, Defs: none, LinearGradient: none, Path: none, Rect: none, Stop: none };
});
vi.mock("expo-image", () => ({ Image: () => null }));
vi.mock("lucide-react-native", async () =>
  (await import("./helpers/phone-screen")).icons(
    "ArrowLeft", "Grid3x3", "Lock", "MoreHorizontal", "Play", "Repeat2", "Zap", "ChevronLeft", "ChevronRight", "Compass", "Search",
    "Camera", "Check", "UserPlus", "X",
  ),
);
vi.mock("../apps/mobile/node_modules/react/index.js", async () => await import("react"));
vi.mock("../apps/mobile/node_modules/react/jsx-runtime.js", () => import("react/jsx-runtime"));
vi.mock("../apps/mobile/node_modules/react/jsx-dev-runtime.js", () => import("react/jsx-dev-runtime"));

/* Stand-ins for what is only drawn or only fetches; everything else is the app's own. */
const post = () => ({ id: "p1", user_id: "u1", caption: live.words, image_url: null, image_urls: [], created_at: "2026-12-25" });
const STUBS: Record<string, Record<string, unknown>> = {
  theme: { base: {}, palette: {}, type: {}, family: {}, radius: {} },
  supabase: {
    supabase: {
      // The Shots mixed into Home: none.
      from: () => ({ select: () => ({ order: () => ({ limit: read("shots", { data: [], error: null }) }) }) }),
      auth: {
        getUser: async () =>
          live.user ? { data: { user: { id: live.user } }, error: null } : { data: { user: null }, error: { name: "AuthRetryableFetchError" } },
      },
    },
  },
  "ui/PullToRefresh": { usePullToRefresh: (reload: () => Promise<void>) => ((live.reload = reload), { panHandlers: {}, indicator: null, track() {} }) },
  "feed/load": { loadFeed: async () => (answer(), [post()]), loadHyped: read("hyped", new Set(["p1"])) },
  "feed/post-view": { isRenderable: () => true, loadSaved: read("saved", new Set(["p1"])), loadRehyped: read("rehyped", new Set(["p1"])) },
  "feed/FeedCard": { FeedCard: ({ post: p, ...marks }: { post: { caption: string }; hyped: boolean; saved: boolean; rehyped: boolean }) =>
      createElement("p", null, p.caption, (["hyped", "saved", "rehyped"] as const).filter((m) => marks[m]).map((m) => ` ${m}.`).join("")),
  },
  "ads/useFeedAds": { useFeedAds: () => ({ ads: [], onSeen() {} }) },
  "ads/AdCard": { AdCard: drawsNothing },
  "feed/ShotFeedCard": { ShotFeedCard: drawsNothing },
  "feed/peek-hold": { peekHold: () => ({}) },
  "shots/viewer": { loadShotViewer: read("shots hyped", { hyped: new Set() }) },
  "shows/ShowsRow": { ShowsRow: drawsNothing },
  "shows/ring": { loadRing: async () => ({ own: null, bubbles: [] }) },
  "profile/load": {
    setFollow: async () => ({ raw: null }),
    loadProfile: async (_: unknown, username: string) => (
      answer(),
      { profile: { id: username, username, display_name: `${username} ${live.words}` }, stats: { posts: 0, followers: 0, following: 0 }, state: "none", isOwn: live.isOwn, locked: false, hue: 1 }
    ),
  },
  "profile/card": { loadEntryShow: async () => null },
  "profile/posts": { firstMedia: () => null, loadUserPosts: async () => [] },
  "messages/new-chat": {},
  avatar: { Avatar: drawsNothing },
  "billing/entries": { GetVerified: drawsNothing },
  "cosmetics/AvatarFrame": { AvatarFrame: drawsNothing },
  "cosmetics/DisplayName": { DisplayName: ({ name }: { name: string }) => createElement("p", null, name) },
  glyphs: { VerifiedStar: drawsNothing, CommentIcon: drawsNothing, HypeIcon: drawsNothing },
  "onboarding/motion": { Gradient: drawsNothing },
  "showcase/ShowcaseRail": { ShowcaseRail: drawsNothing },
  "safety/SafetyMenu": { SafetyMenu: drawsNothing },
  "motion/Appear": { Appear: drawsNothing },
  "phosphor-paths": { PHOSPHOR_PATHS: { SlidersHorizontal: { regular: [] } }, PHOSPHOR_VIEW_BOX: "" },
  "discover/load": {
    loadDiscover: async () => (answer(), { posts: Array.from({ length: 60 }, (_, i) => ({ ...post(), id: `p${i}`, user_id: `u${i}`, caption: `${live.words} ${i}.`, profiles: null })), feedShots: [], trendingPosts: [], trendingShots: [], people: [], newPeople: [], tags: [], rails: [] }),
  },
};
for (const [m, exports] of Object.entries(STUBS)) vi.doMock(`../apps/mobile/src/${m}`, () => exports);
vi.doMock("../apps/mobile/src/profile/grids", async (real) => ({ ...(await real<object>()), loadUserShots: async () => [], loadUserRehypes: async () => [] }));

const at = (path: string) => import(/* @vite-ignore */ `../apps/mobile/app/${path}`);
const Home = (await at("(tabs)/home.tsx")).default;
const Discover = (await at("(tabs)/discover.tsx")).default;
const profile = await at("u/[username].tsx");

let host: HTMLDivElement;
let root: Root;
const draw = (screen: unknown, props = {}) => act(async () => root.render(createElement(screen as never, props)));
const pull = () => act(async () => void (await live.reload()));
const said = () => currentToast()?.text ?? null;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  Object.assign(live, { user: "me", fail: null, words: "first", username: "ana", isOwn: false, asked: [], held: null, refuse: [] });
  phone.reset();
  clearToast();
  host = document.createElement("div");
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
});

describe("the rule", () => {
  it("nothing on screen is a page with the reason; something on screen is a toast without it", () => {
    expect(failedLoad({ hasData: false, message: "Your invite has run out." })).toEqual({
      show: "page",
      message: "Your invite has run out.",
    });
    const kept = failedLoad({ hasData: true, message: "Your invite has run out." });
    expect(kept).toEqual({ show: "toast", text: REFRESH_FAILED });
    expect(REFRESH_FAILED).not.toMatch(/JWT|—/);
  });

  it("a machine's own words never reach the page", () => {
    // The audit found a failed Home printing these two word for word.
    for (const raw of ["TypeError: Failed to fetch", "permission denied for function get_feed", "JWT expired"]) {
      expect(failedLoad({ hasData: false, message: raw })).toEqual({ show: "page", message: LOAD_FAILED });
    }
    expect(LOAD_FAILED).toBe("Check your connection and try again.");
  });

  it("only a different person rules out what is on screen", () => {
    expect(stillTheirs("a", "a")).toBe(true);
    expect(stillTheirs("a", null)).toBe(true);
    expect(stillTheirs(null, "a")).toBe(true);
    expect(stillTheirs("a", "b")).toBe(false);
  });
});

for (const [name, screen, title] of [
  ["Home", Home, "Could not load your feed"],
  ["Discover", Discover, "Could not load Discover"],
] as const) {
  describe(name, () => {
    it("a refresh that fails keeps the list and says so in plain words", async () => {
      await draw(screen);
      expect(host.textContent).toContain("first");
      live.fail = "relation posts does not exist";
      await pull();
      expect(host.textContent).toContain("first");
      expect(host.textContent).not.toContain(title);
      expect(said()).toBe(REFRESH_FAILED);
      // And the next one that works brings the new list.
      Object.assign(live, { fail: null, words: "second" });
      await pull();
      expect(host.textContent).toContain("second");
    });

    it("no signal at all keeps it too", async () => {
      await draw(screen);
      live.user = null;
      await pull();
      expect(host.textContent).toContain("first");
      expect(said()).toBe(REFRESH_FAILED);
      expect(phone.went).toEqual([]);
    });

    it("a first load that fails is the whole page, and Try again brings the list", async () => {
      live.fail = "no";
      await draw(screen);
      expect(host.textContent).toContain(title);
      expect(said()).toBeNull();
      live.fail = null;
      await act(async () => button(host, "Try again").click());
      expect(host.textContent).toContain("first");
      expect(host.textContent).not.toContain(title);
    });

    it("another account never keeps the last one's", async () => {
      await draw(screen);
      Object.assign(live, { user: "someone-else", fail: "no" });
      await pull();
      expect(host.textContent).toContain(title);
      expect(host.textContent).not.toContain("first");
      // Nor on the second try, with no signal and nothing left to keep.
      live.user = null;
      await act(async () => button(host, "Try again").click());
      expect(host.textContent).toContain(title);
      expect(said()).toBeNull();
    });
  });
}

describe("Home's reads once the posts are in", () => {
  it("are all asked at once, and the marks land on the card", async () => {
    let go = () => {};
    live.held = new Promise<void>((done) => (go = done));
    await draw(Home);
    expect([...live.asked].sort()).toEqual(["hyped", "rehyped", "saved", "shots"]);
    await act(async () => go());
    // Which Shots you hyped needs the Shots first.
    expect(live.asked.at(-1)).toBe("shots hyped");
    expect(host.textContent).toContain("first hyped. saved. rehyped.");
  });

  it("saved or rehyped refused leaves only that mark unlit", async () => {
    for (const [refused, left] of [["saved", "first hyped. rehyped."], ["rehyped", "first hyped. saved."]]) {
      live.refuse = [refused];
      if (live.asked.length) await pull();
      else await draw(Home);
      expect(host.textContent).toContain(left);
      expect(said()).toBeNull();
    }
  });

  it("a refused hypes read fails the feed, the posts' own named first", async () => {
    live.refuse = ["shots hyped"];
    await draw(Home);
    expect(host.textContent).toContain("Reading shots hyped stopped.");
    live.refuse = ["shots hyped", "hyped"];
    await act(async () => button(host, "Try again").click());
    expect(host.textContent).toContain("Could not load your feedReading hyped stopped.");
  });
});

describe("Home tapped again", () => {
  it("goes to the top without reloading, from Home only", async () => {
    await draw(Home);
    live.words = "second";
    await act(async () => phone.tapTab());
    expect(phone.scrolled).toEqual([{ offset: 0, animated: true }]);
    expect(host.textContent).toContain("first");
    await act(async () => phone.setFocused(false));
    await act(async () => phone.tapTab());
    expect(phone.scrolled).toHaveLength(1);
  });

  it("does nothing while there is no list yet", async () => {
    live.fail = "no";
    await draw(Home);
    await act(async () => phone.tapTab());
    expect(phone.scrolled).toEqual([]);
  });
});

it("Discover's board is only reshuffled by a refresh that worked", async () => {
  await draw(Discover);
  const board = host.textContent;
  live.fail = "no";
  await pull();
  expect(host.textContent).toBe(board);
  live.fail = null;
  await pull();
  expect(host.textContent).not.toBe(board);
});

describe("a profile", () => {
  const title = "Could not load this profile";
  /** Your own tab reads again each time you come back to it. */
  const comeBack = async () => {
    await act(async () => phone.setFocused(false));
    await act(async () => phone.setFocused(true));
  };

  it("coming back to your own tab with no signal keeps it", async () => {
    await draw(profile.ProfileBody, { username: "ana", inTab: true });
    expect(host.textContent).toContain("ana first");
    live.fail = "no";
    await comeBack();
    expect(host.textContent).toContain("ana first");
    expect(said()).toBe(REFRESH_FAILED);
  });

  it("not knowing who you are is a failure, not a stranger looking at your profile", async () => {
    await draw(profile.ProfileBody, { username: "ana", inTab: true });
    Object.assign(live, { user: null, words: "as a stranger sees it" });
    await comeBack();
    expect(host.textContent).toContain("ana first");
    expect(said()).toBe(REFRESH_FAILED);
  });

  it("a first load that fails is the whole page", async () => {
    live.fail = "no";
    await draw(profile.default);
    expect(host.textContent).toContain(title);
    expect(said()).toBeNull();
  });

  it("someone else's profile never keeps the last person's", async () => {
    await draw(profile.default);
    expect(host.textContent).toContain("ana first");
    Object.assign(live, { username: "ben", fail: "no" });
    await draw(profile.default);
    expect(host.textContent).toContain(title);
    expect(host.textContent).not.toContain("ana first");
    expect(said()).toBeNull();
  });

  it("your own with no posts offers to make one; nobody else's does, nor the other tabs", async () => {
    await draw(profile.default);
    expect(() => button(host, "Create a post")).toThrow();
    live.isOwn = true;
    await draw(profile.ProfileBody, { username: "ana", inTab: true });
    expect(host.textContent).toContain("Hang your first post.");
    await act(async () => button(host, "Create a post").click());
    expect(phone.went).toEqual([["push", "/create/post"]]);
    await act(async () => button(host, "Shots").click());
    expect(host.textContent).toContain("Lights, camera, you.");
    expect(() => button(host, "Create a post")).toThrow();
  });

  it("another account never keeps what the last one could see", async () => {
    await draw(profile.ProfileBody, { username: "ana", inTab: true });
    Object.assign(live, { user: "someone-else", fail: "no" });
    await comeBack();
    expect(host.textContent).toContain(title);
    expect(host.textContent).not.toContain("ana first");
  });
});
