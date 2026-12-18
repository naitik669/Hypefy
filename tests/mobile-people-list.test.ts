import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  PAGE,
  columnsFor,
  emptyCopy,
  filterPeople,
  isList,
  loadPeople,
  morePeople,
  searchPlaceholder,
  startsDone,
  toPeople,
  type PeopleClient,
} from "../apps/mobile/src/profile/people";

/**
 * Followers and following on the phone (18 Dec 2026): the web's
 * /u/[username]/[list] and PeopleList. The loader takes its client, so it is
 * driven with a recording fake.
 */

type Op = [string, ...unknown[]];
type Call = { table: string; ops: Op[]; single: boolean };

function fake(answer: (c: Call) => { data: unknown; error: unknown; count?: number | null }) {
  const calls: Call[] = [];
  const client = {
    from(table: string) {
      const call: Call = { table, ops: [], single: false };
      calls.push(call);
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "lt", "order", "limit"]) {
        b[m] = (...args: unknown[]) => {
          call.ops.push([m, ...args]);
          return b;
        };
      }
      b.maybeSingle = () => {
        call.single = true;
        return Promise.resolve(answer(call));
      };
      b.then = (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => Promise.resolve(answer(call)).then(ok, bad);
      return b;
    },
  } as unknown as PeopleClient;
  return { client, calls };
}
const has = (c: Call, ...op: unknown[]) => c.ops.some((o) => JSON.stringify(o) === JSON.stringify(op));

const PERSON = { created_at: "2026-12-10", profile: { id: "u2", display_name: "Bea", username: "bea", avatar_hue: 10, avatar_url: null } };

function world(opts: { privateOwner?: boolean; viewerFollows?: boolean; owner?: unknown } = {}) {
  return fake((c) => {
    if (c.table === "profiles") {
      return { data: opts.owner === undefined ? { id: "owner", display_name: "Ana", username: "ana", is_private: !!opts.privateOwner } : opts.owner, error: null };
    }
    if (c.table === "follows" && c.single) return { data: opts.viewerFollows ? { follower_id: "me" } : null, error: null };
    if (c.table === "follows" && has(c, "select", "following_id")) return { data: [{ following_id: "u2" }], error: null };
    if (c.table === "follows") return { data: [PERSON, { created_at: "x", profile: null }], error: null, count: 75 };
    return { data: null, error: null };
  });
}

describe("loadPeople", () => {
  it("followers: rows whose following_id is the person, joined through follower_id, newest first, a page of 60, with a count", async () => {
    const w = world();
    const page = await loadPeople(w.client, "me", "ana", "followers");
    const list = w.calls.find((c) => c.table === "follows" && c.ops.some((o) => o[0] === "select" && String(o[1]).startsWith("created_at")))!;
    expect(has(list, "select", "created_at, profile:profiles!follower_id(id, display_name, username, avatar_hue, avatar_url)", { count: "exact" })).toBe(true);
    expect(has(list, "eq", "following_id", "owner")).toBe(true);
    expect(has(list, "order", "created_at", { ascending: false })).toBe(true);
    expect(has(list, "limit", PAGE)).toBe(true);
    expect(PAGE).toBe(60);
    expect(page!.total).toBe(75);
    expect(page!.rows.map((r) => r.id)).toEqual(["u2"]);
    expect([...page!.iFollow]).toEqual(["u2"]);
    expect(page!.owner).toEqual({ id: "owner", name: "Ana" });
  });

  it("following: the other end of the same table", async () => {
    const w = world();
    await loadPeople(w.client, "me", "ana", "following");
    const list = w.calls.find((c) => c.table === "follows" && c.ops.some((o) => o[0] === "select" && String(o[1]).startsWith("created_at")))!;
    expect(String(list.ops[0][1])).toContain("profiles!following_id(");
    expect(has(list, "eq", "follower_id", "owner")).toBe(true);
  });

  it("is null for a username nobody has", async () => {
    expect(await loadPeople(world({ owner: null }).client, "me", "nobody", "followers")).toBeNull();
  });

  it("a private account you don't follow is locked, and its list is never asked for", async () => {
    const w = world({ privateOwner: true });
    const page = await loadPeople(w.client, "me", "ana", "followers");
    expect(page!.locked).toBe(true);
    expect(page!.rows).toEqual([]);
    expect(w.calls.some((c) => c.ops.some((o) => o[0] === "select" && String(o[1]).startsWith("created_at")))).toBe(false);
  });

  it("a private account you follow, or your own, is open", async () => {
    expect((await loadPeople(world({ privateOwner: true, viewerFollows: true }).client, "me", "ana", "followers"))!.locked).toBe(false);
    const own = world({ privateOwner: true });
    expect((await loadPeople(own.client, "owner", "ana", "followers"))!.locked).toBe(false);
    expect(own.calls.some((c) => c.table === "follows" && c.single)).toBe(false);
  });

  it("a refused read fails with Postgres's words", async () => {
    const w = fake((c) => (c.table === "profiles" ? { data: { id: "o", is_private: false }, error: null } : { data: null, error: { message: "denied" } }));
    await expect(loadPeople(w.client, "me", "ana", "followers")).rejects.toThrow(/denied/);
  });
});

describe("morePeople", () => {
  it("asks for rows older than the last one shown, same order and page", async () => {
    const w = world();
    const got = await morePeople(w.client, "owner", "followers", "2026-12-01");
    const c = w.calls[0];
    expect(has(c, "lt", "created_at", "2026-12-01")).toBe(true);
    expect(has(c, "eq", "following_id", "owner")).toBe(true);
    expect(has(c, "limit", PAGE)).toBe(true);
    expect(got.map((r) => r.id)).toEqual(["u2"]);
  });

  it("throws on a refusal, so the list is never marked finished by a blip", async () => {
    const w = fake(() => ({ data: null, error: { message: "timeout" } }));
    await expect(morePeople(w.client, "owner", "followers", "x")).rejects.toThrow(/timeout/);
  });
});

describe("the list's rules", () => {
  it("rows: a missing profile is dropped, the name falls back to the handle then User, hue to 280", () => {
    const got = toPeople([
      { created_at: "a", profile: [{ id: "1", display_name: null, username: "cat", avatar_hue: null, avatar_url: null }] },
      { created_at: "b", profile: { id: "2", display_name: null, username: null } },
      { created_at: "c", profile: null },
    ]);
    expect(got.map((r) => [r.id, r.name, r.hue])).toEqual([
      ["1", "cat", 280],
      ["2", "User", 280],
    ]);
  });

  it("starts done when the first page holds everyone or came back short", () => {
    expect(startsDone(60, 75)).toBe(false);
    expect(startsDone(40, 40)).toBe(true);
    expect(startsDone(59, 75)).toBe(true);
  });

  it("search filters loaded rows by name or handle, ignoring case and spaces", () => {
    const rows = toPeople([PERSON, { created_at: "b", profile: { id: "u3", display_name: "Cleo", username: "zed" } }]);
    expect(filterPeople(rows, "  BE ").map((r) => r.id)).toEqual(["u2"]);
    expect(filterPeople(rows, "ZE").map((r) => r.id)).toEqual(["u3"]);
    expect(filterPeople(rows, "").length).toBe(2);
  });

  it("placeholder, empty states and list names are the web's words", () => {
    expect(searchPlaceholder(1200, "followers")).toBe("Search 1.2k followers");
    expect(searchPlaceholder(0, "following")).toBe("Search following");
    expect(emptyCopy(true, "followers")).toEqual({ title: "Nobody by that name", text: "Try a different name." });
    expect(emptyCopy(false, "followers").title).toBe("No followers yet");
    expect(emptyCopy(false, "following")).toEqual({ title: "Not following anyone", text: "Find your people in Discover." });
    expect(isList("followers") && isList("following") && !isList("posts")).toBe(true);
    expect(columnsFor("followers")).toEqual({ join: "follower_id", match: "following_id" });
  });
});

function code(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");
}
const ROOT = join(__dirname, "../apps/mobile");
const read = (f: string) => code(readFileSync(join(ROOT, f), "utf8"));

describe("the screen and the way in (JSX, read as source)", () => {
  it("profile Followers and Following counts open the lists, only with a username", () => {
    const src = read("app/u/[username].tsx");
    expect(src).toMatch(/label="Followers" list=\{p\.username \? \{ username: p\.username, list: "followers" \} : undefined\}/);
    expect(src).toMatch(/label="Following" list=\{p\.username \? \{ username: p\.username, list: "following" \} : undefined\}/);
    expect(src).toMatch(/pathname: "\/follows\/\[username\]\/\[list\]", params: list/);
  });

  it("Remove is only on your own followers and never on yourself, and goes through remove_follower", () => {
    const src = read("app/follows/[username]/[list].tsx");
    expect(src).toMatch(/const canRemove = list === "followers" && page\.owner\.id === viewerId;/);
    expect(src).toMatch(/\{canRemove && r\.id !== viewerId && \(/);
    expect(src).toMatch(/\{r\.id !== viewerId && <FollowChip/);
    expect(src).toMatch(/await removeFollower\(supabase as never, r\.id\)/);
  });

  it("more loads only when not finished and not searching; the lock has the web's words", () => {
    const src = read("app/follows/[username]/[list].tsx");
    expect(src).toMatch(/if \(!done && !searching\) void loadMore\(\);/);
    expect(src).toMatch(/if \(fresh\.length < PAGE\) setDone\(true\);/);
    expect(src).toMatch(/title="This account is private"/);
    expect(src).toMatch(/`Follow \$\{state\.page\.owner\.name\} to see who they're connected to\.`/);
  });
});
