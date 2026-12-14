import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { loadShotViewer, noteShotShare, setShotSaved, shotLink } from "../apps/mobile/src/shots/viewer";

/*
 * DEFECT (14 Dec 2026): the phone drew every Shot as un-hyped. Both the
 * Shots tab and the Home feed's Shot card started useHype at
 * `{ hyped: false }`, so a Shot you had hyped showed an empty star, and a
 * tap — toggle_hype is a toggle — took your hype AWAY while the screen
 * said it was adding one. Live had 104 Shot hypes at the time.
 *
 * The web reads the viewer's own state per Shot (ReelsFeed's load():
 * hypes, saved_shots, isRehyped). The phone now reads it for the whole
 * reel in three queries.
 */

type Answer = { data: unknown; error: { message: string } | null };

function fake(answers: Record<string, Answer>) {
  const asked: string[] = [];
  const client = {
    from(table: string) {
      const parts = [table];
      const b: Record<string, unknown> = {};
      for (const op of ["select", "eq", "in", "delete"]) {
        b[op] = (...a: unknown[]) => {
          parts.push(`${op}(${JSON.stringify(a)})`);
          return b;
        };
      }
      b.insert = (row: unknown) => {
        parts.push(`insert(${JSON.stringify(row)})`);
        return b;
      };
      b.then = (res: (a: Answer) => unknown) => {
        asked.push(parts.join("."));
        return Promise.resolve(res(answers[table] ?? { data: [], error: null }));
      };
      return b;
    },
  };
  return { asked, client };
}

const code = (p: string) =>
  readFileSync(p, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "");

describe("loadShotViewer", () => {
  it("reads your hypes on Shots only, your saves and your rehypes, for these ids", async () => {
    const f = fake({
      hypes: { data: [{ target_id: "s1" }], error: null },
      saved_shots: { data: [{ shot_id: "s2" }], error: null },
      shot_reposts: { data: [{ shot_id: "s3" }], error: null },
    });
    const v = await loadShotViewer(f.client as never, "u1", ["s1", "s2", "s3"]);
    expect([...v.hyped]).toEqual(["s1"]);
    expect([...v.saved]).toEqual(["s2"]);
    expect([...v.rehyped]).toEqual(["s3"]);
    expect(f.asked).toContain(
      `hypes.select(["target_id"]).eq(["user_id","u1"]).eq(["target_type","shot"]).in(["target_id",["s1","s2","s3"]])`,
    );
    expect(f.asked).toContain(`saved_shots.select(["shot_id"]).eq(["user_id","u1"]).in(["shot_id",["s1","s2","s3"]])`);
    expect(f.asked).toContain(`shot_reposts.select(["shot_id"]).eq(["user_id","u1"]).in(["shot_id",["s1","s2","s3"]])`);
  });

  it("asks nothing for no Shots", async () => {
    const f = fake({});
    const v = await loadShotViewer(f.client as never, "u1", []);
    expect(v.hyped.size + v.saved.size + v.rehyped.size).toBe(0);
    expect(f.asked).toEqual([]);
  });

  it("a refused hypes read fails the load: empty stars would make a tap un-hype", async () => {
    const f = fake({ hypes: { data: null, error: { message: "denied" } } });
    await expect(loadShotViewer(f.client as never, "u1", ["s1"])).rejects.toThrow(/hypes: denied/);
  });

  it("a refused saves or rehypes read leaves those unlit rather than failing the reel", async () => {
    const f = fake({
      hypes: { data: [{ target_id: "s1" }], error: null },
      saved_shots: { data: null, error: { message: "denied" } },
      shot_reposts: { data: null, error: { message: "denied" } },
    });
    const v = await loadShotViewer(f.client as never, "u1", ["s1"]);
    expect([...v.hyped]).toEqual(["s1"]);
    expect(v.saved.size + v.rehyped.size).toBe(0);
  });
});

describe("setShotSaved — the web's persistSave", () => {
  it("saves as a saved_shots row and unsaves by deleting yours", async () => {
    const f = fake({});
    expect(await setShotSaved(f.client as never, "u1", "s1", true)).toBe(true);
    expect(await setShotSaved(f.client as never, "u1", "s1", false)).toBe(true);
    expect(f.asked).toEqual([
      `saved_shots.insert({"user_id":"u1","shot_id":"s1"})`,
      `saved_shots.delete([]).eq(["user_id","u1"]).eq(["shot_id","s1"])`,
    ]);
  });

  it("already saved is a save that worked; any other refusal is not", async () => {
    const dup = fake({ saved_shots: { data: null, error: { message: "duplicate key value" } } });
    expect(await setShotSaved(dup.client as never, "u1", "s1", true)).toBe(true);
    // "Already there" is only good news for a save, never for an unsave.
    expect(await setShotSaved(dup.client as never, "u1", "s1", false)).toBe(false);
    const no = fake({ saved_shots: { data: null, error: { message: "denied" } } });
    expect(await setShotSaved(no.client as never, "u1", "s1", true)).toBe(false);
    expect(await setShotSaved(no.client as never, "u1", "s1", false)).toBe(false);
  });

  it("the web writes the same table and columns", () => {
    const web = readFileSync("src/components/shots/ReelsFeed.tsx", "utf8");
    expect(web).toContain(`.insert({ user_id: currentUserId, shot_id: reel.id })`);
  });
});

describe("sharing a Shot", () => {
  it("sends the web's /shots/<id> link", () => {
    expect(shotLink("s1")).toBe("https://app.hypefy.chat/shots/s1");
    expect(readFileSync("src/components/feed/ShareSheet.tsx", "utf8")).toContain("targetType === \"shot\" ? `/shots/${postId}`");
  });

  it("records a native share of a Shot, and a failed record is not a failed share", async () => {
    const calls: unknown[] = [];
    await noteShotShare({ rpc: (fn, args) => (calls.push([fn, args]), Promise.resolve({ error: null })) }, "s1");
    expect(calls).toEqual([["record_share", { p_target_type: "shot", p_target_id: "s1", p_destination: "native" }]]);
    await expect(noteShotShare({ rpc: () => Promise.reject(new Error("down")) }, "s1")).resolves.toBeUndefined();
  });
});

describe("the cards start from what you have done", () => {
  for (const file of ["apps/mobile/app/(tabs)/shots.tsx", "apps/mobile/src/feed/ShotFeedCard.tsx"]) {
    it(`${file} never starts a Shot un-hyped regardless`, () => {
      const src = code(file);
      expect(src).not.toMatch(/hyped:\s*false/);
      expect(src).toMatch(/useHype\([^)]*\{\s*hyped(:|,)/);
    });
  }

  it("the Shots tab and Home read the viewer state for the Shots they show", () => {
    expect(code("apps/mobile/app/(tabs)/shots.tsx")).toMatch(/loadShotViewer\(\s*supabase as never,\s*data\.user\.id,/);
    expect(code("apps/mobile/app/(tabs)/home.tsx")).toMatch(/loadShotViewer\(\s*supabase as never,\s*data\.user\.id,\s*shots\.map/);
  });
});
