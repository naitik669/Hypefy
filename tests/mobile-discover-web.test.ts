import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { mixShotsSplit } from "@hypefy/core/discover-mix";
import { CATEGORY_DEFS } from "@hypefy/core/discover-topics";
import { BROWSE, COLUMNS, SHOT_HEIGHT, STEP, TOPIC_ICONS, imageOf, pinColumns, pinTiles, textOf, textPinColours } from "../apps/mobile/src/discover/pins";
import { loadDiscover, TRENDING } from "../apps/mobile/src/discover/load";

/*
 * The phone's Discover, held to the web's (DiscoverView, PinFeed,
 * DiscoverFilter and the page's loader), 14 Dec 2026. The phone's had been
 * a search pill, tag chips, two rows of faces and a square grid; the web's
 * is a header with a back arrow, search beside a filter, and a three-column
 * pin board.
 */

function code(p: string): string {
  return readFileSync(p, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\s*\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}
function styleBlock(src: string, key: string): string {
  const m = src.match(new RegExp(`\\n\\s*${key}: \\{([^}]*)\\}`));
  return m ? m[1] : "";
}

const WEB_VIEW = code("src/components/discover/DiscoverView.tsx");
const WEB_PIN = code("src/components/discover/PinFeed.tsx");
const WEB_FILTER = code("src/components/discover/DiscoverFilter.tsx");
const WEB_PAGE = code("src/app/(app)/discover/page.tsx");
const WEB_HEADER = code("src/components/ui/PageHeader.tsx");
const PHONE = code("apps/mobile/app/(tabs)/discover.tsx");

const pin = (id: string, over: Record<string, unknown> = {}) => ({
  id, user_id: "u", caption: null, body: null, image_url: `https://x/${id}.jpg`, image_urls: null, aspect_ratio: 1, hashtags: null,
  hype_count: 0, comment_count: 0, save_count: 0, share_count: 0, created_at: "2026-12-14T10:00:00Z", profiles: null, ...over,
});

describe("the pin board", () => {
  it("three columns, 24 at a time, a Shot 9:16: the web's numbers", () => {
    expect(WEB_PIN).toMatch(/const COLUMNS = 3;/);
    expect(WEB_PIN).toMatch(/const STEP = 24;/);
    expect(WEB_PIN).toMatch(/const SHOT_HEIGHT = 16 \/ 9;/);
    expect([COLUMNS, STEP, SHOT_HEIGHT]).toEqual([3, 24, 16 / 9]);
  });

  it("mixes Shots through the posts exactly as the web's first load does", () => {
    const posts = Array.from({ length: 20 }, (_, i) => pin(`p${i}`));
    const shots = Array.from({ length: 5 }, (_, i) => ({ id: `s${i}` }));
    expect(pinTiles(posts, shots)).toEqual(mixShotsSplit(posts, shots).mixed);
    expect(pinTiles(posts, shots).some((t) => t.kind === "shot")).toBe(true);
  });

  it("places by height: a Shot and a text pin are tall, a landscape photo short", () => {
    const tiles = [
      { kind: "shot" as const, item: { id: "s" } },
      { kind: "post" as const, item: pin("wide", { aspect_ratio: 16 / 9 }) },
      { kind: "post" as const, item: pin("text", { image_url: null, caption: "words" }) },
      { kind: "post" as const, item: pin("next", { aspect_ratio: 16 / 9 }) },
    ];
    const cols = pinColumns(tiles as never) as { item: { id: string } }[][];
    expect(cols.map((c) => c.map((t) => t.item.id))).toEqual([["s"], ["wide", "next"], ["text"]]);
  });

  it("a Shot counts as 16:9 tall when the next tile picks its column", () => {
    const sq = (id: string) => ({ kind: "post" as const, item: pin(id) });
    const cols = pinColumns([
      { kind: "shot" as const, item: { id: "s" } } as never,
      { kind: "post" as const, item: pin("text", { image_url: null, caption: "w" }) },
      sq("a"),
      sq("b"),
      sq("c"),
    ]) as { item: { id: string } }[][];
    // Heights 1.78 / 1.25 / 1: b goes under a, c under the text pin.
    expect(cols.map((c) => c.map((t) => t.item.id))).toEqual([["s"], ["text", "c"], ["a", "b"]]);
  });

  it("a pin's picture is its first photo; its words are the caption, else the body", () => {
    expect(imageOf(pin("a", { image_urls: ["https://x/1.jpg", "https://x/2.jpg"] }))).toBe("https://x/1.jpg");
    expect(imageOf(pin("a", { image_url: null }))).toBeNull();
    expect(textOf(pin("a", { caption: "  hi  " }))).toBe("hi");
    expect(textOf(pin("a", { body: "long" }))).toBe("long");
  });

  it("a text pin wears the author's colour, the web's gradient stops", () => {
    expect(WEB_PIN).toContain("linear-gradient(150deg, hsl(${hue} 55% 26%), hsl(${hue} 40% 12%))");
    expect(textPinColours(200)).toEqual(["hsl(200, 55%, 26%)", "hsl(200, 40%, 12%)"]);
  });

  it("4px gutters, 10px corners, the round play mark on a Shot", () => {
    // The phone's board; a wide desktop window draws four across with 12px
    // gaps instead (DX3), which the Expo app never is.
    expect(WEB_PIN).toContain(`className={wide ? "flex items-start gap-3" : "flex items-start gap-1 px-1"}`);
    expect(styleBlock(PHONE, "board")).toMatch(/gap: 4, paddingHorizontal: 4 /);
    expect(styleBlock(PHONE, "pin")).toMatch(/borderRadius: 10,/);
    expect(WEB_PIN).toContain(`absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/50`);
    expect(styleBlock(PHONE, "playMark")).toMatch(/right: 6, top: 6, width: 24, height: 24, borderRadius: 12, backgroundColor: "rgba\(0, 0, 0, 0\.5\)"/);
  });

  it("For You reshuffles on a pull, as the web's refresh does", () => {
    expect(WEB_VIEW).toMatch(/reshuffle\(rankedPosts, refreshCount\)/);
    expect(PHONE).toMatch(/reshuffle\(data\.posts, refreshCount\)/);
    expect(PHONE).toMatch(/setRefreshCount\(\(n\) => n \+ 1\);/);
  });
});

describe("the filter", () => {
  it("Browse is the web's five, in order, with the web's marks", () => {
    const web = [...WEB_FILTER.matchAll(/\{ id: "([^"]+)", icon: (\w+) \}/g)].map((m) => [m[1], m[2]]);
    expect(web).toEqual(BROWSE.map((b) => [b.id, b.icon]));
  });

  it("each topic wears the web's mark, and every topic has one", () => {
    for (const [topic, icon] of Object.entries(TOPIC_ICONS)) {
      expect(WEB_FILTER).toMatch(new RegExp(`"?${topic.replace("&", "\\&")}"?: ${icon},`));
    }
    expect(Object.keys(TOPIC_ICONS).sort()).toEqual(CATEGORY_DEFS.map((c) => c.label).sort());
  });

  it("the list: 236 wide, rounded 20, rows h-10 rounded-xl, a radio of accent", () => {
    expect(WEB_FILTER).toContain(`w-[236px] origin-top-right overflow-hidden rounded-[20px] border border-border bg-elevated/95`);
    expect(styleBlock(PHONE, "menu")).toMatch(/right: 16, width: 236, borderRadius: 20, borderWidth: 1,/);
    expect(WEB_FILTER).toContain(`flex h-10 w-full items-center gap-3 rounded-xl px-2.5 text-left text-[14px]`);
    expect(styleBlock(PHONE, "row")).toMatch(/height: 40, flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 12, paddingHorizontal: 10 /);
    expect(styleBlock(PHONE, "radio")).toMatch(/width: 16, height: 16, borderRadius: 8, borderWidth: 1/);
    expect(PHONE).toMatch(/borderColor: on \? palette\.accent : "rgba\(255, 255, 255, 0\.22\)"/);
  });

  it("the button: 44, rounded-2xl, the accent dot only off For You", () => {
    expect(WEB_FILTER).toContain(`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border bg-surface`);
    expect(styleBlock(PHONE, "filterButton")).toMatch(/width: 44, height: 44, borderRadius: 16, borderWidth: 1/);
    expect(PHONE).toMatch(/\{cat !== "For You" && <View style=\{styles\.filterDot\} \/>\}/);
  });
});

describe("the page", () => {
  it("its own header: a back arrow, a 17px extrabold title, 56px under the notch", () => {
    expect(WEB_PAGE).toMatch(/<PageHeader title="Discover" showBack \/>/);
    expect(WEB_HEADER).toContain(`h-[calc(3.5rem+var(--sat))]`);
    expect(WEB_HEADER).toContain(`text-[17px] font-extrabold tracking-tight`);
    expect(PHONE).toMatch(/height: 56 \+ topInset/);
    expect(styleBlock(PHONE, "title")).toMatch(/fontFamily: family\.extrabold, fontSize: 17, letterSpacing: -0\.425/);
    expect(PHONE).toMatch(/<ChevronLeft size=\{24\}/);
  });

  it("search beside the filter, the web's px-4 py-2.5 row", () => {
    expect(WEB_VIEW).toContain(`chrome-bar flex items-center gap-2 px-4 py-2.5`);
    expect(styleBlock(PHONE, "searchRow")).toMatch(/gap: 8, paddingHorizontal: 16, paddingVertical: 10,/);
  });

  it("each view has the web's title and empty words", () => {
    for (const words of ["Blowing up 🔥", "No Shots fired yet", "Be the first one on the reel.", "No suggestions yet", "No tags trending", "Nothing to discover yet", "Say hi first", "New this week"]) {
      expect(WEB_VIEW, words).toContain(words);
      expect(PHONE, words).toContain(words);
    }
  });

  it("a creator's Follow is the web's: follow_user / unfollow_user, put back when refused", () => {
    const toggle = PHONE.slice(PHONE.indexOf("async function toggle()"), PHONE.indexOf("return (", PHONE.indexOf("async function toggle()")));
    expect(toggle).toMatch(/setFollow\(supabase as never, prev \? "unfollow_user" : "follow_user", person\.id\)/);
    expect(toggle).toMatch(/if \("error" in result\) setFollowing\(prev\);/);
  });
});

/** A fake client that answers by table/rpc and records what was asked. */
function fake(answers: Record<string, { data: unknown; error: unknown }>) {
  const asked: string[] = [];
  const builder = (name: string) => {
    const parts = [name];
    const b: Record<string, unknown> = {};
    for (const op of ["select", "eq", "neq", "gt", "is", "in", "order", "limit"]) {
      b[op] = (...a: unknown[]) => {
        parts.push(`${op}(${JSON.stringify(a)})`);
        return b;
      };
    }
    b.maybeSingle = () => b;
    b.then = (res: (a: unknown) => unknown) => {
      asked.push(parts.join("."));
      return Promise.resolve(res(answers[name] ?? { data: [], error: null }));
    };
    return b;
  };
  return {
    asked,
    client: {
      from: (t: string) => builder(t),
      rpc: (fn: string, args?: unknown) => {
        asked.push(`rpc:${fn}:${JSON.stringify(args ?? {})}`);
        return Promise.resolve(answers[`rpc:${fn}`] ?? { data: fn === "get_affinity" ? {} : [], error: null });
      },
    },
  };
}

describe("loadDiscover reads what the web's page reads", () => {
  const posts = Array.from({ length: 15 }, (_, i) =>
    pin(`p${i}`, { user_id: `a${i}`, hashtags: i < 3 ? ["#Music"] : null, hype_count: 15 - i }),
  );
  const shots = [
    { id: "s1", user_id: "a1", media_url: "m", poster_url: null, caption: null, hype_count: 1, comment_count: 0, save_count: 0, share_count: 0, created_at: "2026-12-14T10:00:00Z", profiles: null },
    { id: "s2", user_id: "blocked", media_url: "m", poster_url: null, caption: null, hype_count: 9, comment_count: 0, save_count: 0, share_count: 0, created_at: "2026-12-14T10:00:00Z", profiles: null },
  ];

  it("Shots with the web's filter, Blowing Up, the Shots view, topic rails", async () => {
    const f = fake({
      posts: { data: posts, error: null },
      shots: { data: shots, error: null },
      "rpc:blocked_either_way": { data: ["blocked"], error: null },
    });
    const d = await loadDiscover(f.client as never, "me");
    expect(f.asked).toContain(
      `shots.select(["id, media_url, poster_url, caption, hype_count, comment_count, save_count, share_count, hide_hype_count, hide_share_count, allow_rehype, created_at, user_id, profiles!shots_user_id_fkey(id, display_name, username, avatar_hue, avatar_url)"]).neq(["user_id","me"]).is(["removed_at",null]).order(["created_at",{"ascending":false}]).limit([80])`,
    );
    expect(d.trendingPosts).toEqual(d.posts.slice(0, TRENDING));
    expect(TRENDING).toBe(12);
    expect(WEB_PAGE).toMatch(/rankedPosts\.slice\(0, 12\)/);
    expect(d.feedShots.map((s) => s.id)).toEqual(["s1"]);
    expect(d.trendingShots).toEqual(d.feedShots.slice(0, TRENDING));
    expect(d.rails.map((r) => r.label)).toEqual(["Music"]);
    expect(d.rails[0].posts.map((p) => p.id).sort()).toEqual(["p0", "p1", "p2"]);
  });

  it("asks discover_quality for the ids it holds, and a refusal ranks without it", async () => {
    const f = fake({
      posts: { data: posts.slice(0, 2), error: null },
      shots: { data: shots.slice(0, 1), error: null },
      "rpc:discover_quality": { data: null, error: { message: "nope" } },
    });
    const d = await loadDiscover(f.client as never, "me");
    expect(f.asked).toContain(`rpc:discover_quality:{"p_post_ids":["p0","p1"],"p_shot_ids":["s1"]}`);
    expect(d.posts.length).toBe(2);
    expect(WEB_PAGE).toMatch(/supabase\.rpc\("discover_quality" as never, \{\s*p_post_ids:/);
  });

  it("a quality row moves a post up", async () => {
    const two = [pin("x", { user_id: "a" }), pin("y", { user_id: "b" })];
    const plain = await loadDiscover(fake({ posts: { data: two, error: null } }).client as never, "me");
    const boosted = await loadDiscover(
      fake({
        posts: { data: two, error: null },
        "rpc:discover_quality": { data: [{ kind: "post", id: plain.posts[1].id, hype_rate: 1, completion: null }], error: null },
      }).client as never,
      "me",
    );
    expect(boosted.posts[0].id).toBe(plain.posts[1].id);
  });
});
