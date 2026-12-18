import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  creatorModeOn,
  followerFigures,
  gainFoot,
  loadAudience,
  loadContent,
  loadItemDetail,
  loadOverview,
  outsideLine,
  setCreatorMode,
  type CreatorDb,
} from "../apps/mobile/src/creator/load";

/**
 * The phone's Creator tools (18 Dec 2026), the web's /creator. The loader
 * is driven through a recording client; the charts are react-native-svg
 * and are read only for what cannot run here.
 */

type Answers = Record<string, { data: unknown; error: unknown }>;

function fake(answers: Answers = {}, writeError = false) {
  const log: string[] = [];
  const db: CreatorDb = {
    from(table) {
      const steps: string[] = [table];
      const chain = {
        select(c: string) {
          steps.push(`select ${c}`);
          return chain;
        },
        update(row: Record<string, unknown>) {
          steps.push(`update ${JSON.stringify(row)}`);
          return chain;
        },
        eq(c: string, v: unknown) {
          steps.push(`eq ${c} ${v}`);
          return chain;
        },
        order(c: string, o: { ascending: boolean }) {
          steps.push(`order ${c} ${o.ascending}`);
          return chain;
        },
        limit(n: number) {
          steps.push(`limit ${n}`);
          return chain;
        },
        then(res: (v: { data: unknown; error: unknown }) => unknown, rej?: (e: unknown) => unknown) {
          log.push(steps.join(" | "));
          const a = writeError ? { data: null, error: { message: "nope" } } : (answers[table] ?? { data: [], error: null });
          return Promise.resolve(a).then(res, rej);
        },
      };
      return chain as never;
    },
    rpc: async (fn, args) => {
      log.push(args ? `rpc ${fn} ${JSON.stringify(args)}` : `rpc ${fn}`);
      return answers[fn] ?? { data: null, error: null };
    },
  };
  return { db, log };
}

const ok = (data: unknown) => ({ data, error: null });
const bad = { data: null, error: { message: "denied" } };

describe("the switch", () => {
  it("reads creator mode through my_private_profile, never the profiles table", async () => {
    const f = fake({ my_private_profile: ok({ creator_mode: true }) });
    expect(await creatorModeOn(f.db)).toBe(true);
    expect(f.log).toEqual(["rpc my_private_profile"]);
    expect(await creatorModeOn(fake({ my_private_profile: ok({ creator_mode: false }) }).db)).toBe(false);
    // No row at all (a fresh account) is off, not on.
    expect(await creatorModeOn(fake({ my_private_profile: ok(null) }).db)).toBe(false);
  });

  it("a refused read throws rather than showing the intro to someone who has it on", async () => {
    await expect(creatorModeOn(fake({ my_private_profile: bad }).db)).rejects.toThrow();
  });

  it("turning on is the web's update on your own row", async () => {
    const f = fake();
    expect(await setCreatorMode(f.db, "me", true)).toBeNull();
    expect(f.log).toEqual(['profiles | update {"creator_mode":true} | eq id me']);
    expect(await setCreatorMode(fake({}, true).db, "me", true)).toBe("nope");
  });
});

describe("the tabs' reads", () => {
  const days = [
    { day: "2026-12-17", views: 5, followers: 12 },
    { day: "2026-12-16", views: 2, followers: 10 },
  ];

  it("Overview: totals, 30-day visits, the last 30 days oldest first, 50 items", async () => {
    const f = fake({
      creator_totals: ok({ views: 7 }),
      profile_view_stats: ok({ visitors: 3 }),
      creator_daily_stats: ok(days),
      creator_item_stats: ok([{ id: "p1" }]),
    });
    const got = await loadOverview(f.db, "me");
    expect(got.days.map((d) => d.day)).toEqual(["2026-12-16", "2026-12-17"]);
    expect(got.totals).toEqual({ views: 7 });
    expect(got.items).toHaveLength(1);
    expect(f.log).toContain("creator_daily_stats | select day, views, followers | eq user_id me | order day false | limit 30");
    expect(f.log).toContain('rpc profile_view_stats {"p_days":30}');
    expect(f.log).toContain('rpc creator_item_stats {"p_limit":50}');
    expect(f.log).toContain("rpc creator_totals");
  });

  it("Content asks for 100; Audience has no items read", async () => {
    const c = fake({ creator_item_stats: ok([]) });
    await loadContent(c.db);
    expect(c.log).toEqual(['rpc creator_item_stats {"p_limit":100}']);
    const a = fake({ creator_daily_stats: ok(days) });
    await loadAudience(a.db, "me");
    expect(a.log.some((l) => l.includes("creator_item_stats"))).toBe(false);
  });

  it("any refused read fails the tab instead of drawing zeroes", async () => {
    for (const fn of ["creator_totals", "profile_view_stats", "creator_item_stats", "creator_daily_stats"]) {
      await expect(loadOverview(fake({ [fn]: bad }).db, "me"), fn).rejects.toThrow();
    }
    await expect(loadAudience(fake({ creator_totals: bad }).db, "me")).rejects.toThrow();
    await expect(loadContent(fake({ creator_item_stats: bad }).db)).rejects.toThrow();
  });
});

describe("one item's sheet", () => {
  it("a Shot asks where it went and how much was watched; a post only where it went", async () => {
    const s = fake({ share_breakdown: ok({ dm: 2 }), shot_watch_summary: ok({ finished: 4 }) });
    expect(await loadItemDetail(s.db, "shot", "s1")).toEqual({ shares: { dm: 2 }, watch: { finished: 4 } });
    expect(s.log).toEqual([
      'rpc share_breakdown {"p_target_type":"shot","p_target_id":"s1"}',
      'rpc shot_watch_summary {"p_shot_id":"s1"}',
    ]);
    const p = fake({ share_breakdown: ok({}) });
    expect(await loadItemDetail(p.db, "post", "p1")).toEqual({ shares: {}, watch: null });
    expect(p.log).toEqual(['rpc share_breakdown {"p_target_type":"post","p_target_id":"p1"}']);
  });

  it("a refusal fails rather than saying 'Not shared anywhere yet'", async () => {
    await expect(loadItemDetail(fake({ share_breakdown: bad }).db, "post", "p1")).rejects.toThrow();
  });
});

describe("the web's sums and words", () => {
  it("followers now and the 30-day change", () => {
    expect(followerFigures([])).toEqual({ now: 0, gain: 0 });
    expect(followerFigures([{ day: "a", views: 0, followers: 10 }])).toEqual({ now: 10, gain: 0 });
    expect(
      followerFigures([
        { day: "a", views: 0, followers: 10 },
        { day: "b", views: 0, followers: 7 },
      ]),
    ).toEqual({ now: 7, gain: -3 });
    expect(gainFoot(3)).toBe("+3 in 30 days");
    expect(gainFoot(-2)).toBe("-2 in 30 days");
    expect(gainFoot(0)).toBeUndefined();
  });

  it("the outside-your-followers line", () => {
    expect(outsideLine({ reach: 0 })).toBeNull();
    expect(outsideLine({ reach: 10, reach_new: 0 })).toBe("Everybody who saw your work already follows you.");
    expect(outsideLine({ reach: 8, reach_new: 3 })).toBe("38% of the people who saw your work don't follow you yet.");
  });

  it("the intro is the web's words", () => {
    const web = readFileSync("src/components/creator/CreatorModeIntro.tsx", "utf8").replace(/\s+/g, " ");
    const ours = readFileSync("apps/mobile/app/creator.tsx", "utf8").replace(/\s+/g, " ");
    for (const line of [
      "See how far your posts travel, who they reach, and how much of your Shots people actually watch.",
      "Nothing changes on your profile and nobody is told. You see counts only — never who looked.",
      "Turn on creator tools",
    ]) {
      expect(web).toContain(line);
      expect(ours).toContain(line);
    }
  });
});
