import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  CANCELLED,
  EMPTY,
  cancelScheduled,
  loadScheduled,
  relative,
  titleOf,
  type Scheduled,
  type ScheduledDb,
} from "../apps/mobile/src/create/scheduled";

/**
 * The phone's Scheduled list (18 Dec 2026), the web's /create/scheduled.
 * The loader and cancel are driven through a recording client.
 */

type Answer = { data: unknown; error: unknown };

function fake(answers: Record<string, Answer> = {}) {
  const log: string[] = [];
  const db: ScheduledDb = {
    from(table) {
      const steps: string[] = [table];
      const chain = {
        select(c: string) {
          steps.push(`select ${c}`);
          return chain;
        },
        delete() {
          steps.push("delete");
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
        then(res: (v: Answer) => unknown, rej?: (e: unknown) => unknown) {
          log.push(steps.join(" | "));
          return Promise.resolve(answers[table] ?? { data: [], error: null }).then(res, rej);
        },
      };
      return chain as never;
    },
  };
  return { db, log };
}

const ok = (data: unknown) => ({ data, error: null });
const bad = { data: null, error: { message: "denied" } };

describe("loading what is scheduled", () => {
  it("reads both tables, the viewer's rows only, with the web's columns", async () => {
    const f = fake();
    expect(await loadScheduled(f.db, "me")).toEqual([]);
    expect(f.log).toEqual([
      "scheduled_posts | select id, caption, body, image_urls, scheduled_at | eq user_id me | order scheduled_at true",
      "scheduled_shots | select id, caption, poster_url, scheduled_at | eq user_id me | order scheduled_at true",
    ]);
  });

  it("merges both kinds by when they go up, not grouped by kind", async () => {
    const f = fake({
      scheduled_posts: ok([
        { id: "p1", caption: null, body: "hello", image_urls: ["a.jpg", "b.jpg"], scheduled_at: "2026-12-18T10:00:00Z" },
        { id: "p2", caption: "late", body: null, image_urls: null, scheduled_at: "2026-12-20T10:00:00Z" },
      ]),
      scheduled_shots: ok([{ id: "s1", caption: "clip", poster_url: "poster.jpg", scheduled_at: "2026-12-19T10:00:00Z" }]),
    });
    const got = await loadScheduled(f.db, "me");
    expect(got.map((g) => `${g.kind}:${g.id}`)).toEqual(["post:p1", "shot:s1", "post:p2"]);
    expect(got[0]).toEqual({ id: "p1", caption: null, body: "hello", image: "a.jpg", scheduledAt: "2026-12-18T10:00:00Z", kind: "post" });
    expect(got[1]).toEqual({ id: "s1", caption: "clip", body: null, image: "poster.jpg", scheduledAt: "2026-12-19T10:00:00Z", kind: "shot" });
    expect(got[2].image).toBeNull();
  });

  it("a refused read of either table throws rather than saying nothing is scheduled", async () => {
    await expect(loadScheduled(fake({ scheduled_posts: bad }).db, "me")).rejects.toThrow();
    await expect(loadScheduled(fake({ scheduled_shots: bad }).db, "me")).rejects.toThrow();
  });
});

describe("cancelling", () => {
  const item = (kind: "post" | "shot"): Scheduled => ({ id: "x1", caption: null, body: null, image: null, scheduledAt: "", kind });

  it("deletes from the table the row is in", async () => {
    const p = fake();
    expect(await cancelScheduled(p.db, item("post"))).toBeNull();
    expect(p.log).toEqual(["scheduled_posts | delete | eq id x1"]);
    const s = fake();
    await cancelScheduled(s.db, item("shot"));
    expect(s.log).toEqual(["scheduled_shots | delete | eq id x1"]);
  });

  it("a refused delete answers with the web's words", async () => {
    expect(await cancelScheduled(fake({ scheduled_posts: bad }).db, item("post"))).toBe("Couldn't cancel");
  });
});

describe("the web's words", () => {
  const now = Date.parse("2026-12-18T10:00:00Z");
  const at = (mins: number) => new Date(now + mins * 60000).toISOString();

  it("the relative half of the when line", () => {
    expect(relative(at(0), now)).toBe("publishing now");
    expect(relative(at(-5), now)).toBe("publishing now");
    expect(relative(at(1), now)).toBe("in 1m");
    expect(relative(at(59), now)).toBe("in 59m");
    expect(relative(at(60), now)).toBe("in 1h");
    expect(relative(at(1439), now)).toBe("in 24h");
    expect(relative(at(1440), now)).toBe("in 1d");
  });

  it("a row's title is caption, then body, then Post", () => {
    const base: Scheduled = { id: "", caption: null, body: null, image: null, scheduledAt: "", kind: "post" };
    expect(titleOf({ ...base, caption: "c", body: "b" })).toBe("c");
    expect(titleOf({ ...base, body: "b" })).toBe("b");
    expect(titleOf(base)).toBe("Post");
  });

  it("the empty state and the Undo toast match the web's", () => {
    const web = readFileSync("src/components/post/ScheduledList.tsx", "utf8");
    expect(web).toContain(`title="${EMPTY.title}"`);
    expect(web).toContain(`text="${EMPTY.text}"`);
    expect(web).toContain(`toast("${CANCELLED}", "plain"`);
  });
});
