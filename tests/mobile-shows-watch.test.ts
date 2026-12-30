import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { RING_COLUMNS, buildRing, loadRing, ringOrder, type RingShow } from "../apps/mobile/src/shows/ring";
import { REEL_COLUMNS, loadReel, recordView, toReelShow } from "../apps/mobile/src/shows/reel";

/**
 * Watching Shows on the phone: the row on Home and the reel a bubble
 * opens, as the web's home page and /shows/[showId] read them.
 */

const prof = (name: string, hue = 100) => ({ display_name: name, username: name.toLowerCase(), avatar_hue: hue, avatar_url: null });

describe("the ring, grouped as the web groups it", () => {
  // Newest first, as both queries ask.
  const shows: RingShow[] = [
    { id: "a3", user_id: "a", audience: "everyone", profiles: prof("Ana") },
    { id: "b1", user_id: "b", audience: "hypers", profiles: [prof("Ben")] },
    { id: "a2", user_id: "a", audience: "everyone", profiles: prof("Ana") },
    { id: "c1", user_id: "c", audience: "everyone", collab: { id: "k", title: "Trip" }, profiles: prof("Cy") },
    { id: "a1", user_id: "a", audience: "everyone", profiles: prof("Ana") },
  ];

  it("one bubble per person, entering at their oldest Show", () => {
    const ring = buildRing(shows, new Set(), new Set());
    const ana = ring.find((b) => b.name === "Ana")!;
    expect(ana.id).toBe("a1");
    expect(ana.latestId).toBe("a3");
    expect(ring.filter((b) => b.name === "Ana")).toHaveLength(1);
  });

  it("at the oldest one not yet watched", () => {
    const ana = buildRing(shows, new Set(["a1"]), new Set()).find((b) => b.name === "Ana")!;
    expect(ana.id).toBe("a2");
    expect(ana.seen).toBe(false);
  });

  it("grey only when every one of theirs is watched, and then it opens at the start", () => {
    const ana = buildRing(shows, new Set(["a1", "a2", "a3"]), new Set()).find((b) => b.name === "Ana")!;
    expect(ana.seen).toBe(true);
    expect(ana.id).toBe("a1");
  });

  it("gold when any went to a narrower room than everybody", () => {
    const ring = buildRing(shows, new Set(), new Set());
    expect(ring.find((b) => b.name === "Ben")!.restricted).toBe(true);
    expect(ring.find((b) => b.name === "Ana")!.restricted).toBe(false);
    // Narrower on an older Show than the one that made the bubble still counts.
    const mixed = buildRing(
      [
        { id: "d2", user_id: "d", audience: "everyone", profiles: prof("Dee") },
        { id: "d1", user_id: "d", audience: "hypers", profiles: prof("Dee") },
      ],
      new Set(),
      new Set(),
    );
    expect(mixed[0].restricted).toBe(true);
  });

  it("a shared Show is one bubble under its title", () => {
    const trip = buildRing(shows, new Set(), new Set()).find((b) => b.shared)!;
    expect(trip.name).toBe("Trip");
    expect(trip.id).toBe("c1");
  });

  it("blocked people never, and a Show from both queries once", () => {
    const ring = buildRing([...shows, shows[0]], new Set(), new Set(["b"]));
    expect(ring.some((b) => b.name === "Ben")).toBe(false);
    const ana = ring.find((b) => b.name === "Ana")!;
    expect(ana.id).toBe("a1");
    expect(buildRing([shows[0], shows[0]], new Set(["a3"]), new Set())[0].seen).toBe(true);
  });

  it("unseen first, seen to the right, each keeping its order", () => {
    const order = ringOrder(buildRing(shows, new Set(["b1"]), new Set())).map((b) => b.name);
    expect(order).toEqual(["Ana", "Trip", "Ben"]);
  });
});

type Call = { table: string; ops: [string, unknown[]][] };

function fakeClient(data: Record<string, unknown>) {
  const calls: Call[] = [];
  const client = {
    from(table: string) {
      const call: Call = { table, ops: [] };
      calls.push(call);
      const key = () => {
        const sel = call.ops.find(([op]) => op === "select")?.[1][0];
        const has = (op: string, col: string) => call.ops.some(([o, a]) => o === op && a[0] === col);
        if (table === "shows" && has("in", "collab_id")) return "collabShows";
        if (table === "shows" && has("in", "user_id")) return "followedShows";
        if (table === "shows" && sel === "id") return "mine";
        return table;
      };
      const result = () => ({ data: data[key()] ?? [], error: (data[`${key()}:error`] as unknown) ?? null });
      const b: Record<string, unknown> = {};
      for (const op of ["select", "eq", "gt", "in", "not", "order", "limit", "is"]) {
        b[op] = (...args: unknown[]) => {
          call.ops.push([op, args]);
          return b;
        };
      }
      b.maybeSingle = async () => {
        call.ops.push(["maybeSingle", []]);
        const r = result();
        return { data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data, error: r.error };
      };
      b.upsert = async (...args: unknown[]) => {
        call.ops.push(["upsert", args]);
        return { data: null, error: null };
      };
      b.then = (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => Promise.resolve(result()).then(ok, bad);
      return b;
    },
    rpc: async () => ({ data: [], error: null }),
  };
  return { client, calls };
}

describe("loading the ring", () => {
  it("asks the web's columns, for the people you follow, live only", async () => {
    const f = fakeClient({
      follows: [{ following_id: "a" }],
      profiles: [{ display_name: "Me", avatar_hue: 5 }],
      mine: [{ id: "m1" }, { id: "m2" }],
      followedShows: [{ id: "a1", user_id: "a", audience: "everyone", profiles: prof("Ana") }],
      show_views: [{ show_id: "a1" }],
    });
    const now = new Date("2026-12-14T08:00:00Z");
    const out = await loadRing(f.client as never, "me", now);
    const followed = f.calls.find((c) => c.table === "shows" && c.ops.some(([o, a]) => o === "in" && a[0] === "user_id"))!;
    expect(followed.ops).toContainEqual(["select", [RING_COLUMNS]]);
    expect(followed.ops).toContainEqual(["in", ["user_id", ["a"]]]);
    expect(followed.ops).toContainEqual(["gt", ["expires_at", now.toISOString()]]);
    const own = f.calls.find((c) => c.table === "shows" && c.ops.some(([o, a]) => o === "eq" && a[0] === "user_id"))!;
    expect(own.ops).toContainEqual(["eq", ["user_id", "me"]]);
    expect(own.ops).toContainEqual(["gt", ["expires_at", now.toISOString()]]);
    const views = f.calls.find((c) => c.table === "show_views")!;
    expect(views.ops).toContainEqual(["eq", ["viewer_id", "me"]]);
    expect(out.bubbles[0].seen).toBe(true);
    expect(out.own).toMatchObject({ name: "Me", hasActiveShow: true, showId: "m1", latestShowId: "m2" });
  });

  it("follow nobody and no followed-Shows query is sent", async () => {
    const f = fakeClient({ follows: [] });
    const out = await loadRing(f.client as never, "me");
    expect(f.calls.some((c) => c.table === "shows" && c.ops.some(([o, a]) => o === "in" && a[0] === "user_id"))).toBe(false);
    expect(out.bubbles).toEqual([]);
    expect(out.own.hasActiveShow).toBe(false);
  });

  it("collabs you joined bring their Shows in, joined ones only", async () => {
    const f = fakeClient({
      follows: [],
      show_collab_members: [{ collab_id: "k" }],
      collabShows: [{ id: "c1", user_id: "z", collab: { id: "k", title: "Trip" }, profiles: prof("Zed") }],
    });
    const out = await loadRing(f.client as never, "me");
    const members = f.calls.find((c) => c.table === "show_collab_members")!;
    expect(members.ops).toContainEqual(["not", ["joined_at", "is", null]]);
    expect(out.bubbles.map((b) => b.name)).toEqual(["Trip"]);
  });

  it("the ring's columns are the web's, word for word", () => {
    expect(readFileSync("src/app/(app)/home/page.tsx", "utf8")).toContain(`"${RING_COLUMNS}"`);
  });
});

describe("the reel a bubble opens", () => {
  it("that person's live Shows outside any collab, oldest first, starting at the one tapped", async () => {
    const f = fakeClient({
      shows: [
        { id: "s1", user_id: "a", collab_id: null, media_url: "u1", created_at: "t1", profiles: prof("Ana"), layers: [] },
        { id: "s2", user_id: "a", collab_id: null, media_url: "u2", created_at: "t2", profiles: prof("Ana"), layers: [] },
      ],
    });
    const out = await loadReel(f.client as never, "s2", new Date("2026-12-14T08:00:00Z"));
    expect(out!.start).toBe(1);
    const reel = f.calls[1];
    expect(reel.ops).toContainEqual(["select", [REEL_COLUMNS]]);
    expect(reel.ops).toContainEqual(["order", ["created_at", { ascending: true }]]);
    expect(reel.ops).toContainEqual(["eq", ["user_id", "a"]]);
    expect(reel.ops).toContainEqual(["is", ["collab_id", null]]);
    expect(reel.ops).toContainEqual(["gt", ["expires_at", "2026-12-14T08:00:00.000Z"]]);
  });

  it("a Show in a collab opens the collab's reel", async () => {
    const f = fakeClient({ shows: [{ id: "c1", user_id: "z", collab_id: "k", media_url: "u", profiles: prof("Zed") }] });
    await loadReel(f.client as never, "c1");
    expect(f.calls[1].ops).toContainEqual(["eq", ["collab_id", "k"]]);
    expect(f.calls[1].ops.some(([o, a]) => o === "eq" && a[0] === "user_id")).toBe(false);
  });

  it("gone or expired is null; a refused read is said, not shown as gone", async () => {
    expect(await loadReel(fakeClient({ shows: [] }).client as never, "x")).toBeNull();
    await expect(loadReel(fakeClient({ shows: [], "shows:error": { message: "denied" } }).client as never, "x")).rejects.toThrow(
      /denied/,
    );
  });

  it("the reel's columns carry the trim, the web's lesson", () => {
    expect(REEL_COLUMNS).toContain("trim_start");
    expect(REEL_COLUMNS).toContain("trim_end");
    expect(REEL_COLUMNS).toContain("profiles!shows_user_id_fkey(");
  });

  // 15 Dec 2026: the Show carries its layers, not a count of them, because the
  // phone now draws them (src/shows/LayerStack.tsx).
  it("a row becomes a Show with its author and the layers it carries", () => {
    const s = toReelShow({
      id: "s",
      user_id: "a",
      media_url: "m",
      profiles: [{ display_name: null, username: "ana", avatar_hue: 7, avatar_url: "https://x/a.jpg" }],
      layers: [{ id: "l", type: "text", x: 0.5, y: 0.5, scale: 1, rotation: 0, look: 0, payload: { text: "hi" } }],
    });
    expect(s.author).toEqual({ name: "ana", username: "ana", hue: 7, avatarUrl: "https://x/a.jpg" });
    expect(s.layers.map((l) => [l.id, l.type, l.payload])).toEqual([["l", "text", { text: "hi" }]]);
  });
});

describe("a view, as the web records one", () => {
  it("once per person per Show", async () => {
    const f = fakeClient({});
    await recordView(f.client as never, { id: "s", user_id: "a" }, "me");
    expect(f.calls[0].table).toBe("show_views");
    expect(f.calls[0].ops).toContainEqual([
      "upsert",
      [{ show_id: "s", viewer_id: "me" }, { onConflict: "show_id,viewer_id", ignoreDuplicates: true }],
    ]);
  });

  it("never for the author, nor signed out", async () => {
    const f = fakeClient({});
    await recordView(f.client as never, { id: "s", user_id: "me" }, "me");
    await recordView(f.client as never, { id: "s", user_id: "a" }, null);
    expect(f.calls).toHaveLength(0);
  });
});

function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .split("\n")
    .filter((line) => !/^\s*import\b/.test(line))
    .join("\n");
}

describe("the screens", () => {
  const viewer = code("apps/mobile/app/shows/[showId].tsx");

  it("Home draws the row above the feed and reads it again on return", () => {
    const home = code("apps/mobile/app/(tabs)/home.tsx");
    // 30 Dec 2026: the header belongs to For You, which now has two sibling
    // feeds (Following, Hype buddies) with no Shows row of their own.
    expect(home).toMatch(/ListHeaderComponent=\{[\s\S]{0,120}?tab === "foryou" \? \(\s*<View[^\n]*>\s*<ShowsRow own=\{ring\?\.own \?\? null\} bubbles=\{ring\?\.bubbles \?\? \[\]\} \/>/);
    expect(home).toMatch(/useFocusEffect\(\s*useCallback\(\(\) => \{[\s\S]*?await loadRing\(/);
  });

  // 16 Dec 2026: the effect now first skips a board's Shot or upload, which
  // has no Show row to take a view (tests/mobile-showcase.test.ts).
  it("the viewer marks the Show watched and records the view when it is on screen", () => {
    const effect = viewer.slice(viewer.indexOf("useEffect(() => {\n    if (!countsView) return;"), viewer.indexOf("const start = show.trim_start"));
    expect(effect.length).toBeGreaterThan(0);
    expect(effect).toMatch(/markWatched\(show\.id\)/);
    expect(effect).toMatch(/recordView\(supabase as never, show, viewerId\)/);
  });

  it("the press is core's storyGesture, as on the web", () => {
    expect(viewer).toMatch(/const move = storyGesture\(\{/);
    expect(viewer).toMatch(/if \(move === "next"\) layout\.current\.next\(\);/);
    expect(viewer).toMatch(/else if \(move === "prev"\) layout\.current\.prev\(\);/);
    expect(viewer).toMatch(/else if \(move === "close"\) layout\.current\.close\(\);/);
  });

  it("how long a Show stays is core's showDurationMs, over the window that plays", () => {
    expect(viewer).toMatch(/const duration = showDurationMs\(show\.media_url, windowSecs\);/);
    expect(viewer).toMatch(/\(show\.trim_end \?\? clipSecs\) - start/);
  });

  it("a stranger's Show can be reported or blocked", () => {
    expect(viewer).toMatch(/type: "show" as const/);
    expect(viewer).toMatch(/<SafetyMenu/);
  });

  // 15 Dec 2026: only a layer the phone cannot draw yet earns the note now;
  // the drawn kinds are drawn (tests/mobile-show-layers.test.ts).
  it("a Show with a layer the phone can't draw says so", () => {
    expect(viewer).toMatch(/const undrawn = hasUndrawn\(show\.layers\);/);
    expect(viewer).toMatch(/\{undrawn \? \(\s*<Text style=\{styles\.note\}>/);
  });

  it("the last Show in a reel leaves, as the web's does", () => {
    expect(viewer).toMatch(/onNext=\{\(\) => \(idx < reel\.shows\.length - 1 \? setIdx\(idx \+ 1\) : close\(\)\)\}/);
  });

  /*
   * DEFECT (16 Dec 2026): the phone's stack keeps a screen mounted under the
   * one pushed over it, unlike the web, where leaving the viewer unmounts it.
   * So a viewer left behind (a mention's "View profile" from 15 Dec, and
   * Add yours) kept its clock running, and at the end of its Shows called
   * close(), whose router.back() popped the screen ON TOP of it. The clock
   * now holds whenever the viewer is not the focused screen.
   */
  it("the clock holds while another screen covers the viewer", () => {
    const focus = viewer.match(/useFocusEffect\(\s*useCallback\(\(\) => \{([\s\S]*?)\}, \[\]\),?\s*\);/);
    expect(focus).not.toBeNull();
    expect(focus![1]).toMatch(/setAway\(false\);\s*return \(\) => setAway\(true\);/);
    expect(viewer).toMatch(/const paused = [^;]*\baway\b[^;]*;/);
  });
});
