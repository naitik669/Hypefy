// @vitest-environment node
import { describe, it, expect } from "vitest";
import { EXPORT_PAGE, exportFileName, gatherExport, type ExportDb } from "@hypefy/core/account-export";

/**
 * "Download your data", driven against a stand-in database.
 *
 * The file is presented as the person's data, so the thing worth guarding is
 * that it is never quietly short: not at PostgREST's thousand-row cap, and
 * not because one of its reads failed.
 */

type Table = Record<string, unknown>[];

function fakeDb(tables: Record<string, Table>, fail: { table?: string; fromRow?: number; rpc?: string } = {}) {
  const asked: string[] = [];
  const db = {
    from(table: string) {
      return {
        select(columns: string) {
          const where: [string, string][] = [];
          const rows = () => (tables[table] ?? []).filter((r) => where.every(([c, v]) => r[c] === v));
          const q = {
            eq(c: string, v: string) {
              where.push([c, v]);
              return q;
            },
            order(c: string) {
              asked.push(`${table} by ${c}`);
              return q;
            },
            async range(from: number, to: number) {
              if (fail.table === table && from >= (fail.fromRow ?? 0)) return { data: null, error: { message: "timeout" } };
              asked.push(`${table} ${columns}`);
              // The server's own cap, whatever was asked for.
              return { data: rows().slice(from, Math.min(to + 1, from + 1000)), error: null };
            },
            async maybeSingle() {
              if (fail.table === table) return { data: null, error: { message: "timeout" } };
              return { data: rows()[0] ?? null, error: null };
            },
          };
          return q;
        },
      };
    },
    async rpc(fn: string) {
      if (fail.rpc === fn) return { data: null, error: { message: "timeout" } };
      return { data: fn === "my_private_profile" ? { date_of_birth: "2004-02-01" } : fn === "my_phone" ? "+919876543210" : null, error: null };
    },
  };
  return { db: db as unknown as ExportDb, asked };
}

const me = { id: "me", email: "me@example.com" };
const now = new Date("2026-12-23T12:00:00Z");
const TABLES = {
  profiles: [{ id: "me", username: "maya" }, { id: "other", username: "sam" }],
  posts: [{ user_id: "me", n: 1 }, { user_id: "other", n: 2 }],
  follows: [{ follower_id: "me", following_id: "a" }, { follower_id: "b", following_id: "me" }],
  notes: [{ user_id: "me", body: "hi" }],
};

describe("what the download holds", () => {
  it("the person's own rows, and nobody else's", async () => {
    const out = await gatherExport(fakeDb(TABLES).db, me, now);
    expect(out.profile).toEqual({ id: "me", username: "maya", date_of_birth: "2004-02-01" });
    expect(out.posts).toEqual([{ user_id: "me", n: 1 }]);
    expect(out.following).toEqual([{ follower_id: "me", following_id: "a" }]);
    expect(out.followers).toEqual([{ follower_id: "b", following_id: "me" }]);
    expect(out.notes).toHaveLength(1);
    expect(out.account).toEqual({ ...me, phone: "+919876543210" });
  });

  it("goes past the server's thousand-row cap", async () => {
    const posts = Array.from({ length: EXPORT_PAGE * 2 + 5 }, (_, n) => ({ user_id: "me", n }));
    const out = await gatherExport(fakeDb({ ...TABLES, posts }).db, me, now);
    expect(out.posts).toEqual(posts);
  });

  it("names the file by its date", () => {
    expect(exportFileName(now)).toBe("hypefy-export-2026-12-23.json");
  });
});

describe("it is never quietly short", () => {
  it.each(["profiles", "posts", "shots", "shows", "comments", "follows", "saved_posts", "notes", "hashtag_follows"])(
    "a failed read of %s fails the download",
    async (table) => {
      await expect(gatherExport(fakeDb(TABLES, { table }).db, me, now)).rejects.toThrow();
    },
  );

  it("a second page that fails fails the download, rather than stopping at a thousand", async () => {
    const posts = Array.from({ length: 1500 }, (_, n) => ({ user_id: "me", n }));
    const { db } = fakeDb({ ...TABLES, posts }, { table: "posts", fromRow: EXPORT_PAGE });
    await expect(gatherExport(db, me, now)).rejects.toThrow();
  });

  it.each(["my_private_profile", "my_phone"])("a failed read from %s fails the download", async (rpc) => {
    await expect(gatherExport(fakeDb(TABLES, { rpc }).db, me, now)).rejects.toThrow();
  });

  it("every paged table has an order, or pages can repeat and skip rows", async () => {
    const { db, asked } = fakeDb(TABLES);
    await gatherExport(db, me, now);
    for (const t of ["posts", "shots", "shows", "comments", "follows", "saved_posts", "notes", "hashtag_follows"])
      expect(asked).toContain(`${t} by created_at`);
  });
});
