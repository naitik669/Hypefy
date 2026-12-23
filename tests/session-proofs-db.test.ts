// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

/**
 * What a session has proved since it began (migration 0244, over 0063, 0241
 * and 0243), in a real Postgres, asked as each kind of session.
 */
const ME = "00000000-0000-0000-0000-0000000000aa";
const OTHER = "00000000-0000-0000-0000-0000000000bb";
const APP = "00000000-0000-0000-0000-0000000000f1";
const OLD = "00000000-0000-0000-0000-000000000001";
const FRESH = "00000000-0000-0000-0000-000000000002";
const THIRD = "00000000-0000-0000-0000-000000000003";
const THEIRS = "00000000-0000-0000-0000-000000000004";
const sql = (f: string) => readFileSync(`supabase/migrations/${f}`, "utf8");

let db: PGlite;
beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls; create role authenticator;
    create schema auth; create schema storage; create schema extensions; create extension pgcrypto schema extensions;
    grant usage on schema auth, storage, public to anon, authenticated, service_role;
    create function auth.jwt() returns jsonb language sql stable as
      $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
    create table auth.users (id uuid primary key, raw_app_meta_data jsonb);
    create table auth.mfa_factors (id uuid primary key, user_id uuid, status text);
    create table auth.sessions (id uuid primary key, user_id uuid, factor_id uuid, created_at timestamptz default now());
    create table public.notifications (id serial, user_id uuid, actor_id uuid, type text,
      target_type text, target_id uuid, body text);
    create table public.auth_sessions_seen (user_id uuid, session_id uuid, label text, primary key (user_id, session_id));
    create table public.push_devices (user_id uuid, session_id uuid);
    create table public.push_subscriptions (user_id uuid, session_id uuid);
    create function public.rate_limit(text, int, interval) returns void language sql as 'select';
  `);
  await db.exec(sql("0063_mfa_recovery_codes.sql"));
  const second = sql("0241_enforce_second_factor.sql");
  for (const [, t] of second.matchAll(/^create policy second_factor on (public\.\w+)/gm)) {
    await db.exec(`create table if not exists ${t} (id int)`);
  }
  await db.exec("create table storage.objects (id int)");
  await db.exec(second);
  await db.exec(/create or replace function public\.recently_authenticated[\s\S]*?\n\$\$;/.exec(sql("0115_chat_vault.sql"))![0]);
  await db.exec(sql("0243_email_second_step.sql"));
  await db.exec(sql("0244_session_proofs.sql"));
}, 60_000);
afterAll(() => db.close());

type Who = { sub?: string; session?: string; aal?: string; how?: string; ago?: number; role?: string };
async function as<T>(who: Who, run: () => Promise<T>): Promise<T> {
  const claims = JSON.stringify({
    sub: who.sub ?? ME,
    session_id: who.session ?? OLD,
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
const call = (who: Who, fn: string) => as(who, async () => (await db.query<{ r: unknown }>(`select public.${fn} as r`)).rows.map((x) => x.r));
const rows = async (q: string) => (await db.query(q)).rows;
const ok = async (who: Who = {}) => (await call(who, "second_factor_ok()"))[0];
const allowed = (who: Who, path: string) =>
  as(who, async () => {
    await db.exec(`select set_config('request.path', '${path}', false)`);
    return db.query("select public.check_second_factor()").then(() => true, () => false);
  });
/** An hour old, signed in with a password, on an account with an authenticator. */
const lost: Who = { ago: 3600 };
let codes: string[];

beforeEach(async () => {
  await db.exec(`
    delete from public.email_second_step; delete from auth.sessions; delete from auth.users; delete from auth.mfa_factors;
    delete from public.notifications; delete from public.auth_sessions_seen; delete from public.push_devices; delete from public.push_subscriptions;
    insert into auth.users values ('${ME}', '{}'), ('${OTHER}', '{}');
    insert into auth.sessions values ('${OLD}', '${ME}', null, now() - interval '1 hour'), ('${FRESH}', '${ME}', null, now()),
      ('${THIRD}', '${ME}', null, now() - interval '1 hour'), ('${THEIRS}', '${OTHER}', null, now());
    insert into auth.mfa_factors values ('${APP}', '${ME}', 'verified');
  `);
  codes = (await call({ aal: "aal2" }, "generate_mfa_recovery_codes()")) as string[];
});

describe("a backup code lets its session in", () => {
  it("this session only, once per code, and two-step stays on", async () => {
    expect(await ok(lost)).toBe(false);
    expect(await call(lost, `pass_with_backup_code('${codes[0]}')`)).toEqual([true]);
    expect(await ok(lost)).toBe(true);
    expect(await allowed(lost, "/rpc/feed")).toBe(true);
    expect(await ok({ session: THIRD })).toBe(false);
    expect(await call({ session: THIRD }, `pass_with_backup_code('${codes[0]}')`)).toEqual([false]);
    expect(await ok({ session: THIRD })).toBe(false);
    expect(await rows("select status from auth.mfa_factors")).toEqual([{ status: "verified" }]);
    expect(await rows("select user_id, body from public.notifications")).toEqual([{ user_id: ME, body: "A backup code was used. 7 left" }]);
  });

  it("with email codes on as well", async () => {
    await db.exec(`insert into public.email_second_step (user_id, on_since) values ('${ME}', now())`);
    expect(await ok(lost)).toBe(false);
    await call(lost, `pass_with_backup_code('${codes[1]}')`);
    expect(await ok(lost)).toBe(true);
  });

  it("a wrong one, or somebody else's, does nothing", async () => {
    expect(await call(lost, "pass_with_backup_code('00000-00000')")).toEqual([false]);
    expect(await call({ sub: OTHER, session: THEIRS }, `pass_with_backup_code('${codes[0]}')`)).toEqual([false]);
    expect(await rows("select 1 from public.session_proofs")).toEqual([]);
    expect(await rows("select 1 from public.notifications")).toEqual([]);
  });

  it("a pass is not another person's, even with the session's number", async () => {
    await call(lost, `pass_with_backup_code('${codes[0]}')`);
    await db.exec(`insert into auth.mfa_factors values ('${THIRD}', '${OTHER}', 'verified')`);
    expect(await ok({ sub: OTHER, session: OLD })).toBe(false);
  });

  it("goes with the session", async () => {
    await call(lost, `pass_with_backup_code('${codes[0]}')`);
    await db.exec(`delete from auth.sessions where id = '${OLD}'`);
    expect(await rows("select 1 from public.session_proofs")).toEqual([]);
  });

  it("a session that owes a code may ask and may spend one, and nothing else new", async () => {
    for (const fn of ["pass_with_backup_code", "second_factor_ok"]) expect(await allowed(lost, `/rpc/${fn}`), fn).toBe(true);
    for (const fn of ["remove_authenticator", "confirm_session", "take_over_session"]) expect(await allowed(lost, `/rpc/${fn}`), fn).toBe(false);
  });

  it("does not outlive two-step being turned off", async () => {
    await call(lost, `pass_with_backup_code('${codes[0]}')`);
    // Still on: asking for email codes beside it leaves the pass alone.
    await call(lost, "start_email_step()");
    expect(await ok(lost)).toBe(true);
    await db.exec("delete from auth.mfa_factors; delete from public.email_second_step");
    await call({ session: THIRD }, "start_email_step()");
    await db.exec("update public.email_second_step set on_since = now()");
    expect(await ok(lost)).toBe(false);
  });
});

describe("removing a lost authenticator", () => {
  it("takes a code spent in the last ten minutes by this session, and nothing less", async () => {
    const refused = expect.objectContaining({ message: expect.stringMatching(/Use a backup code/) });
    for (const who of [lost, { aal: "aal2" }, { how: "otp" }]) {
      await expect(call(who, `remove_authenticator('${APP}')`)).rejects.toEqual(refused);
    }
    await call(lost, `pass_with_backup_code('${codes[0]}')`);
    await expect(call({ session: THIRD }, `remove_authenticator('${APP}')`)).rejects.toEqual(refused);
    await db.exec("update public.session_proofs set backup_at = now() - interval '11 minutes'");
    await expect(call(lost, `remove_authenticator('${APP}')`)).rejects.toEqual(refused);
    await db.exec("update public.session_proofs set backup_at = now()");
    await call(lost, `remove_authenticator('${APP}')`);
    expect(await rows("select 1 from auth.mfa_factors")).toEqual([]);
  });

  it("never anyone else's", async () => {
    await db.exec(`insert into auth.mfa_factors values ('${THIRD}', '${OTHER}', 'verified')`);
    await call(lost, `pass_with_backup_code('${codes[0]}')`);
    await call(lost, `remove_authenticator('${THIRD}')`);
    expect(await rows("select 1 from auth.mfa_factors")).toHaveLength(2);
  });
});

describe("Confirm it's you", () => {
  const fresh: Who = { session: FRESH };
  const recent = async (who: Who, s = 300) => (await call(who, `recently_authenticated(${s})`))[0];

  it("the session just started vouches for the one in use, and ends", async () => {
    expect(await recent(lost)).toBe(false);
    await call(fresh, `confirm_session('${OLD}')`);
    expect(await recent(lost)).toBe(true);
    expect(await recent({ session: THIRD, ago: 3600 })).toBe(false);
    expect(await rows("select id from auth.sessions where user_id = '" + ME + "' order by id")).toEqual([{ id: OLD }, { id: THIRD }]);
    expect(await rows("select 1 from public.notifications")).toEqual([]);
    // It is not a second step.
    expect(await ok(lost)).toBe(false);
  });

  it("runs out, by the caller's own measure", async () => {
    await call(fresh, `confirm_session('${OLD}')`);
    await db.exec("update public.session_proofs set confirmed_at = now() - interval '6 minutes'");
    expect(await recent(lost)).toBe(false);
    expect(await recent(lost, 600)).toBe(true);
    // A backup code just spent is as good.
    await call(lost, `pass_with_backup_code('${codes[0]}')`);
    expect(await recent(lost)).toBe(true);
  });

  it("the token's own proof still counts, and only for its time", async () => {
    expect(await recent({ ago: 60 })).toBe(true);
    expect(await recent({ ago: 400 })).toBe(false);
    expect(await recent({ ago: 400, sub: OTHER, session: THEIRS })).toBe(false);
  });

  it("an older session cannot vouch, for itself or another", async () => {
    for (const target of [OLD, THIRD]) await expect(call({}, `confirm_session('${target}')`)).rejects.toThrow(/Not authenticated/);
    await db.exec(`update auth.sessions set created_at = now() - interval '3 minutes' where id = '${FRESH}'`);
    await expect(call(fresh, `confirm_session('${OLD}')`)).rejects.toThrow(/Not authenticated/);
  });

  it("nor for itself, for someone else's, or with someone else's", async () => {
    await expect(call(fresh, `confirm_session('${FRESH}')`)).rejects.toThrow(/Not signed in/);
    await expect(call(fresh, `confirm_session('${THEIRS}')`)).rejects.toThrow(/Not signed in/);
    await expect(call({ sub: OTHER, session: FRESH }, `confirm_session('${THEIRS}')`)).rejects.toThrow(/Not authenticated/);
    expect(await rows("select id from auth.sessions")).toHaveLength(4);
  });
});

describe("turning email codes on, in one browser", () => {
  const code: Who = { session: FRESH, how: "otp" };
  const names = () => rows("select session_id, label from public.auth_sessions_seen order by label");
  beforeEach(async () => {
    await db.exec(`delete from auth.mfa_factors;
      insert into public.auth_sessions_seen values ('${ME}', '${OLD}', 'Chrome'), ('${ME}', '${THIRD}', 'Phone');
      insert into public.push_devices values ('${ME}', '${OLD}'); insert into public.push_subscriptions values ('${ME}', '${OLD}');`);
    await call({}, "start_email_step()");
  });

  it("the new session takes the old one's place without an alert", async () => {
    await call(code, "finish_email_step()");
    await call(code, "take_over_session()");
    expect(await names()).toEqual([{ session_id: FRESH, label: "Chrome" }, { session_id: THIRD, label: "Phone" }]);
    for (const t of ["push_devices", "push_subscriptions"]) expect(await rows(`select session_id from public.${t}`)).toEqual([{ session_id: FRESH }]);
    expect(await rows(`select id from auth.sessions where user_id = '${ME}' order by id`)).toEqual([{ id: FRESH }, { id: THIRD }]);
    expect((await rows("select body from public.notifications")) as object[]).toHaveLength(1);
  });

  it("only the one that asked, only once, only then", async () => {
    // Not on yet.
    await call(code, "take_over_session()");
    expect(await names()).toEqual([{ session_id: OLD, label: "Chrome" }, { session_id: THIRD, label: "Phone" }]);
    await call(code, "finish_email_step()");
    await expect(call({ session: THIRD }, "take_over_session()")).rejects.toThrow(/Not authenticated/);
    await db.exec("update public.email_second_step set on_since = now() - interval '6 minutes'");
    await call(code, "take_over_session()");
    expect(await rows("select id from auth.sessions")).toHaveLength(4);
    await db.exec("update public.email_second_step set on_since = now()");
    await call(code, "take_over_session()");
    await call({ session: THIRD, how: "otp" }, "take_over_session()");
    expect(await rows("select id from auth.sessions")).toHaveLength(3);
  });

  it("asked again on another device, it is that one that moves", async () => {
    await call({ session: THIRD }, "start_email_step()");
    await call(code, "finish_email_step()");
    await call(code, "take_over_session()");
    expect(await names()).toEqual([{ session_id: OLD, label: "Chrome" }, { session_id: FRESH, label: "Phone" }]);
  });

  it("a session is not taken over by itself", async () => {
    await call(code, "finish_email_step()");
    await db.exec(`update public.email_second_step set started_by = '${FRESH}'`);
    await call(code, "take_over_session()");
    expect(await rows("select id from auth.sessions")).toHaveLength(4);
  });
});

describe("what a caller cannot touch", () => {
  it("the table, and all of it when signed out", async () => {
    await expect(as({}, () => db.query("select * from public.session_proofs"))).rejects.toThrow(/permission denied/);
    await expect(as({}, () => db.query(`insert into public.session_proofs (session_id, user_id, backup_at) values ('${OLD}', '${ME}', now())`))).rejects.toThrow(/permission denied/);
    for (const fn of ["pass_with_backup_code('x')", `remove_authenticator('${APP}')`, `confirm_session('${OLD}')`, "take_over_session()"]) {
      await expect(call({ role: "anon" }, fn), fn).rejects.toThrow(/permission denied/);
    }
  });
});
