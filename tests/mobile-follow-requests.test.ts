import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import {
  REQUEST_LIMIT,
  answerRequest,
  cancelRequest,
  emptyFor,
  firstTab,
  loadRequests,
  type RequestsDb,
} from "../apps/mobile/src/profile/requests";
import { LIST_ROWS, LISTS_NOT_YET } from "../apps/mobile/src/settings/rows";
import type { RequestRow } from "@hypefy/core/follow-requests";

/**
 * The phone's Follow requests (18 Dec 2026), the web's /requests. Driven
 * through a recording client; only the screen's wiring is read.
 */

const person = (id: string, username = "maya"): Record<string, unknown> => ({
  id,
  display_name: "Maya",
  username,
  avatar_hue: 40,
  avatar_url: null,
});

function fake(opts: {
  incoming?: unknown[];
  sent?: unknown[];
  readError?: "incoming" | "sent";
  rpcError?: boolean;
}) {
  const log: string[] = [];
  const db: RequestsDb = {
    from(table) {
      const steps: string[] = [table];
      let side: "incoming" | "sent" = "incoming";
      const chain = {
        select(cols: string) {
          steps.push(`select ${cols}`);
          return chain;
        },
        eq(col: string, v: unknown) {
          steps.push(`eq ${col} ${v}`);
          side = col === "target_id" ? "incoming" : "sent";
          return chain;
        },
        order(col: string, o: { ascending: boolean }) {
          steps.push(`order ${col} ${o.ascending}`);
          return chain;
        },
        limit(n: number) {
          steps.push(`limit ${n}`);
          return chain;
        },
        then(res: (v: { data: unknown; error: unknown }) => unknown, rej?: (e: unknown) => unknown) {
          log.push(steps.join(" | "));
          const error = opts.readError === side ? { message: "denied" } : null;
          return Promise.resolve({ data: error ? null : (opts[side] ?? []), error }).then(res, rej);
        },
      };
      return chain as never;
    },
    rpc: async (fn, args) => {
      log.push(`rpc ${fn} ${JSON.stringify(args)}`);
      return { error: opts.rpcError ? { message: "x" } : null };
    },
  };
  return { db, log };
}

const row: RequestRow = { id: "u1", name: "Maya", username: "maya", hue: 40, avatarUrl: null, at: "2026-12-01" };

describe("reading both lists", () => {
  it("received are requests TO me, sent are FROM me, newest first, 200 each, the web's columns", async () => {
    const { db, log } = fake({
      incoming: [{ created_at: "2026-12-10", requester: person("a") }],
      sent: [{ created_at: "2026-12-09", target: [person("b", "zed")] }, { created_at: "x", target: null }],
    });
    const got = await loadRequests(db, "me");
    expect(got.incoming.map((r) => r.id)).toEqual(["a"]);
    expect(got.sent.map((r) => [r.id, r.username])).toEqual([["b", "zed"]]);
    expect(log).toEqual([
      "follow_requests | select created_at, requester:profiles!follow_requests_requester_id_fkey(id, display_name, username, avatar_hue, avatar_url) | eq target_id me | order created_at false | limit 200",
      "follow_requests | select created_at, target:profiles!follow_requests_target_id_fkey(id, display_name, username, avatar_hue, avatar_url) | eq requester_id me | order created_at false | limit 200",
    ]);
    expect(REQUEST_LIMIT).toBe(200);
  });

  it("a refused read on either side fails loudly, never 'No requests waiting'", async () => {
    await expect(loadRequests(fake({ readError: "incoming" }).db, "me")).rejects.toThrow();
    await expect(loadRequests(fake({ readError: "sent" }).db, "me")).rejects.toThrow();
  });

  it("opens on Received when something waits, else Sent", () => {
    expect(firstTab({ incoming: [row], sent: [] })).toBe("incoming");
    expect(firstTab({ incoming: [], sent: [row] })).toBe("sent");
  });
});

describe("answering", () => {
  it("approve and decline call the web's RPCs with the requester", async () => {
    const f = fake({});
    expect(await answerRequest(f.db, row, true)).toEqual({ ok: true, notice: "Maya can see your posts now" });
    expect(await answerRequest(f.db, row, false)).toEqual({ ok: true, notice: "Request declined" });
    expect(f.log).toEqual([
      'rpc approve_follow_request {"p_requester":"u1"}',
      'rpc deny_follow_request {"p_requester":"u1"}',
    ]);
  });

  it("a refusal keeps the row and says which", async () => {
    const f = fake({ rpcError: true });
    expect(await answerRequest(f.db, row, true)).toEqual({ ok: false, notice: "Couldn't approve that." });
    expect(await answerRequest(f.db, row, false)).toEqual({ ok: false, notice: "Couldn't decline that." });
  });

  it("cancelling a sent one is unfollow_user, which removes the pending request", async () => {
    const f = fake({});
    expect(await cancelRequest(f.db, row)).toEqual({ ok: true, notice: "Request cancelled" });
    expect(f.log).toEqual(['rpc unfollow_user {"p_target":"u1"}']);
    expect(await cancelRequest(fake({ rpcError: true }).db, row)).toEqual({
      ok: false,
      notice: "Couldn't cancel that request.",
    });
  });

  it("the web's empty words", () => {
    expect(emptyFor("incoming").title).toBe("No requests waiting");
    expect(emptyFor("sent").title).toBe("No requests out");
  });
});

function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

describe("the screen", () => {
  it("Decline asks first; Approve does not", () => {
    const src = code("apps/mobile/app/requests.tsx");
    expect(src).toMatch(/onPress=\{\(\) => askDecline\(r\)\}/);
    expect(src).toMatch(/onPress=\{\(\) => void resolve\(r, true\)\}/);
    const ask = src.slice(src.indexOf("const askDecline"), src.indexOf("const cancel ="));
    expect(ask).toMatch(/Alert\.alert\(/);
    expect(ask).toMatch(/resolve\(person, false\)/);
    // Only the dialog declines.
    expect(src.match(/resolve\([a-z]+, false\)/g)).toHaveLength(1);
  });
});

describe("the Your lists card", () => {
  const web = readFileSync("src/app/(app)/settings/page.tsx", "utf8");
  const lists = web.slice(web.indexOf("const LISTS"));
  const webOrder = [...lists.matchAll(/href: "([^"]+)",\s*label: "([^"]+)"/g)].map((m) => m[2]);

  it("every row is a web list row, in the web's order, with a screen", () => {
    const ours = LIST_ROWS.map((r) => r.label);
    const at = ours.map((l) => webOrder.indexOf(l));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    for (const r of LIST_ROWS) expect(existsSync(`apps/mobile/app${r.path}.tsx`), r.path).toBe(true);
  });

  it("every web list row is here or written down as not yet", () => {
    const labels = [...lists.slice(0, lists.indexOf("];")).matchAll(/label: "([^"]+)"/g)].map((m) => m[1]);
    expect(labels.length).toBeGreaterThan(4);
    for (const l of labels) {
      const here = LIST_ROWS.some((r) => r.label === l) || (LISTS_NOT_YET as readonly string[]).includes(l);
      expect(here, l).toBe(true);
    }
  });

  it("the hub draws the card from LIST_ROWS", () => {
    expect(code("apps/mobile/app/settings/index.tsx")).toMatch(/LIST_ROWS\.map\(/);
  });
});
