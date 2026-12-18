import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  EMPTY,
  TABS,
  UNDO,
  clearWatched,
  commentDestination,
  deleteComment,
  destinationOf,
  undoItem,
  type ActivityDb,
} from "../apps/mobile/src/profile/activity";
import type { ActivityItem } from "@hypefy/core/your-activity";

/** The phone's Your interactions (18 Dec 2026), the web's /activity. */

function fake(opts: { rpcError?: boolean; rows?: unknown; writeError?: boolean; forgot?: unknown } = {}) {
  const log: string[] = [];
  const db: ActivityDb = {
    from(table) {
      const steps: string[] = [table];
      const chain = {
        update(row: Record<string, unknown>) {
          steps.push(`update ${Object.keys(row).join(",")}`);
          return chain;
        },
        eq(c: string, v: unknown) {
          steps.push(`eq ${c} ${v}`);
          return chain;
        },
        select(c: string) {
          steps.push(`select ${c}`);
          return chain;
        },
        delete() {
          steps.push("delete");
          return chain;
        },
        then(res: (v: { data: unknown; error: unknown }) => unknown, rej?: (e: unknown) => unknown) {
          log.push(steps.join(" | "));
          return Promise.resolve({
            data: opts.writeError ? null : (opts.rows ?? []),
            error: opts.writeError ? { message: "x" } : null,
          }).then(res, rej);
        },
      };
      return chain as never;
    },
    rpc: async (fn, args) => {
      log.push(`rpc ${fn} ${JSON.stringify(args ?? {})}`);
      return { data: opts.forgot ?? null, error: opts.rpcError ? { message: "x" } : null };
    },
  };
  return { db, log };
}

const item: ActivityItem = { kind: "shot", id: "s1", caption: null, thumb: null, media_url: null, at: "" } as ActivityItem;

describe("undoing a tile, per tab", () => {
  it("hypes: toggle_hype on that target", async () => {
    const f = fake();
    expect(await undoItem(f.db, "me", "hypes", item)).toBe(true);
    expect(f.log).toEqual(['rpc toggle_hype {"p_target_type":"shot","p_target_id":"s1"}']);
  });

  it("watched: forget_one_view for that one", async () => {
    const f = fake();
    expect(await undoItem(f.db, "me", "watched", item)).toBe(true);
    expect(f.log).toEqual(['rpc forget_one_view {"p_kind":"shot","p_id":"s1"}']);
  });

  it("rehypes: your own shot_reposts row is deleted", async () => {
    const f = fake();
    expect(await undoItem(f.db, "me", "rehypes", item)).toBe(true);
    expect(f.log).toEqual(["shot_reposts | delete | eq user_id me | eq shot_id s1"]);
  });

  it("a refusal is false on every tab", async () => {
    expect(await undoItem(fake({ rpcError: true }).db, "me", "hypes", item)).toBe(false);
    expect(await undoItem(fake({ rpcError: true }).db, "me", "watched", item)).toBe(false);
    expect(await undoItem(fake({ writeError: true }).db, "me", "rehypes", item)).toBe(false);
  });
});

describe("deleting a comment", () => {
  it("soft-deletes by id and only counts it when the row came back", async () => {
    const f = fake({ rows: [{ id: "c1" }] });
    expect(await deleteComment(f.db, "c1")).toBe(true);
    expect(f.log).toEqual(["comments | update deleted_at | eq id c1 | select id"]);
    expect(await deleteComment(fake({ rows: [] }).db, "c1")).toBe(false);
    expect(await deleteComment(fake({ writeError: true }).db, "c1")).toBe(false);
  });
});

describe("clearing the watch history", () => {
  it("forget_views all, and says whether there was anything", async () => {
    const f = fake({ forgot: 4 });
    expect(await clearWatched(f.db)).toEqual({ ok: true, notice: "Watch history cleared" });
    expect(f.log).toEqual(['rpc forget_views {"p_kind":"all"}']);
    expect(await clearWatched(fake({ forgot: 0 }).db)).toEqual({ ok: true, notice: "Nothing to clear" });
    expect(await clearWatched(fake({ rpcError: true }).db)).toEqual({
      ok: false,
      notice: "Couldn't clear your history. Try again.",
    });
  });
});

describe("where things open on the phone", () => {
  it("posts open the post page, Shots open the Shots tab at that Shot", () => {
    expect(destinationOf("post", "p1")).toEqual({ pathname: "/post/[id]", params: { id: "p1" } });
    expect(destinationOf("shot", "s1")).toEqual({ pathname: "/shots", params: { start: "s1" } });
  });

  it("a comment's web href maps across; anything else opens nothing", () => {
    expect(commentDestination("/p/p1")).toEqual({ pathname: "/post/[id]", params: { id: "p1" } });
    expect(commentDestination("/shots/s1")).toEqual({ pathname: "/shots", params: { start: "s1" } });
    expect(commentDestination("/u/maya")).toBeNull();
    expect(commentDestination("https://evil.example/p/x")).toBeNull();
  });
});

describe("the web's words and tabs", () => {
  const web = readFileSync("src/components/profile/ActivityScreen.tsx", "utf8");
  it("tabs in the web's order, and every empty and undo line verbatim", () => {
    const order = [...web.matchAll(/\{ id: "(\w+)", label: "(\w+)"/g)].map((m) => `${m[1]}:${m[2]}`);
    expect(TABS.map((t) => `${t.id}:${t.label}`)).toEqual(order);
    for (const [, e] of Object.entries(EMPTY)) {
      expect(web).toContain(`title: "${e.title}", text: "${e.text}"`);
    }
    for (const [k, v] of Object.entries(UNDO)) expect(web).toContain(`${k}: "${v}"`);
  });

  it("the screen confirms before clearing, and drops a tile only after success", () => {
    const src = readFileSync("apps/mobile/app/activity.tsx", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(src).toMatch(/onPress=\{askClear\}/);
    expect(src.match(/clearWatched\(/g)).toHaveLength(1);
    const ask = src.slice(src.indexOf("const askClear"), src.indexOf("const items ="));
    expect(ask).toMatch(/Alert\.alert\(/);
    expect(ask).toMatch(/clearWatched\(db\)/);
    const und = src.slice(src.indexOf("const undo = async"), src.indexOf("const removeComment"));
    expect(und.indexOf("if (!ok)")).toBeGreaterThan(-1);
    expect(und.indexOf("if (!ok)")).toBeLessThan(und.indexOf("drop(keyOf(item))"));
  });
});
