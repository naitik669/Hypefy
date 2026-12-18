import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  BLURB,
  EMPTY,
  addHyper,
  loadHypers,
  loadSuggestions,
  removeHyper,
  unlisted,
  type HypePerson,
  type HypersDb,
} from "../apps/mobile/src/profile/hypers";

/** The phone's Hype buddies (18 Dec 2026), the web's /hypers. */

const prof = (id: string) => ({ id, display_name: id.toUpperCase(), username: id, avatar_hue: 10, avatar_url: null });

function fake(opts: {
  data?: Record<string, unknown[]>;
  errors?: string[];
  writeError?: boolean;
}) {
  const log: string[] = [];
  const db: HypersDb = {
    from(table) {
      const steps: string[] = [table];
      let key = table;
      const chain = {
        select(c: string) {
          steps.push(`select ${c}`);
          return chain;
        },
        eq(c: string, v: unknown) {
          steps.push(`eq ${c} ${v}`);
          if (table === "follows") key = `follows:${c}`;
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
        insert(row: Record<string, unknown>) {
          log.push(`insert ${table} ${JSON.stringify(row)}`);
          return Promise.resolve({ error: opts.writeError ? { message: "x" } : null });
        },
        delete() {
          steps.push("delete");
          return chain;
        },
        then(res: (v: { data: unknown; error: unknown }) => unknown, rej?: (e: unknown) => unknown) {
          log.push(steps.join(" | "));
          const bad = (opts.errors ?? []).includes(key) || (steps.includes("delete") && opts.writeError);
          return Promise.resolve({ data: bad ? null : (opts.data?.[key] ?? []), error: bad ? { message: "x" } : null }).then(
            res,
            rej,
          );
        },
      };
      return chain as never;
    },
  };
  return { db, log };
}

const maya: HypePerson = { id: "maya", name: "Maya", username: "maya", hue: 1, avatarUrl: null };

describe("your list", () => {
  it("reads close_friends for you, newest first, 500, the web's join", async () => {
    const { db, log } = fake({ data: { close_friends: [{ profile: prof("a") }, { profile: [prof("b")] }, { profile: null }] } });
    expect((await loadHypers(db, "me")).map((p) => p.id)).toEqual(["a", "b"]);
    expect(log).toEqual([
      "close_friends | select created_at, profile:profiles!close_friends_friend_id_fkey(id, display_name, username, avatar_hue, avatar_url) | eq user_id me | order created_at false | limit 500",
    ]);
  });

  it("a refused read throws rather than drawing an empty list", async () => {
    await expect(loadHypers(fake({ errors: ["close_friends"] }).db, "me")).rejects.toThrow();
  });
});

describe("suggestions", () => {
  it("who you follow then who follows you, each person once", async () => {
    const { db, log } = fake({
      data: {
        "follows:follower_id": [{ profiles: prof("a") }, { profiles: prof("b") }],
        "follows:following_id": [{ profiles: prof("b") }, { profiles: prof("c") }],
      },
    });
    expect((await loadSuggestions(db, "me")).map((p) => p.id)).toEqual(["a", "b", "c"]);
    expect(log).toEqual([
      "follows | select profiles:profiles!follows_following_id_fkey(id, display_name, username, avatar_hue, avatar_url) | eq follower_id me | limit 300",
      "follows | select profiles:profiles!follows_follower_id_fkey(id, display_name, username, avatar_hue, avatar_url) | eq following_id me | limit 300",
    ]);
  });

  it("a refused side suggests fewer, not nothing", async () => {
    const { db } = fake({
      errors: ["follows:follower_id"],
      data: { "follows:following_id": [{ profiles: prof("c") }] },
    });
    expect((await loadSuggestions(db, "me")).map((p) => p.id)).toEqual(["c"]);
  });

  it("people already in the list are not suggested", () => {
    const a = { ...maya, id: "a" };
    const b = { ...maya, id: "b" };
    expect(unlisted([a, b], [b]).map((p) => p.id)).toEqual(["a"]);
  });
});

describe("adding and removing", () => {
  it("insert and delete scoped to you and that person", async () => {
    const { db, log } = fake({});
    expect(await addHyper(db, "me", maya)).toBeNull();
    expect(await removeHyper(db, "me", maya)).toBeNull();
    expect(log).toEqual([
      'insert close_friends {"user_id":"me","friend_id":"maya"}',
      "close_friends | delete | eq user_id me | eq friend_id maya",
    ]);
  });

  it("refusals are the web's words", async () => {
    const { db } = fake({ writeError: true });
    expect(await addHyper(db, "me", maya)).toBe("Couldn't add to your hypers.");
    expect(await removeHyper(db, "me", maya)).toBe("Couldn't remove from your hypers.");
  });

  it("the words are the web's", () => {
    const web = readFileSync("src/components/profile/CircleList.tsx", "utf8");
    expect(web).toContain(`blurb: "${BLURB}"`);
    expect(web).toContain(`title="${EMPTY.title}"`);
  });
});

describe("the screen", () => {
  const src = readFileSync("apps/mobile/app/hypers.tsx", "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

  it("removing offers Undo, which adds them back", () => {
    const rm = src.slice(src.indexOf("const remove = async"), src.indexOf("if (state.kind !== \"ready\")"));
    expect(rm).toMatch(/if \(problem\) \{[\s\S]*?return;/);
    expect(rm).toMatch(/setUndo\(person\)/);
    expect(rm.indexOf("if (problem)")).toBeLessThan(rm.indexOf("setUndo(person)"));
    const strip = src.slice(src.indexOf("{undo ? ("));
    expect(strip).toMatch(/void add\(person\)/);
  });
});
