// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

/** Migration 0246, applied to a real Postgres and driven as each caller. */

const id = (n: number) => `00000000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const ME = id(1);
const PHONE = "+919876543210";

let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    grant usage on schema auth, public to anon, authenticated, service_role;
    -- As Supabase sets a project up: new tables and functions are open to all three.
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create table auth.users (id uuid primary key);
    create table public.notifications (user_id uuid, actor_id uuid, type text, target_type text, target_id uuid, body text);
  `);
  await db.exec(readFileSync("supabase/migrations/0246_account_phones.sql", "utf8"));
}, 60_000);
afterAll(() => db.close());

beforeEach(async () => {
  await db.exec("delete from auth.users; delete from public.notifications;");
  for (let n = 1; n <= 7; n++) await db.query("insert into auth.users values ($1)", [id(n)]);
});

async function as<T>(role: string, uid: string, run: () => Promise<T>): Promise<T> {
  await db.exec(`select set_config('test.uid', '${uid}', false); set role ${role};`);
  try {
    return await run();
  } finally {
    await db.exec("reset role; select set_config('test.uid', '', false);");
  }
}
const server = <T>(run: () => Promise<T>) => as("service_role", "", run);
const start = (user: string, hash = "right") => server(() => db.query("select public.start_phone_code($1, $2)", [user, hash]));
const finish = (user: string, hash = "right", phone = PHONE) =>
  server(async () => (await db.query<{ r: string }>("select public.finish_phone_code($1, $2, $3) r", [user, phone, hash])).rows[0].r);
const add = async (user: string, phone = PHONE) => {
  await start(user);
  return finish(user, "right", phone);
};
const phones = async () => (await db.query<{ user_id: string; phone: string }>("select user_id, phone from account_phones order by 1")).rows;
const alerts = async () => (await db.query<{ body: string }>("select body from notifications")).rows.map((r) => r.body);

describe("proving a number", () => {
  it("stores it only once the code comes back, and says so once", async () => {
    await start(ME);
    expect(await phones()).toEqual([]);
    expect(await finish(ME)).toBe("ok");
    expect(await phones()).toEqual([{ user_id: ME, phone: PHONE }]);
    expect(await add(ME)).toBe("ok");
    expect(await alerts()).toEqual(["A phone number was added to your account"]);
  });

  it("a code works once", async () => {
    await add(ME);
    expect(await finish(ME)).toBe("expired");
  });

  it("a code nobody sent, or one ten minutes old, is no code", async () => {
    expect(await finish(ME)).toBe("expired");
    await start(ME);
    await db.exec("update phone_codes set expires_at = expires_at - interval '10 minutes'");
    expect(await finish(ME)).toBe("expired");
    expect(await phones()).toEqual([]);
  });

  it("five wrong tries and the right code no longer works; a new code starts over", async () => {
    await start(ME);
    for (let i = 0; i < 5; i++) expect(await finish(ME, "bad")).toBe("wrong");
    expect(await finish(ME)).toBe("spent");
    expect(await phones()).toEqual([]);
    expect(await add(ME)).toBe("ok");
  });

  it("one person's code is no use to another", async () => {
    await start(ME);
    expect(await finish(id(2))).toBe("expired");
  });

  it("a changed number replaces the old one, with its own alert", async () => {
    await add(ME);
    await add(ME, "+919999999999");
    expect(await phones()).toEqual([{ user_id: ME, phone: "+919999999999" }]);
    expect((await alerts())[1]).toBe("Your phone number was changed");
  });
});

describe("one number, several accounts", () => {
  it("holds five, and the sixth is refused", async () => {
    for (let n = 1; n <= 5; n++) expect(await add(id(n))).toBe("ok");
    expect(await add(id(6))).toBe("full");
    expect(await phones()).toHaveLength(5);
    // One of the five can still prove it again.
    expect(await add(id(3))).toBe("ok");
  });
});

describe("taking it off", () => {
  it("removes the number and any code still out, and says so", async () => {
    await add(ME);
    await start(ME);
    const remove = () => server(() => db.query("select public.remove_account_phone($1)", [ME]));
    await remove();
    await remove();
    expect(await phones()).toEqual([]);
    expect(await finish(ME)).toBe("expired");
    expect((await alerts()).filter((a) => a === "Your phone number was removed")).toHaveLength(1);
  });

  it("deleting the account takes both with it", async () => {
    await add(ME);
    await start(ME);
    await db.query("delete from auth.users where id = $1", [ME]);
    expect(await phones()).toEqual([]);
    expect((await db.query("select * from phone_codes")).rows).toEqual([]);
  });
});

describe("who may ask", () => {
  it("no client touches the tables or the server's functions", async () => {
    await add(ME);
    for (const role of ["anon", "authenticated"]) {
      for (const sql of [
        "select * from public.account_phones",
        "select * from public.phone_codes",
        `insert into public.account_phones values ('${id(2)}', '${PHONE}')`,
        `select public.start_phone_code('${ME}', 'x')`,
        `select public.finish_phone_code('${ME}', '${PHONE}', 'x')`,
        `select public.remove_account_phone('${ME}')`,
      ]) {
        await expect(as(role, ME, () => db.query(sql)), `${role}: ${sql}`).rejects.toThrow(/permission denied/);
      }
    }
    await expect(as("anon", "", () => db.query("select public.my_phone()"))).rejects.toThrow(/permission denied/);
  });

  it("you can read your own number and nobody else's", async () => {
    await add(ME);
    const mine = (uid: string) =>
      as("authenticated", uid, async () => (await db.query<{ p: string | null }>("select public.my_phone() p")).rows[0].p);
    expect(await mine(ME)).toBe(PHONE);
    expect(await mine(id(2))).toBeNull();
  });
});
