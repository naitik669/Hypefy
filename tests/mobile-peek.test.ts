import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  PEEK_HOLD_MS,
  loadPeek,
  openPeek,
  peekBox,
  peekStore,
  setPeekSaved,
} from "../apps/mobile/src/feed/peek";
import { GRID_COLUMNS } from "../apps/mobile/src/profile/posts";
import { SEARCH_POST_COLUMNS } from "../apps/mobile/src/search/load";

/** Holding a post or a Shot on the phone lifts it out, as the web's PostPeek. */

function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/^import[\s\S]*?;$/gm, "");
}

type Answer = { data: unknown; error: { message: string } | null };
function db(answers: Record<string, Answer>) {
  const calls: { table: string; ops: unknown[][] }[] = [];
  const client = {
    from(table: string) {
      const call = { table, ops: [] as unknown[][] };
      calls.push(call);
      const b: Record<string, unknown> = {};
      for (const op of ["select", "eq", "in", "delete", "insert"]) b[op] = (...a: unknown[]) => (call.ops.push([op, ...a]), b);
      b.then = (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) =>
        Promise.resolve(answers[table] ?? { data: [], error: null }).then(ok, no);
      return b;
    },
  };
  return { client: client as never, calls };
}
const row = { user_id: "maya", hype_count: 4, comment_count: 2, repost_count: 1 };
const no: Answer = { data: null, error: { message: "denied" } };

describe("what the peek reads", () => {
  it("a post: its owner, its counts, and what you did to it", async () => {
    const h = db({
      posts: { data: [row], error: null },
      hypes: { data: [{ target_id: "p1" }], error: null },
      saved_posts: { data: [{ post_id: "p1" }], error: null },
    });
    expect(await loadPeek(h.client, { kind: "post", id: "p1" }, "me")).toEqual({
      ownerId: "maya",
      hype: { hyped: true, count: 4 },
      commentCount: 2,
      rehypeCount: 1,
      saved: true,
      rehyped: false,
      shows: { hypes: true, rehype: true },
    });
    const hypes = h.calls.find((c) => c.table === "hypes");
    expect(hypes?.ops).toEqual([["select", "target_id"], ["eq", "user_id", "me"], ["eq", "target_type", "post"], ["in", "target_id", ["p1"]]]);
  });

  it("a Shot reads the Shot tables", async () => {
    const h = db({ shots: { data: [row], error: null }, shot_reposts: { data: [{ shot_id: "s1" }], error: null } });
    const got = await loadPeek(h.client, { kind: "shot", id: "s1" }, "me");
    expect([got.saved, got.rehyped, got.hype.hyped]).toEqual([false, true, false]);
    expect(h.calls.map((c) => c.table).sort()).toEqual(["hypes", "saved_shots", "shot_reposts", "shots"]);
    expect(h.calls.find((c) => c.table === "hypes")?.ops).toContainEqual(["eq", "target_type", "shot"]);
  });

  it("a refused hypes read fails it, for a hype is a toggle; refused saves only leave the mark unlit", async () => {
    const posts = { data: [row], error: null };
    await expect(loadPeek(db({ posts, hypes: no }).client, { kind: "post", id: "p1" }, "me")).rejects.toThrow();
    await expect(loadPeek(db({ posts: { data: [], error: null } }).client, { kind: "post", id: "p1" }, "me")).rejects.toThrow();
    const soft = await loadPeek(db({ posts, saved_posts: no, reposts: no }).client, { kind: "post", id: "p1" }, "me");
    expect([soft.saved, soft.rehyped]).toEqual([false, false]);
  });

  it("saves to the table its kind has", async () => {
    for (const [kind, table, column] of [["post", "saved_posts", "post_id"], ["shot", "saved_shots", "shot_id"]] as const) {
      const h = db({});
      expect(await setPeekSaved(h.client, "me", { kind, id: "x" }, true)).toBe(true);
      expect(h.calls[0]).toEqual({ table, ops: [["insert", { user_id: "me", [column]: "x" }]] });
    }
  });
});

describe("its box", () => {
  const phone = { width: 400, height: 900 };
  it("is the media's own shape, whole", () => {
    expect(peekBox(1, phone)).toEqual({ width: 376, height: 376 });
    const tall = peekBox(9 / 16, phone);
    expect(tall.height).toBeCloseTo(522);
    expect(tall.width / tall.height).toBeCloseTo(9 / 16);
    expect(peekBox(1, { width: 1000, height: 2000 }).width).toBe(440);
    expect(peekBox(0, phone)).toEqual(peekBox(null, phone));
  });
});

describe("holding a tile", () => {
  afterEach(() => peekStore.set(null));

  it("opens what was held and tells the host; words alone do not lift", () => {
    const seen = vi.fn();
    const stop = peekStore.subscribe(seen);
    expect(openPeek({ kind: "post", id: "p", image: null, ratio: null })).toBe(false);
    expect(peekStore.get()).toBeNull();
    // A Shot may have no poster and is still worth holding.
    expect(openPeek({ kind: "shot", id: "s", image: null, video: "v", ratio: 0.5 })).toBe(true);
    expect(peekStore.get()?.id).toBe("s");
    expect(seen).toHaveBeenCalledTimes(1);
    stop();
  });

  it("takes as long as the web's", () => {
    for (const f of ["GridPeek", "FeedCard"]) {
      expect(readFileSync(`src/components/feed/${f}.tsx`, "utf8")).toMatch(new RegExp(`const HOLD_MS = ${PEEK_HOLD_MS};`));
    }
  });

  it("the grids ask for the shape it opens at", () => {
    expect(GRID_COLUMNS).toMatch(/\baspect_ratio\b/);
    expect(SEARCH_POST_COLUMNS).toMatch(/\baspect_ratio\b/);
  });
});

describe("where it is", () => {
  it("on the profile, search and Discover, and drawn once by the root", () => {
    const profile = code("apps/mobile/app/u/[username].tsx");
    expect(profile.match(/peekHold\(/g)).toHaveLength(4);
    expect(code("apps/mobile/app/search.tsx").match(/peekHold\(/g)).toHaveLength(1);
    const discover = code("apps/mobile/app/(tabs)/discover.tsx");
    expect(discover.match(/\{\.\.\.holdShot\(/g)).toHaveLength(2);
    expect(discover).toMatch(/\{\.\.\.held\}/);
    expect(code("apps/mobile/app/_layout.tsx")).toMatch(/<PeekHost \/>/);
  });

  it("a Shot on a profile opens the reel at it, from both tabs", () => {
    const profile = code("apps/mobile/app/u/[username].tsx");
    expect(profile).toMatch(/pathname: "\/shots", params: \{ start: tile\.shot\.id \}/);
    expect(profile).toMatch(/pathname: "\/shots", params: \{ start: it\.id \}/);
  });

  it("the feed card shares its own state, and the Shot card stops behind the peek", () => {
    const card = code("apps/mobile/src/feed/FeedCard.tsx");
    expect(card).toMatch(/hype=\{hype\.state\}\s+onHype=\{hype\.toggle\}/);
    const shot = code("apps/mobile/src/feed/ShotFeedCard.tsx");
    expect(shot).toMatch(/const active = inView && !peek;/);
    expect(shot).toMatch(/<PeekFor target=\{peek\} hype=\{hype\}/);
  });

  it("does nothing until it knows what you have done", () => {
    expect(code("apps/mobile/src/feed/PeekFor.tsx")).toMatch(/if \(!read \|\| !me \|\| busy\.has\(what\)\) return;/);
  });

  it("the root layout does not pull the client in through it", () => {
    for (const f of ["PeekHost.tsx", "peek.ts"]) {
      expect(readFileSync(`apps/mobile/src/feed/${f}`, "utf8")).not.toMatch(/^import .*(supabase"|PeekFor|PostPeek)/m);
    }
  });
});
