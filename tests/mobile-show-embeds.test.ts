import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  CARD_OWNER_COLUMNS,
  MINE_LIMIT,
  MY_POST_COLUMNS,
  MY_SHOT_COLUMNS,
  POST_EMBED_COLUMNS,
  SHOT_EMBED_COLUMNS,
  authorOf,
  embeddedOf,
  loadEmbeds,
  loadMine,
  spotlightOf,
  type EmbedClient,
  type Query,
} from "../apps/mobile/src/shows/embeds";
import { opensAs, placeEmbedIn, restoreIn, restyleIn } from "../apps/mobile/src/create/arrange";
import { hslToHex, toHex } from "../apps/mobile/src/profile/css-color";
import { cardEdge } from "../packages/core/src/profile-card";
import { MAX_LAYERS, type ShowLayer } from "../packages/core/src/show-layers";

/**
 * Posts, Shots, Spotlight pages and Hype cards on a Show, on the phone
 * (17 Dec 2026). The reads take their client as an argument and are driven
 * with a fake one; the arrange rules are pure and driven; what lives in JSX
 * (the tray tile, the sheet's words, the viewer's wiring) is read as text
 * with comments stripped, against the web's own files.
 */

function code(p: string): string {
  return readFileSync(p, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\s*\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function layer(id: string, type: ShowLayer["type"], payload: Record<string, unknown>, over: Partial<ShowLayer> = {}): ShowLayer {
  return { id, type, x: 0.5, y: 0.45, scale: 1, rotation: 0, look: 0, payload, ...over } as ShowLayer;
}

type Call = { table: string; steps: [string, ...unknown[]][] };

/** A Supabase stand-in: records every chained step and answers by table. */
function fakeClient(answers: Record<string, { data: unknown; error: unknown }>) {
  const calls: Call[] = [];
  const rpcs: string[] = [];
  const query = (call: Call): Query => {
    const q = {
      then: (ok: (r: { data: unknown; error: unknown }) => unknown, bad?: (e: unknown) => unknown) =>
        Promise.resolve(answers[call.table] ?? { data: [], error: null }).then(ok, bad),
    } as unknown as Query;
    for (const step of ["select", "in", "eq", "is", "order", "limit"] as const) {
      (q as unknown as Record<string, unknown>)[step] = (...args: unknown[]) => {
        call.steps.push([step, ...args]);
        return q;
      };
    }
    return q;
  };
  const client: EmbedClient = {
    from: (table) => {
      const call: Call = { table, steps: [] };
      calls.push(call);
      return query(call);
    },
    rpc: (fn) => {
      rpcs.push(fn);
      return Promise.resolve(answers[`rpc:${fn}`] ?? { data: [], error: null });
    },
  };
  return { client, calls, rpcs };
}

const WEB_VIEWER = code("src/components/shows/ShowViewer.tsx");
const WEB_PICKERS = code("src/components/shows/ShowWidgetPickers.tsx");

describe("the selects are the web's, word for word", () => {
  it("what a Show's embeds read", () => {
    expect(WEB_VIEWER).toContain(`.select("${POST_EMBED_COLUMNS}")`);
    expect(WEB_VIEWER).toContain(`.select("${SHOT_EMBED_COLUMNS}")`);
    expect(WEB_VIEWER).toContain(`.select("${CARD_OWNER_COLUMNS}")`);
  });

  it("what the picker lists, and how many", () => {
    expect(WEB_PICKERS).toContain(`.select("${MY_POST_COLUMNS}")`);
    expect(WEB_PICKERS).toContain(`.select("${MY_SHOT_COLUMNS}")`);
    expect(WEB_PICKERS.match(new RegExp(`\\.limit\\(${MINE_LIMIT}\\)`, "g"))).toHaveLength(2);
  });
});

describe("loadEmbeds", () => {
  const layers = [
    layer("t", "text", { text: "hi" }),
    layer("p", "post", { postId: "post-1" }),
    layer("s", "shot", { shotId: "shot-1" }),
    layer("h", "hypecard", { ownerId: "user-1" }),
    layer("g", "spotlight", { ownerId: "user-2" }),
  ];

  it("reads nothing for a Show with nothing embedded", async () => {
    const { client, calls, rpcs } = fakeClient({});
    expect(await loadEmbeds(client, [layer("t", "text", { text: "hi" })])).toEqual({});
    expect(calls).toHaveLength(0);
    expect(rpcs).toHaveLength(0);
  });

  it("reads each kind by id, leaving taken-down posts and Shots out", async () => {
    const { client, calls, rpcs } = fakeClient({});
    await loadEmbeds(client, layers);
    const by = (t: string) => calls.find((c) => c.table === t)?.steps;
    expect(by("posts")).toEqual([["select", POST_EMBED_COLUMNS], ["in", "id", ["post-1"]], ["is", "removed_at", null]]);
    expect(by("shots")).toEqual([["select", SHOT_EMBED_COLUMNS], ["in", "id", ["shot-1"]], ["is", "removed_at", null]]);
    expect(by("profiles")).toEqual([["select", CARD_OWNER_COLUMNS], ["in", "id", ["user-1"]]]);
    expect(rpcs).toEqual(["get_notes"]);
  });

  it("only asks for the kinds that are there", async () => {
    const { client, calls, rpcs } = fakeClient({});
    await loadEmbeds(client, [layer("s", "shot", { shotId: "shot-1" })]);
    expect(calls.map((c) => c.table)).toEqual(["shots"]);
    expect(rpcs).toEqual([]);
  });

  it("draws what it found, as the web's EmbedState", async () => {
    const { client } = fakeClient({
      posts: { data: [{ id: "post-1", image_url: null, image_urls: ["a.jpg", "b.jpg"], caption: null, body: "words", author: [{ username: "ana" }] }], error: null },
      shots: { data: [{ id: "shot-1", poster_url: "p.jpg", caption: "clip", media_url: "v.mp4", author: { username: "bo" } }], error: null },
      profiles: { data: [{ id: "user-1", username: "cy", display_name: "Cy", avatar_url: "c.jpg", avatar_hue: 120, member_no: 7, created_at: "2026-11-01" }], error: null },
      "rpc:get_notes": { data: [{ user_id: "user-2", text: "today", image_url: null, username: "di" }], error: null },
    });
    const out = await loadEmbeds(client, layers);
    expect(out.p).toEqual({ thumb: "a.jpg", caption: "words", author: "ana" });
    expect(out.s).toEqual({ thumb: "p.jpg", caption: "clip", video: "v.mp4", author: "bo" });
    expect(out.h).toEqual({ thumb: "c.jpg", caption: "Cy", author: "cy", memberNo: 7, since: "2026-11-01", hue: 120 });
    expect(out.g).toEqual({ thumb: null, caption: "today", color: null, author: "di" });
    expect(out.t).toBeUndefined();
  });

  it("anything not found, or a failed read, is gone rather than an error", async () => {
    const { client } = fakeClient({
      posts: { data: null, error: { message: "boom" } },
      shots: { data: [], error: null },
    });
    const out = await loadEmbeds(client, layers);
    for (const id of ["p", "s", "h", "g"]) expect(out[id], id).toEqual({ thumb: null, caption: null, gone: true });
  });
});

describe("loadMine", () => {
  it("nobody signed in lists nothing and asks nothing", async () => {
    const { client, calls } = fakeClient({});
    expect(await loadMine(client, null)).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it("your own, not taken down, newest first, posts then Shots", async () => {
    const { client, calls } = fakeClient({
      posts: { data: [{ id: "p1", image_url: "a.jpg", caption: "c" }], error: null },
      shots: { data: [{ id: "s1", poster_url: "p.jpg", caption: null, media_url: "v.mp4" }], error: null },
    });
    expect(await loadMine(client, "me")).toEqual([
      { kind: "post", id: "p1", thumb: "a.jpg", caption: "c" },
      { kind: "shot", id: "s1", thumb: "p.jpg", caption: null, video: "v.mp4" },
    ]);
    for (const [table, cols] of [["posts", MY_POST_COLUMNS], ["shots", MY_SHOT_COLUMNS]] as const) {
      expect(calls.find((c) => c.table === table)?.steps).toEqual([
        ["select", cols],
        ["eq", "user_id", "me"],
        ["is", "removed_at", null],
        ["order", "created_at", { ascending: false }],
        ["limit", MINE_LIMIT],
      ]);
    }
  });
});

describe("small readers", () => {
  it("an author is an object or a one-item list", () => {
    expect(authorOf({ username: "a" })).toBe("a");
    expect(authorOf([{ username: "b" }])).toBe("b");
    expect(authorOf(null)).toBeNull();
  });

  it("a Spotlight page is the owner's, or ended", () => {
    expect(spotlightOf([{ user_id: "x", text: "t" }], "y")).toBeUndefined();
    expect(spotlightOf(null, "y")).toBeUndefined();
    expect(spotlightOf([{ user_id: "y", text: "t", image_url: "i", username: "u" }], "y")).toEqual({ thumb: "i", caption: "t", color: null, author: "u" });
  });

  it("only the four kinds are embedded", () => {
    const all = [layer("a", "text", {}), layer("b", "post", {}), layer("c", "music", {}), layer("d", "hypecard", {})];
    expect(embeddedOf(all).map((l) => l.id)).toEqual(["b", "d"]);
  });
});

describe("placing one", () => {
  it("a post or Shot opens its styles", () => {
    expect(opensAs({ type: "post" })).toBe("embed");
    expect(opensAs({ type: "shot" })).toBe("embed");
    expect(opensAs({ type: "hypecard" })).toBeNull();
  });

  it("the first lands like any other layer", () => {
    const next = placeEmbedIn([layer("t", "text", { text: "a" })], { kind: "shot", id: "s1" }, "n")!;
    expect(next.map((l) => l.id)).toEqual(["t", "n"]);
    expect(next[1].type).toBe("shot");
    expect(next[1].payload).toEqual({ shotId: "s1" });
  });

  it("one per Show: another swaps it, in its place", () => {
    const old = layer("o", "post", { postId: "p1", style: "tall" }, { x: 0.2, y: 0.8, scale: 1.4, rotation: 12 });
    const next = placeEmbedIn([layer("t", "text", { text: "a" }), old], { kind: "post", id: "p2" }, "n")!;
    expect(next.map((l) => l.id)).toEqual(["t", "n"]);
    expect(next[1]).toMatchObject({ type: "post", payload: { postId: "p2" }, x: 0.2, y: 0.8, scale: 1.4, rotation: 12 });
  });

  it("a full Show takes no more", () => {
    const full = Array.from({ length: MAX_LAYERS }, (_, i) => layer(`t${i}`, "text", { text: "a" }));
    expect(placeEmbedIn(full, { kind: "post", id: "p" }, "n")).toBeNull();
  });

  it("restyling touches only that post or Shot; Cancel puts it back", () => {
    const before = layer("p", "post", { postId: "p1" });
    const other = layer("t", "text", { text: "a" });
    const styled = restyleIn([other, before], "p", "bubble");
    expect(styled[1].payload).toEqual({ postId: "p1", style: "bubble" });
    expect(styled[0]).toBe(other);
    expect(restyleIn([other], "t", "bubble")[0]).toBe(other);
    expect(restoreIn(styled, before)[1]).toBe(before);
  });
});

describe("the Hype card's edge", () => {
  it("reads the hsl() the core gives", () => {
    expect(hslToHex("hsl(0, 100%, 50%)")).toBe("#ff0000");
    expect(hslToHex("hsl(200 75% 52%)")).toBe("#29a3e0");
    expect(hslToHex("#fff")).toBeNull();
    expect(toHex("hsl(120 100% 25%)")).toBe("#008000");
    expect(toHex("rgba(1, 2, 3, 0.5)")).toBe("#010203");
  });

  it("every stop of every hue's edge comes out as hex", () => {
    for (const hue of [0, 90, 200, 359]) {
      const stops = [...cardEdge(hue).matchAll(/hsla?\([^)]*\)/g)].map((m) => toHex(m[0]));
      expect(stops.length, String(hue)).toBeGreaterThan(1);
      for (const s of stops) expect(s).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
});

describe("wired on the screens (JSX, read as text)", () => {
  const TRAY = code("apps/mobile/src/create/ShowTray.tsx");
  const WEB_TRAY = code("src/components/shows/StickerTray.tsx");
  const ARRANGE = code("apps/mobile/src/create/ShowArrange.tsx");
  const SHEET = code("apps/mobile/src/create/ShowEmbeds.tsx");
  const WEB_EDITOR = code("src/components/shows/EmbedEditor.tsx");
  const STACK = code("apps/mobile/src/shows/LayerStack.tsx");
  const VIEWER = code("apps/mobile/app/shows/[showId].tsx");

  it("the Hype card tile is the web's line for line", () => {
    const line = (src: string) => src.match(/\{\s*key: "hypecard",[\s\S]*?\},\n/)?.[0];
    expect(line(TRAY)).toBeTruthy();
    expect(line(TRAY)).toBe(line(WEB_TRAY));
  });

  // Platform difference (written in ShowTray.tsx): the phone has no
  // Spotlight pages to embed, so the tile doesn't promise one.
  it("the embed tile says Post or Shot, with the web's zoom and tilt", () => {
    expect(TRAY).toMatch(/\{ key: "embed", label: "Post or Shot", [^\n]*zoom: 0\.55, tilt: -3 \}/);
  });

  it("the sheet and the styles speak the web's words", () => {
    for (const words of ["Embed something of yours", "One per Show — picking another swaps it.", "Finding them…", "Nothing to embed yet"]) {
      expect(WEB_PICKERS, words).toContain(words);
      expect(SHEET, words).toContain(words);
    }
    for (const name of ["Card", "Tall · plays like a reel", "Compact", "Bubble"]) {
      expect(WEB_EDITOR, name).toContain(`name: "${name}"`);
      expect(SHEET, name).toContain(`name: "${name}"`);
    }
    expect(SHEET).toContain('label="Embed style"');
  });

  it("the embed tile opens the picker; the Hype card is yours", () => {
    expect(ARRANGE).toMatch(/"embed"\) \{?\s*setEmbedding\(true\)/);
    expect(ARRANGE).toMatch(/"hypecard"\) \{?\s*if \(me\) add\("hypecard", \{ ownerId: me \}\)/);
    expect(ARRANGE).toMatch(/placeEmbedIn\(layers, choice, id\)/);
    expect(ARRANGE).toContain("blocked={me ? undefined : HYPECARD_ONLY}");
  });

  it("a held post or Shot opens its styles", () => {
    expect(ARRANGE).toMatch(/as === "embed" && layer\) setStyling\(\{ id: end\.id, before: layer \}\)/);
  });

  it("the stack draws each kind", () => {
    expect(STACK).toMatch(/case "post":\s*case "shot":\s*case "spotlight":\s*return <EmbedSticker/);
    expect(STACK).toMatch(/case "hypecard":\s*return <HypeCardSticker/);
  });

  it("the viewer reads them with the rest and hands them to the stack", () => {
    expect(VIEWER).toMatch(/loadEmbeds\(supabase as never, show\.layers\)/);
    expect(VIEWER).toMatch(/embeds[,\s}]/);
  });
});
