import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { openShowReel } from "../packages/core/src/show-open";
import { loadReel } from "../apps/mobile/src/shows/reel";

/*
 * 24 Dec 2026, defect on both clients: a Show's page reads only LIVE Shows
 * from the reel it belongs to. An archived Show (Your Shows → Archive)
 * opened on whichever live Show of yours came first, because findIndex
 * missed and the start fell back to 0; with nothing live it said the Show
 * was off air, so the archive could not be watched at all.
 */
describe("opening a Show", () => {
  const live = [{ id: "a" }, { id: "b" }];

  it("a live Show opens its reel at itself", async () => {
    expect(await openShowReel(live, "b", async () => null)).toEqual({ shows: live, start: 1 });
  });

  it("an expired Show you can still read plays alone, not someone else's first", async () => {
    let asked = 0;
    const out = await openShowReel(live, "old", async () => {
      asked++;
      return { id: "old" };
    });
    expect(out).toEqual({ shows: [{ id: "old" }], start: 0 });
    expect(asked).toBe(1);
  });

  it("a live Show never asks for itself again", async () => {
    let asked = 0;
    await openShowReel(live, "a", async () => {
      asked++;
      return null;
    });
    expect(asked).toBe(0);
  });

  it("gone is null", async () => {
    expect(await openShowReel([], "x", async () => null)).toBeNull();
  });
});

type Call = { table: string; ops: [string, unknown[]][] };
function fake(target: Record<string, unknown> | null, liveRows: Record<string, unknown>[]) {
  const calls: Call[] = [];
  return {
    calls,
    client: {
      from(table: string) {
        const call: Call = { table, ops: [] };
        calls.push(call);
        const b: Record<string, unknown> = {};
        for (const op of ["select", "eq", "gt", "order", "is"]) {
          b[op] = (...a: unknown[]) => {
            call.ops.push([op, a]);
            return b;
          };
        }
        b.maybeSingle = async () => ({ data: target, error: null });
        b.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: liveRows, error: null }).then(ok);
        return b;
      },
    },
  };
}

describe("the phone's Show viewer", () => {
  const archived = { id: "old", user_id: "me", collab_id: null, media_url: "u0", layers: [] };
  const other = { id: "new", user_id: "me", collab_id: null, media_url: "u1", layers: [] };

  it("an archived Show with a live one beside it plays the archived one", async () => {
    const f = fake(archived, [other]);
    const out = await loadReel(f.client as never, "old");
    expect(out!.shows.map((s) => s.id)).toEqual(["old"]);
    expect(out!.start).toBe(0);
  });

  it("an archived Show with nothing live still plays", async () => {
    const f = fake(archived, []);
    const out = await loadReel(f.client as never, "old");
    expect(out!.shows.map((s) => s.id)).toEqual(["old"]);
  });
});

describe("the web's Show page", () => {
  it("opens through openShowReel, fetching the Show alone with the reel's columns", () => {
    const src = readFileSync("src/app/(app)/shows/[showId]/page.tsx", "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|[^:])\/\/.*$/gm, "$1");
    expect(src).toMatch(/await openShowReel\(\s*shows,\s*showId,/);
    expect(src).toMatch(/\.from\("shows"\)\s*\.select\(selectStr\)\s*\.eq\("id", showId\)\s*\.maybeSingle\(\)/);
    // Not a silent null when the read is refused: it is logged (tolerate).
    expect(src).toMatch(/const one = tolerate\(/);
  });
});
