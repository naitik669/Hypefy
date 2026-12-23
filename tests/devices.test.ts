// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { activeWords, endDevice, loadDevices, signOutOthers, type DevicesDb } from "@hypefy/core/devices";
import { createDeviceSeen, QUIET_MS, type SeenSession } from "../apps/mobile/src/auth/device-seen";

/**
 * Where you're signed in. The migration (0242) runs on a real Postgres
 * (PGlite, in this process) and is asked as each kind of caller; what the
 * clients share is driven with a fake database.
 */

const ME = "00000000-0000-0000-0000-0000000000aa";
const OTHER = "00000000-0000-0000-0000-0000000000bb";
const LAPTOP = "10000000-0000-0000-0000-000000000001";
const PHONE = "10000000-0000-0000-0000-000000000002";
const OLD = "10000000-0000-0000-0000-000000000003";
const THEIRS = "20000000-0000-0000-0000-000000000001";
const NEW = "10000000-0000-0000-0000-000000000009";

let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    grant usage on schema auth, public to anon, authenticated, service_role;
    create function auth.jwt() returns jsonb language sql stable as
      $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
    create table auth.sessions (id uuid primary key, user_id uuid, created_at timestamptz,
      refreshed_at timestamp, not_after timestamptz);
    create table public.notifications (id serial, user_id uuid, actor_id uuid, type text,
      target_type text, target_id uuid, body text, created_at timestamptz default now());
    create table public.push_devices (token text primary key, user_id uuid, updated_at timestamptz);
    create table public.push_subscriptions (endpoint text primary key, user_id uuid);
    grant all on public.push_devices, public.push_subscriptions to authenticated, service_role;
  `);
  // The table and the function as 0064 left them.
  await db.exec(
    readFileSync("supabase/migrations/0064_account_security.sql", "utf8").replace(/references auth\.users\(id\) on delete cascade/, ""),
  );
  await db.exec(`
    insert into auth.sessions values
      ('${LAPTOP}', '${ME}', now() - interval '9 days', (now() at time zone 'UTC') - interval '3 hours', null),
      ('${PHONE}', '${ME}', now() - interval '2 days', null, null);
    insert into public.auth_sessions_seen values
      ('${ME}', '${LAPTOP}', '2026-12-01 10:00:00.123456+00'), ('${OTHER}', '${THEIRS}', '2026-12-01 10:00:00.123456+00');
    insert into public.notifications (user_id, type, body, created_at) values
      ('${OTHER}', 'security_alert', 'New sign-in from Edge on Windows', '2026-12-01 09:00:00+00'),
      ('${ME}', 'security_alert', 'New sign-in from Firefox on Linux', '2026-12-01 09:00:00+00'),
      ('${ME}', 'security_alert', 'New sign-in from Chrome on Windows', '2026-12-01 10:00:00.123456+00'),
      ('${OTHER}', 'security_alert', 'New sign-in from Safari on Mac', '2026-12-01 10:00:00.123456+00');
    insert into public.push_devices values ('before', '${ME}', now());
  `);
  await db.exec(readFileSync("supabase/migrations/0242_signed_in_devices.sql", "utf8"));
}, 60_000);
afterAll(() => db.close());

const rows = async <T = Record<string, unknown>>(sql: string) => (await db.query<T>(sql)).rows;

async function as<T>(who: { role?: string; sub?: string; session?: string }, run: () => Promise<T>): Promise<T> {
  const claims = who.sub ? JSON.stringify({ sub: who.sub, session_id: who.session }) : "";
  await db.exec(`select set_config('request.jwt.claims', '${claims}', false); set role ${who.role ?? "authenticated"};`);
  try {
    return await run();
  } finally {
    await db.exec("reset role; select set_config('request.jwt.claims', '', false);");
  }
}
const me = { sub: ME, session: LAPTOP };
const alerts = async () =>
  (await rows<{ body: string }>(`select body from public.notifications where user_id = '${ME}' order by id`)).map((r) => r.body).slice(1);

describe("applying it", () => {
  it("names old sessions from the alert each raised, and only its own", async () => {
    const seen = await rows(`select session_id, label from public.auth_sessions_seen order by 1`);
    expect(seen).toEqual([
      { session_id: LAPTOP, label: "Chrome on Windows" },
      { session_id: PHONE, label: null },
      { session_id: THEIRS, label: "Safari on Mac" },
    ]);
  });

  it("a phone that was already signed in is not announced as new", async () => {
    await as({ sub: ME, session: PHONE }, () => db.query(`select public.record_login_session('${PHONE}', 'Hypefy on Android')`));
    expect(await alerts()).toHaveLength(1);
    expect(await rows(`select label from public.auth_sessions_seen where session_id = '${PHONE}'`)).toEqual([{ label: "Hypefy on Android" }]);
  });
});

describe("the database", () => {
  beforeEach(async () => {
    await db.exec(`
      delete from auth.sessions; delete from public.auth_sessions_seen; delete from public.push_devices;
      delete from public.push_subscriptions; delete from public.notifications;
      insert into public.notifications (user_id, type, body) values ('${ME}', 'x', 'first');
      insert into auth.sessions values
        ('${LAPTOP}', '${ME}', now() - interval '9 days', (now() at time zone 'UTC') - interval '3 hours', null),
        ('${PHONE}', '${ME}', now() - interval '2 days', null, null),
        ('${OLD}', '${ME}', now() - interval '90 days', null, now() - interval '1 day'),
        ('${THEIRS}', '${OTHER}', now(), null, null);
      insert into public.auth_sessions_seen values
        ('${ME}', '${LAPTOP}', now(), 'Chrome on Windows', now() - interval '1 day'),
        ('${ME}', '${PHONE}', now(), 'Hypefy on Android', now() - interval '1 hour');
    `);
  });
  const left = async () => (await rows<{ id: string }>("select id from auth.sessions order by id")).map((r) => r.id);

  it("lists my live sessions, this one first, with the latest sign of life", async () => {
    const list = await as(me, () =>
      rows<{ id: string; label: string; is_current: boolean; hours: number }>(
        "select id, label, is_current, round(extract(epoch from now() - last_active) / 3600)::int hours from public.list_my_sessions()",
      ),
    );
    expect(list).toEqual([
      { id: LAPTOP, label: "Chrome on Windows", is_current: true, hours: 3 },
      { id: PHONE, label: "Hypefy on Android", is_current: false, hours: 1 },
    ]);
  });

  it("answers nobody who is signed out", async () => {
    for (const call of ["public.list_my_sessions()", `public.end_my_session('${PHONE}')`, "public.end_other_sessions()"]) {
      await expect(as({ role: "anon" }, () => db.query(`select ${call}`))).rejects.toThrow(/permission denied/);
    }
  });

  const end = (id: string) => as(me, async () => (await rows<{ ok: boolean }>(`select public.end_my_session('${id}') ok`))[0].ok);

  it("ends one of mine, with an alert that names it", async () => {
    expect(await end(PHONE)).toBe(true);
    expect(await left()).not.toContain(PHONE);
    expect(await left()).toContain(LAPTOP);
    expect(await alerts()).toEqual(["Signed out Hypefy on Android"]);
  });

  it("does not end somebody else's, or the one asking", async () => {
    expect(await end(THEIRS)).toBe(false);
    expect(await end(LAPTOP)).toBe(false);
    expect(await left()).toEqual([LAPTOP, PHONE, OLD, THEIRS]);
    expect(await alerts()).toEqual([]);
  });

  it("push rows carry the session that wrote them, whatever they claim", async () => {
    await as({ sub: ME, session: PHONE }, async () => {
      await db.query(`insert into public.push_devices values ('t', '${ME}', now(), '${LAPTOP}')`);
      await db.query(`insert into public.push_subscriptions values ('e', '${ME}', '${LAPTOP}')`);
    });
    expect(await rows("select session_id from public.push_devices union all select session_id from public.push_subscriptions")).toEqual([
      { session_id: PHONE },
      { session_id: PHONE },
    ]);
    // Signed in again on the same phone: the row follows.
    await as({ sub: ME, session: NEW }, () => db.query("update public.push_devices set updated_at = now() where token = 't'"));
    expect(await rows("select session_id from public.push_devices")).toEqual([{ session_id: NEW }]);
    // The server has no session of its own and leaves it alone.
    await as({ role: "service_role" }, () => db.query("update public.push_devices set updated_at = now()"));
    expect(await rows("select session_id from public.push_devices")).toEqual([{ session_id: NEW }]);
  });

  const pushRows = async () =>
    (await rows<{ k: string }>("select token k from public.push_devices union all select endpoint from public.push_subscriptions order by 1")).map((r) => r.k);
  const givePush = async () => {
    for (const [who, session, tag] of [[ME, LAPTOP, "laptop"], [ME, PHONE, "phone"], [OTHER, THEIRS, "theirs"]]) {
      await as({ sub: who, session }, async () => {
        await db.query(`insert into public.push_devices values ('d-${tag}', '${who}', now())`);
        await db.query(`insert into public.push_subscriptions values ('s-${tag}', '${who}')`);
      });
    }
    await db.query(`insert into public.push_devices values ('d-before', '${ME}', now())`);
  };

  it("a device signed out stops getting alerts, and the others keep theirs", async () => {
    await givePush();
    await end(PHONE);
    expect(await pushRows()).toEqual(["d-before", "d-laptop", "d-theirs", "s-laptop", "s-theirs"]);
  });

  it("sign out everywhere else keeps this session, its alerts, and other people's", async () => {
    await givePush();
    await as(me, () => db.query("select public.end_other_sessions()"));
    expect(await left()).toEqual([LAPTOP, THEIRS]);
    expect(await pushRows()).toEqual(["d-laptop", "d-theirs", "s-laptop", "s-theirs"]);
    expect(await alerts()).toEqual(["Signed out of all other devices"]);
  });

  it("refuses 'others' to a token that names no session, rather than ending them all", async () => {
    await expect(as({ sub: ME }, () => db.query("select public.end_other_sessions()"))).rejects.toThrow(/Not authenticated/);
    expect(await left()).toContain(LAPTOP);
  });

  const record = (session: string, arg: string, label: string) =>
    as({ sub: ME, session }, () => db.query(`select public.record_login_session('${arg}', '${label}')`));

  it("a new session raises one alert, however often it reports", async () => {
    await record(NEW, NEW, "Safari on iOS");
    await record(NEW, NEW, "Safari on iOS");
    expect(await alerts()).toEqual(["New sign-in from Safari on iOS"]);
  });

  it("one session cannot rename another", async () => {
    await record(PHONE, LAPTOP, "Nothing to see");
    expect(await rows(`select label from public.auth_sessions_seen where session_id = '${LAPTOP}'`)).toEqual([{ label: "Chrome on Windows" }]);
  });

  it("notes when a session was last here, at most every five minutes", async () => {
    const age = async () =>
      (await rows<{ s: number }>(`select extract(epoch from now() - last_seen)::int s from public.auth_sessions_seen where session_id = '${PHONE}'`))[0].s;
    await record(PHONE, PHONE, "");
    expect(await age()).toBeLessThan(5);
    expect(await rows(`select label from public.auth_sessions_seen where session_id = '${PHONE}'`)).toEqual([{ label: "Hypefy on Android" }]);
    await db.exec("update public.auth_sessions_seen set last_seen = now() - interval '4 minutes'");
    await record(PHONE, PHONE, "Hypefy on Android");
    expect(await age()).toBeGreaterThan(200);
  });
});

describe("what both clients share", () => {
  const fake = (answer: { data?: unknown; error?: unknown }) => {
    const calls: unknown[] = [];
    const it: DevicesDb = { rpc: async (fn, args) => (calls.push([fn, args]), { data: answer.data ?? null, error: answer.error ?? null }) };
    return { it, calls };
  };
  const NOW = Date.parse("2026-12-23T12:00:00Z");

  it("draws each session as a device", async () => {
    const f = fake({
      data: [
        { id: "1", label: "Chrome on Windows", last_active: "2026-12-23T09:00:00Z", is_current: true },
        { id: "2", label: "Hypefy on Android", last_active: "2026-12-23T10:00:00Z", is_current: false },
        { id: "3", label: null, last_active: "2026-12-20T10:00:00Z", is_current: false },
      ],
    });
    expect(await loadDevices(f.it, NOW)).toEqual([
      { id: "1", name: "Chrome on Windows", kind: "computer", current: true, when: "This device, active now" },
      { id: "2", name: "Hypefy on Android", kind: "phone", current: false, when: "Active 2 hours ago" },
      { id: "3", name: "Unknown device", kind: "computer", current: false, when: "Active 3 days ago" },
    ]);
  });

  it("a failed read is not an empty list", async () => {
    expect(await loadDevices(fake({ error: {} }).it, NOW)).toBeNull();
    expect(await loadDevices(fake({}).it, NOW)).toBeNull();
  });

  it("says how long ago in words", () => {
    const ago = (m: number) => activeWords(new Date(NOW - m * 60_000).toISOString(), NOW);
    expect([0, 1, 59, 60, 1439, 1440, 86_400].map(ago)).toEqual([
      "Active just now",
      "Active 1 minute ago",
      "Active 59 minutes ago",
      "Active 1 hour ago",
      "Active 23 hours ago",
      "Active 1 day ago",
      "Active 2 months ago",
    ]);
  });

  it("ending a device: done, already gone, and failed are three answers", async () => {
    const f = fake({ data: true });
    expect(await endDevice(f.it, "s")).toBe("ended");
    expect(f.calls).toEqual([["end_my_session", { p_session_id: "s" }]]);
    expect(await endDevice(fake({ data: false }).it, "s")).toBe("gone");
    expect(await endDevice(fake({ error: {} }).it, "s")).toBe("failed");
  });

  it("signing out the others reports a refusal", async () => {
    expect(await signOutOthers(fake({}).it)).toBe(true);
    expect(await signOutOthers(fake({ error: {} }).it)).toBe(false);
  });
});

describe("the phone reporting itself", () => {
  const session = (id: string, aal = "aal1", factor = false): SeenSession => ({
    access_token: `h.${Buffer.from(JSON.stringify({ session_id: id, aal })).toString("base64url")}.s`,
    user: { factors: factor ? [{ status: "verified" }] : [] },
  });
  const make = (fail = { on: false }) => {
    const log: string[] = [];
    const clock = { t: 0 };
    const seen = createDeviceSeen({
      label: "Hypefy on Android",
      // A backup code would answer yes here; this session has given none.
      rpc: async (fn, a) =>
        fn === "second_factor_ok" ? { data: false, error: null } : (log.push(`${fn} ${a.p_session_id} ${a.p_label}`), { error: fail.on ? {} : null }),
      tagPush: async () => void log.push("tag"),
      now: () => clock.t,
    });
    return { seen, log, clock };
  };

  it("reports once, then again after the quiet time or for a new session", async () => {
    const { seen, log, clock } = make();
    await seen(null);
    await seen(session("a"));
    await seen(session("a"));
    expect(log).toEqual(["record_login_session a Hypefy on Android", "tag"]);
    await seen(session("b"));
    clock.t = QUIET_MS;
    await seen(session("b"));
    expect(log.filter((l) => l.includes(" b "))).toHaveLength(2);
  });

  it("waits for the two-step code", async () => {
    const { seen, log } = make();
    await seen(session("a", "aal1", true));
    expect(log).toEqual([]);
    await seen(session("a", "aal2", true));
    expect(log).toHaveLength(2);
  });

  it("a report that failed is tried again, and does not throw", async () => {
    const fail = { on: true };
    const { seen, log } = make(fail);
    await seen(session("a"));
    fail.on = false;
    await seen(session("a"));
    expect(log).toEqual(["record_login_session a Hypefy on Android", "record_login_session a Hypefy on Android", "tag"]);
  });
});
