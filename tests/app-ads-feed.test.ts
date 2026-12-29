// @vitest-environment jsdom
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Ads arriving in a feed somebody is scrolling: nothing on screen may move. */
const g = vi.hoisted(() => ({ arrive: [] as (() => void)[], destroyed: 0 }));
vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("../apps/mobile/node_modules/react/index.js", async () => await import("react"));
vi.mock("../apps/mobile/src/supabase", () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "t" } }, error: null }) } },
}));
vi.mock("../apps/mobile/src/site", () => ({ siteOrigin: () => "https://site" }));
vi.mock("../apps/mobile/src/ads/sdk", () => ({
  adSdk: async () => ({
    start: async () => true,
    load: () => new Promise((r) => g.arrive.push(() => r({ ad: { destroy: () => (g.destroyed += 1) } }))),
    discard: (l: { ad: { destroy(): void } }) => l.ad.destroy(),
  }),
}));

// By a name the website's typecheck does not follow: it cannot read the phone's "@/".
const HOOK = "../apps/mobile/src/ads/useFeedAds";
type Seen = { ads: { id: string }[]; onSeen: (ids: string[]) => void };
const { useFeedAds } = (await import(HOOK)) as { useFeedAds: (who: string, load: unknown, ids: string[], shots: number[]) => Seen };

const ids = Array.from({ length: 30 }, (_, i) => `p${i}`);
const none: number[] = [];
let root: Root;
let seen: Seen;
let who = 0;
let handlers: Set<unknown>;
function Feed({ load }: { load: unknown }) {
  const now = useFeedAds(`me${who}`, load, ids, none);
  useEffect(() => {
    seen = now;
    handlers.add(now.onSeen);
  });
  return null;
}
const settle = () => act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); });
const show = (load: unknown) => act(async () => root.render(createElement(Feed, { load })));
const look = async (...at: number[]) => { await act(async () => seen.onSeen(at.map((i) => `p${i}`))); await settle(); };
const arrive = async () => { await act(async () => g.arrive.shift()!()); await settle(); };
const drawn = () => seen.ads.map((a) => a.id);

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("fetch", async () => ({ ok: true, json: async () => ({ unit: "U" }) }));
  who += 1; // a new person is a new sitting
  handlers = new Set();
  Object.assign(g, { arrive: [], destroyed: 0 });
  root = createRoot(document.createElement("div"));
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

describe("an ad in the feed", () => {
  it("is drawn once it has arrived, above the post it was meant for", async () => {
    await show("a");
    await look(0, 1);
    expect(drawn()).toEqual([]);
    await arrive();
    expect(drawn()).toEqual(["p5"]);
    // One place, one request, however often the same posts are seen.
    await look(1, 2);
    expect(g.arrive).toHaveLength(0);
    // The list keeps one handler for its life, which React Native insists on.
    expect(handlers.size).toBe(1);
  });

  it("that arrives after the reader got there is let go, not pushed in above them", async () => {
    await show("a");
    await look(0, 1);
    await look(5, 6);
    await arrive();
    expect(drawn()).toEqual([]);
    expect(g.destroyed).toBe(1);
  });

  it("that arrives after a refresh is let go, and a refresh starts over", async () => {
    await show("a");
    await look(0, 1);
    await show("b");
    await arrive();
    expect(drawn()).toEqual([]);
    expect(g.destroyed).toBe(1);
    await look(0, 1);
    await arrive();
    expect(drawn()).toEqual(["p5"]);
  });
});
