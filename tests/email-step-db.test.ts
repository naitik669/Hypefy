// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

/**
 * Email codes as a second step, held by the database (migration 0243, over
 * 0241). Applied to a real Postgres and asked as each kind of session. The
 * same file was run behind a real auth server and PostgREST in a browser on
 * 23 Dec 2026.
 */

const ME = "00000000-0000-0000-0000-0000000000aa";
const OTHER = "00000000-0000-0000-0000-0000000000bb";
const MINE = "00000000-0000-0000-0000-0000000000f1";
const THIEFS = "00000000-0000-0000-0000-0000000000f2";
const S = {
  password: "00000000-0000-0000-0000-000000000001",
  code: "00000000-0000-0000-0000-000000000002",
  app: "00000000-0000-0000-0000-000000000003",
  thief: "00000000-0000-0000-0000-000000000004",
};
const sql = (f: string) => readFileSync(`supabase/migrations/${f}`, "utf8");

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
    create table auth.users (id uuid primary key, raw_app_meta_data jsonb);
    create table auth.mfa_factors (id uuid primary key, user_id uuid, status text);
    create table auth.sessions (id uuid primary key, user_id uuid, factor_id uuid);
    create table public.mfa_recovery_codes (user_id uuid);
    create table public.notifications (id serial, user_id uuid, actor_id uuid, type text,
      target_type text, target_id uuid, body text);
    create table public.auth_sessions_seen (user_id uuid, session_id uuid, label text);
    create table public.push_devices (user_id uuid, session_id uuid);
    create table public.push_subscriptions (user_id uuid, session_id uuid);
  `);
  // 0241 puts its policy on these.
  const second = sql("0241_enforce_second_factor.sql");
  for (const [, t] of second.matchAll(/^create policy second_factor on (public\.\w+)/gm)) {
    await db.exec(`create table if not exists ${t} (id int)`);
  }
  await db.exec("create table storage.objects (id int)");
  await db.exec(second);
  const fresh = /create or replace function public\.recently_authenticated[\s\S]*?\n\$\$;/.exec(sql("0115_chat_vault.sql"))![0];
  await db.exec(fresh);
  await db.exec(sql("0243_email_second_step.sql"));
}, 60_000);
afterAll(() => db.close());

type Who = { sub?: string; session?: string; aal?: string; how?: string; ago?: number; role?: string };
async function as<T>(who: Who, run: () => Promise<T>): Promise<T> {
  const claims = JSON.stringify({
    sub: who.sub ?? ME,
    session_id: who.session,
    aal: who.aal ?? "aal1",
    amr: [{ method: who.how ?? "password", timestamp: Math.floor(Date.now() / 1000) - (who.ago ?? 0) }],
  });
  await db.exec(`select set_config('request.jwt.claims', '${claims}', false); set role ${who.role ?? "authenticated"};`);
  try {
    return await run();
  } finally {
    await db.exec("reset role; select set_config('request.jwt.claims', '', false);");
  }
}
const call = (who: Who, fn: string) => as(who, () => db.query(`select public.${fn}`));
/** Does the hook let this session ask for anything at all? */
const allowed = (who: Who, path = "/posts") =>
  as(who, async () => {
    await db.query("select set_config('request.path', $1, false)", [path]);
    return db.query("select public.check_second_factor()").then(() => true, () => false);
  });
const rows = async (q: string) => (await db.query<Record<string, unknown>>(q)).rows;
const flag = async () => (await rows(`select raw_app_meta_data as m from auth.users where id = '${ME}'`))[0].m;

const password: Who = { session: S.password };
const code: Who = { session: S.code, how: "otp" };
const app: Who = { session: S.app, aal: "aal2", how: "totp" };
const thief: Who = { session: S.thief, aal: "aal2", how: "totp" };
const addMine = () => db.exec(`insert into auth.mfa_factors values ('${MINE}', '${ME}', 'verified')`);
const addThiefs = () => db.exec(`insert into auth.mfa_factors values ('${THIEFS}', '${ME}', 'verified')`);
async function turnOn() {
  await call(password, "start_email_step()");
  await call(code, "finish_email_step()");
}

beforeEach(async () => {
  await db.exec(`
    delete from public.email_second_step; delete from auth.users; delete from auth.mfa_factors; delete from auth.sessions;
    delete from public.mfa_recovery_codes; delete from public.notifications; delete from public.auth_sessions_seen;
    insert into auth.users values ('${ME}', '{"provider":"email"}'), ('${OTHER}', '{}');
    insert into auth.sessions values ('${S.password}', '${ME}', null), ('${S.code}', '${ME}', null),
      ('${S.app}', '${ME}', '${MINE}'), ('${S.thief}', '${ME}', '${THIEFS}');
    insert into public.mfa_recovery_codes values ('${ME}');
  `);
});

describe("turning it on takes both halves", () => {
  it("the live session asks, the emailed code finishes, and the account says so", async () => {
    await call(password, "start_email_step()");
    expect(await allowed(password)).toBe(true);
    expect(await flag()).toEqual({ provider: "email" });
    await call(code, "finish_email_step()");
    expect(await flag()).toEqual({ provider: "email", email_step: true });
    expect((await as(password, () => db.query("select public.email_step_on() as on"))).rows).toEqual([{ on: true }]);
    expect((await rows("select body from public.notifications"))[0].body).toMatch(/turned on/);
  });

  it("the inbox alone cannot start it, a password session cannot finish it", async () => {
    await expect(call(code, "finish_email_step()")).rejects.toThrow(/Start again/);
    await call(password, "start_email_step()");
    await expect(call(password, "finish_email_step()")).rejects.toThrow(/Not authenticated/);
    await expect(call({ ...code, sub: OTHER }, "finish_email_step()")).rejects.toThrow(/Start again/);
  });

  it("a request left for 15 minutes is stale", async () => {
    await call(password, "start_email_step()");
    await db.exec("update public.email_second_step set started_at = now() - interval '16 minutes'");
    await expect(call(code, "finish_email_step()")).rejects.toThrow(/Start again/);
  });
});

describe("who is let in once it is on", () => {
  it("a password or Google alone is refused; a code, link or reset from the inbox is not", async () => {
    await turnOn();
    expect(await allowed(password)).toBe(false);
    expect(await allowed({ how: "oauth" })).toBe(false);
    for (const how of ["otp", "magiclink", "recovery"]) expect(await allowed({ how }), how).toBe(true);
    expect(await allowed({ sub: OTHER })).toBe(true);
  });

  it("a session that owes a code reaches the three doors it needs and no others", async () => {
    await turnOn();
    for (const fn of ["verify_mfa_recovery_code", "invite_is_open", "finish_email_step"]) {
      expect(await allowed(password, `/rpc/${fn}`), fn).toBe(true);
    }
    for (const fn of ["stop_email_step", "keep_authenticator", "start_email_step"]) {
      expect(await allowed(password, `/rpc/${fn}`), fn).toBe(false);
    }
  });

  it("the authenticator that was there counts; one added by a thief does not", async () => {
    await addMine();
    await call(app, "start_email_step()");
    await call(code, "finish_email_step()");
    await addThiefs();
    expect(await allowed(app)).toBe(true);
    expect(await allowed(thief)).toBe(false);
    await call(code, "drop_unknown_authenticators()");
    expect(await rows("select id from auth.mfa_factors")).toEqual([{ id: MINE }]);
  });

  it("one set up later counts once it is kept, and only a verified one of your own", async () => {
    await turnOn();
    await addMine();
    expect(await allowed(app)).toBe(false);
    await call({ ...code, sub: OTHER }, `keep_authenticator('${MINE}')`);
    expect(await allowed(app)).toBe(false);
    await call(code, `keep_authenticator('${MINE}')`);
    expect(await allowed(app)).toBe(true);
    await db.exec("update auth.mfa_factors set status = 'unverified'");
    expect(await allowed(app)).toBe(false);
  });

  it("keeps nobody else's authenticator, and none that is not verified yet", async () => {
    await turnOn();
    await db.exec(`insert into auth.mfa_factors values ('${MINE}', '${ME}', 'unverified'), ('${THIEFS}', '${OTHER}', 'verified')`);
    await call(code, `keep_authenticator('${MINE}')`);
    await call(code, `keep_authenticator('${THIEFS}')`);
    expect(await rows("select authenticators from public.email_second_step")).toEqual([{ authenticators: [] }]);
  });

  it("asking for it and stopping there leaves the authenticator alone", async () => {
    await addMine();
    await call(app, "start_email_step()");
    await call(app, "drop_unknown_authenticators()");
    expect(await rows("select id from auth.mfa_factors")).toEqual([{ id: MINE }]);
  });

  it("with it off, 0241's rule is unchanged, and no authenticator is dropped", async () => {
    expect(await allowed(password)).toBe(true);
    await addMine();
    expect(await allowed(password)).toBe(false);
    expect(await allowed(code)).toBe(false);
    expect(await allowed(app)).toBe(true);
    await call(app, "drop_unknown_authenticators()");
    expect(await rows("select id from auth.mfa_factors")).toHaveLength(1);
  });
});

describe("turning it off", () => {
  it("needs a fresh proof, and takes the backup codes when nothing is left", async () => {
    await turnOn();
    await expect(call({ ...code, ago: 700 }, "stop_email_step()")).rejects.toThrow(/Confirm it is you/);
    await call(code, "stop_email_step()");
    expect(await allowed(password)).toBe(true);
    expect(await flag()).toEqual({ provider: "email" });
    expect(await rows("select 1 from public.mfa_recovery_codes")).toHaveLength(0);
  });

  it("keeps the backup codes while an authenticator is on", async () => {
    await addMine();
    await turnOn();
    await call(app, "stop_email_step()");
    expect(await rows("select 1 from public.mfa_recovery_codes")).toHaveLength(1);
  });

  it("a backup code clears it, through the server only", async () => {
    await turnOn();
    await expect(call(code, `clear_email_step('${ME}')`)).rejects.toThrow(/permission denied/);
    await call({ role: "service_role" }, `clear_email_step('${ME}')`);
    expect(await allowed(password)).toBe(true);
    expect(await flag()).toEqual({ provider: "email" });
  });
});

describe("what a caller cannot touch", () => {
  it("the table, the flag, and all of it when signed out", async () => {
    await expect(as(code, () => db.query("select * from public.email_second_step"))).rejects.toThrow(/permission denied/);
    await expect(call(code, `flag_email_step('${ME}', false)`)).rejects.toThrow(/permission denied/);
    for (const fn of ["start_email_step()", "finish_email_step()", "stop_email_step()", `keep_authenticator('${MINE}')`, "drop_unknown_authenticators()"]) {
      await expect(call({ role: "anon" }, fn), fn).rejects.toThrow(/permission denied/);
    }
  });
});

describe("ending the session that waited for the code", () => {
  it("is silent for one that never opened the app, and an alert for one that did", async () => {
    await db.exec(`insert into public.auth_sessions_seen values ('${ME}', '${S.app}', 'Chrome on Mac')`);
    await call(code, `end_my_session('${S.password}')`);
    expect(await rows("select body from public.notifications")).toEqual([]);
    await call(code, `end_my_session('${S.app}')`);
    expect(await rows("select body from public.notifications")).toEqual([{ body: "Signed out Chrome on Mac" }]);
    expect(await rows("select id from auth.sessions order by id")).toEqual([{ id: S.code }, { id: S.thief }]);
  });
});
