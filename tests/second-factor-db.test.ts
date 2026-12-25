// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { QUIET_MS, createOwedWatch } from "../apps/mobile/src/auth/second-factor-owed";

/**
 * Two-factor, held by the database (migration 0241).
 *
 * Driven, not read: the migration is applied to a real Postgres (PGlite, in
 * this process) and asked, as each kind of caller, what it lets through.
 * What PGlite cannot be is PostgREST and Realtime, so the hook is called the
 * way PostgREST calls it. The same file was run behind a real PostgREST by
 * hand on 23 Dec 2026, with the same answers.
 */

const MIGRATION = "supabase/migrations/0241_enforce_second_factor.sql";
const WITH_FACTOR = "00000000-0000-0000-0000-0000000000aa";
const WITHOUT = "00000000-0000-0000-0000-0000000000bb";
const ABANDONED = "00000000-0000-0000-0000-0000000000cc";

/** Every public table any migration hands to Realtime. */
function realtimeTables(): string[] {
  const found = new Set<string>();
  for (const f of readdirSync("supabase/migrations")) {
    const sql = readFileSync(`supabase/migrations/${f}`, "utf8").replace(/--.*$/gm, "");
    for (const m of sql.matchAll(/alter publication supabase_realtime add table ([^;]+);/gi)) {
      for (const t of m[1].split(",")) found.add(t.trim().replace(/^public\./, ""));
    }
  }
  return [...found].sort();
}

let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls; create role authenticator;
    create schema auth; create schema storage;
    grant usage on schema auth, storage, public to anon, authenticated, service_role;
    create function auth.jwt() returns jsonb language sql stable as
      $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
    create table auth.mfa_factors (user_id uuid, status text);
    insert into auth.mfa_factors values ('${WITH_FACTOR}', 'verified'), ('${ABANDONED}', 'unverified');
  `);
  for (const t of [...realtimeTables().map((n) => `public.${n}`), "storage.objects"]) {
    await db.exec(`
      create table ${t} (id int); insert into ${t} values (1);
      alter table ${t} enable row level security;
      create policy everyone on ${t} for all to public using (true);
      grant all on ${t} to anon, authenticated;
    `);
  }
  await db.exec(readFileSync(MIGRATION, "utf8"));
}, 60_000);
afterAll(() => db.close());

type Caller = { role: string; sub?: string; aal?: string };
const as = <T>(who: Caller, path: string, run: (q: (sql: string) => Promise<{ rows: unknown[]; affectedRows?: number }>) => Promise<T>) =>
  db.transaction(async (tx) => {
    const claims = who.sub ? JSON.stringify(who) : "";
    await tx.query("select set_config('request.jwt.claims', $1, true), set_config('request.path', $2, true)", [claims, path]);
    await tx.exec(`set local role ${who.role}`);
    return run((sql) => tx.query(sql));
  });

/** What PostgREST would do with this request: null, or how it is refused. */
async function refusal(who: Caller, path = "/posts") {
  try {
    await as(who, path, (q) => q("select public.check_second_factor()"));
    return null;
  } catch (e) {
    const { code, detail } = e as { code: string; detail: string };
    return { code, detail };
  }
}
const owes: Caller = { role: "authenticated", sub: WITH_FACTOR, aal: "aal1" };
const REFUSED = { code: "PT403", detail: "mfa_required" };

describe("a request to the API", () => {
  it("is refused when the account has two-factor and the session has only a password", async () => {
    expect(await refusal(owes)).toEqual(REFUSED);
    expect(await refusal(owes, "/rpc/unread_dm_count")).toEqual(REFUSED);
    // A token with no aal is not a two-factor token.
    expect(await refusal({ role: "authenticated", sub: WITH_FACTOR })).toEqual(REFUSED);
  });

  it("goes through once the code has been given", async () => {
    expect(await refusal({ ...owes, aal: "aal2" })).toBeNull();
  });

  it("goes through for everyone who has not turned two-factor on", async () => {
    for (const who of [
      { role: "authenticated", sub: WITHOUT, aal: "aal1" },
      { role: "authenticated", sub: ABANDONED, aal: "aal1" }, // started setup, gave up
      { role: "anon" },
      { role: "service_role" },
    ]) {
      expect(await refusal(who), JSON.stringify(who)).toBeNull();
    }
  });

  it("still lets a recovery code be spent, and nothing whose name only looks like it", async () => {
    for (const ok of ["/rpc/verify_mfa_recovery_code", "/rest/v1/rpc/verify_mfa_recovery_code", "/rpc/invite_is_open"]) {
      expect(await refusal(owes, ok), ok).toBeNull();
    }
    for (const no of [
      "/rpc/generate_mfa_recovery_codes",
      "/rpc/clear_mfa_recovery_codes",
      "/rpc/verify_mfa_recovery_code_2",
      "/rpc/x_verify_mfa_recovery_code",
      "/verify_mfa_recovery_code",
      "/x/rpc/verify_mfa_recovery_code",
      "",
    ]) {
      expect(await refusal(owes, no), no).toEqual(REFUSED);
    }
  });

  it("stops being refused the moment a recovery code removes the factor", async () => {
    await db.exec(`delete from auth.mfa_factors where user_id = '${WITH_FACTOR}'`);
    try {
      expect(await refusal(owes)).toBeNull();
    } finally {
      await db.exec(`insert into auth.mfa_factors values ('${WITH_FACTOR}', 'verified')`);
    }
  });

  it("is what PostgREST is told to run first", async () => {
    const { rows } = await db.query<{ rolconfig: string[] }>("select rolconfig from pg_roles where rolname = 'authenticator'");
    expect(rows[0].rolconfig).toEqual(["pgrst.db_pre_request=public.check_second_factor"]);
  });
});

describe("what does not go through the API", () => {
  const tables = [...realtimeTables().map((t) => `public.${t}`), "storage.objects"];

  it("finds the Realtime tables at all", () => {
    expect(realtimeTables()).toEqual(["call_sessions", "conversation_members", "message_reactions", "messages", "notifications"]);
  });

  it.each(tables)("%s: nothing to read, change or add with only a password", async (t) => {
    const count = (who: Caller) => as(who, "", async (q) => ((await q(`select * from ${t}`)).rows as unknown[]).length);
    expect(await count(owes)).toBe(0);
    expect(await count({ ...owes, aal: "aal2" })).toBe(1);
    expect(await count({ role: "authenticated", sub: WITHOUT, aal: "aal1" })).toBe(1);
    expect(await count({ role: "anon" })).toBe(1);
    expect((await as(owes, "", (q) => q(`update ${t} set id = 9`))).affectedRows).toBe(0);
    expect((await as(owes, "", (q) => q(`delete from ${t}`))).affectedRows).toBe(0);
    await expect(as(owes, "", (q) => q(`insert into ${t} values (2)`))).rejects.toThrow(/row-level security/);
  });
});

describe("the phone, when it did not know a code was owed", () => {
  let clock = 0;
  let sent: Response;
  const heard: number[] = [];
  const make = () => createOwedWatch(async () => sent.clone(), () => clock);
  const owed = () => new Response(JSON.stringify({ code: "PT403", details: "mfa_required" }), { status: 403 });
  const settle = () => new Promise((r) => setTimeout(r, 0));
  beforeEach(() => {
    clock = 1000;
    heard.length = 0;
    sent = owed();
  });

  it("reports the refusal once for a whole screen, and again after a minute", async () => {
    const w = make();
    w.listen(async () => void heard.push(clock));
    await Promise.all([w.fetch("https://db/a"), w.fetch("https://db/b")]);
    await settle();
    expect(heard).toEqual([1000]);
    clock += QUIET_MS;
    await w.fetch("https://db/c");
    await settle();
    expect(heard).toEqual([1000, 1000 + QUIET_MS]);
  });

  it("leaves the answer readable, and does not make the caller wait", async () => {
    const w = make();
    w.listen(() => new Promise(() => {})); // a refresh that never comes back
    const res = await w.fetch("https://db/a");
    expect(await res.json()).toMatchObject({ details: "mfa_required" });
  });

  // 25 Dec 2026: a suspension that landed while the app was open showed as
  // writes failing with nothing to say why.
  it("reports a suspension the same way, so the launch router can show it", async () => {
    sent = new Response(JSON.stringify({ code: "42501", message: "Your account is suspended." }), { status: 403 });
    const w = make();
    w.listen(async () => void heard.push(clock));
    await w.fetch("https://db/a");
    await settle();
    expect(heard).toEqual([1000]);
  });

  it("ignores every other answer", async () => {
    const w = make();
    w.listen(async () => void heard.push(clock));
    for (const other of [
      new Response("{}", { status: 200 }),
      new Response(JSON.stringify({ code: "42501", details: null }), { status: 403 }),
      new Response("not json", { status: 403 }),
      new Response(JSON.stringify({ details: "mfa_required" }), { status: 500 }),
    ]) {
      sent = other;
      await w.fetch("https://db/a");
    }
    await settle();
    expect(heard).toEqual([]);
  });

  it("a listener that fails, or left, breaks nothing", async () => {
    const w = make();
    const stop = w.listen(async () => {
      heard.push(clock);
      throw new Error("offline");
    });
    await w.fetch("https://db/a");
    await settle();
    stop();
    clock += QUIET_MS;
    expect((await w.fetch("https://db/a")).status).toBe(403);
    await settle();
    expect(heard).toEqual([1000]);
  });

  it("is wired into the client and the root of the app", () => {
    const strip = (p: string) =>
      readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
    expect(strip("apps/mobile/src/supabase.ts")).toMatch(
      /createClient\(url, anonKey, \{\s*global: \{ fetch: secondFactorOwed\.fetch \}/,
    );
    const root = strip("apps/mobile/app/_layout.tsx");
    expect(root).toMatch(/await supabase\.auth\.refreshSession\(\);\s*router\.replace\("\/"\);/);
    expect(root.slice(root.indexOf("export default function RootLayout"))).toMatch(/^\s*useSecondFactorOwed\(\);/m);
  });
});
