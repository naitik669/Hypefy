// @vitest-environment node
import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

/**
 * Reports a person can act on (migration 0246), held by the database.
 *
 * Driven, not read: the migration runs on a real Postgres (PGlite) over the
 * columns it touches, and each person is asked what they can see and do.
 */

const MIGRATION = "supabase/migrations/0246_reports_can_be_judged.sql";
const id = (n: number) => `00000000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const [ann, bob, cat, mod, mod2] = [1, 2, 3, 4, 5].map(id);
const [chat, other, m1, m2, m3, post, shot, comment, pack, oldReport] = [10, 11, 21, 22, 23, 31, 32, 33, 34, 40].map(id);
const WRITTEN = "2026-12-25 09:00:00.123456+00";

let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth; create schema storage;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function storage.foldername(p text) returns text[] language sql immutable as $$
      select (string_to_array(p, '/'))[1:array_length(string_to_array(p, '/'), 1) - 1] $$;
    grant usage on schema auth, public, storage to anon, authenticated;

    create table profiles (id uuid primary key, is_admin boolean default false);
    create function is_admin() returns boolean language sql stable security definer as $$
      select coalesce((select is_admin from profiles where id = auth.uid()), false) $$;
    create function second_factor_ok() returns boolean language sql stable as $$
      select coalesce(current_setting('test.owes_code', true), '') <> 'yes' $$;

    create table conversations (id uuid primary key);
    create table conversation_members (conversation_id uuid, user_id uuid);
    create table messages (id uuid primary key, conversation_id uuid, sender_id uuid references profiles(id) on delete cascade,
      post_id uuid, shot_id uuid, kind text default 'text', body text, metadata jsonb not null default '{}', is_unsent boolean default false,
      created_at timestamptz not null default now(), removed_at timestamptz, removed_by uuid, removal_reason text);
    create table reports (id uuid primary key default gen_random_uuid(), reporter_id uuid references profiles(id) on delete cascade,
      target_type text not null, target_id uuid not null, reason text, details text, status text not null default 'open',
      created_at timestamptz not null default now(), acknowledged_at timestamptz, acknowledged_by uuid, resolved_at timestamptz, resolved_by uuid,
      unique (reporter_id, target_type, target_id), constraint reports_target_type_check check (target_type in ('post')));
    create table message_reports (id uuid primary key default gen_random_uuid(),
      message_id uuid not null references messages(id) on delete cascade, reporter_id uuid not null references profiles(id) on delete cascade,
      conversation_id uuid not null references conversations(id) on delete cascade, reason text, details text, status text not null default 'open',
      created_at timestamptz not null default now(), acknowledged_at timestamptz, acknowledged_by uuid, resolved_at timestamptz, resolved_by uuid,
      unique (message_id, reporter_id));
    create table notes (user_id uuid primary key references profiles(id) on delete cascade, text text not null, audience text default 'mutual',
      created_at timestamptz not null default now(), expires_at timestamptz not null default now() + interval '1 day', track jsonb, color text, image_url text);
    create table close_friends (user_id uuid, friend_id uuid);
    create table posts (id uuid primary key, user_id uuid, caption text, body text, removed_at timestamptz, removed_by uuid, removal_reason text);
    create table shots (id uuid primary key, user_id uuid, caption text, removed_at timestamptz, removed_by uuid, removal_reason text);
    create table shows (id uuid primary key, user_id uuid, removed_at timestamptz, removed_by uuid, removal_reason text);
    create table comments (id uuid primary key, user_id uuid, body text, removed_at timestamptz, removed_by uuid, removal_reason text);
    create table sticker_packs (id uuid primary key, owner_id uuid, name text, deleted_at timestamptz, updated_at timestamptz);
    create table moderation_actions (actor_id uuid, action text, target_type text, target_id uuid not null, target_user_id uuid, reason text, report_id uuid);
    create table notifications (user_id uuid, actor_id uuid, type text, target_type text, target_id uuid, body text);

    -- As live answers it: your own, or anyone's unless it is for close friends you are not among.
    create function get_notes_for(p uuid[]) returns table (user_id uuid) language sql stable security definer set search_path = 'public' as $$
      select n.user_id from notes n where n.user_id = any(p) and n.expires_at > now() and auth.uid() is not null
        and (n.user_id = auth.uid() or n.audience = 'mutual'
             or exists (select 1 from close_friends c where c.user_id = n.user_id and c.friend_id = auth.uid())) $$;
    create function report_message(p_message_id uuid, p_reason text) returns void language plpgsql security definer as $$
    declare v uuid; begin
      select conversation_id into v from messages where id = p_message_id;
      insert into message_reports (message_id, reporter_id, conversation_id, reason) values (p_message_id, auth.uid(), v, p_reason)
      on conflict (message_id, reporter_id) do nothing;
    end $$;

    alter table message_reports enable row level security;
    create policy w on message_reports for insert with check (reporter_id = auth.uid());
    create policy r on message_reports for select using (is_admin() or reporter_id = auth.uid());
    grant select, insert on message_reports to authenticated;
    alter table notes enable row level security;

    insert into profiles (id) values ('${ann}'), ('${bob}');
    insert into conversations values ('${chat}');
    insert into messages (id, conversation_id, sender_id, body) values ('${m1}', '${chat}', '${ann}', 'from before');
    insert into message_reports (id, message_id, reporter_id, conversation_id) values ('${oldReport}', '${m1}', '${bob}', '${chat}');
  `);
  await db.exec(readFileSync(MIGRATION, "utf8"));
  // It says it can be run twice.
  await db.exec(readFileSync(MIGRATION, "utf8"));
}, 60_000);
afterAll(() => db.close());

let backfilled: Record<string, unknown>[] | null = null;
beforeEach(async () => {
  backfilled ??= await rows("select message_report_id, author_id, body from report_evidence");
  await db.exec(`
    truncate profiles, conversations, conversation_members, messages, reports, message_reports, notes, close_friends, posts, shots, shows,
      comments, sticker_packs, moderation_actions, notifications, report_evidence cascade;
    insert into profiles (id, is_admin) values ('${ann}', false), ('${bob}', false), ('${cat}', false), ('${mod}', true), ('${mod2}', true);
    insert into conversations values ('${chat}'), ('${other}');
    insert into conversation_members values ('${chat}', '${ann}'), ('${chat}', '${bob}');
    insert into messages (id, conversation_id, sender_id, body) values
      ('${m1}', '${chat}', '${ann}', 'send me your card'), ('${m2}', '${chat}', '${ann}', 'a private word');
    insert into messages (id, conversation_id, sender_id, kind, body) values
      ('${m3}', '${chat}', '${ann}', 'image', 'https://x/storage/v1/object/public/chat-media/${ann}/a.jpg');
    insert into notes (user_id, text, created_at, track, image_url) values ('${ann}', 'buy my coins', '${WRITTEN}', '{"id":"t1"}', 'https://x/p.jpg');
  `);
});

async function as<T = Record<string, unknown>>(who: string | null, sql: string): Promise<T[]> {
  await db.exec(`select set_config('test.uid', '${who ?? ""}', false); set role ${who ? "authenticated" : "anon"};`);
  try {
    return (await db.query<T>(sql)).rows;
  } finally {
    await db.exec("reset role; select set_config('test.uid', '', false);");
  }
}
const rows = async (sql: string) => (await db.query<Record<string, unknown>>(sql)).rows;
const reportMessage = (who: string, m: string) => as(who, `select report_message('${m}', 'Scam or fraud')`);
const reportPage = (who: string, at = WRITTEN, owner = ann) =>
  as(who, `select report_spotlight_page('${owner}', '${at}', 'Scam or fraud', 'they asked for money')`);
const evidence = (who: string | null) => as(who, "select author_id, kind, body, image_url, metadata from report_evidence");
const canRead = async (who: string, path: string) => (await as<{ ok: boolean }>(who, `select can_read_chat_media('${path}') ok`))[0].ok;
const notices = () => rows("select user_id, actor_id, type, target_type, body from notifications");

describe("a reported message", () => {
  it("can be read by an admin, and only that message", async () => {
    await reportMessage(bob, m1);
    expect((await evidence(mod)).map((e) => e.body)).toEqual(["send me your card"]);
  });

  it("can be read by nobody else, its reporter and its sender included", async () => {
    await reportMessage(bob, m1);
    for (const who of [ann, bob, cat]) expect(await evidence(who), who).toEqual([]);
    await expect(evidence(null)).rejects.toThrow(/permission denied/);
  });

  it("cannot be read by an admin who still owes a second-step code", async () => {
    await reportMessage(bob, m1);
    await db.exec("select set_config('test.owes_code', 'yes', false)");
    try {
      expect(await evidence(mod)).toEqual([]);
    } finally {
      await db.exec("select set_config('test.owes_code', '', false)");
    }
  });

  it("cannot be written or changed by anyone, an admin included", async () => {
    await reportMessage(bob, m1);
    await expect(as(mod, "update report_evidence set body = 'x'")).rejects.toThrow(/permission denied/);
    await expect(as(mod, "delete from report_evidence")).rejects.toThrow(/permission denied/);
  });

  it("stays as it was after an edit, an unsend, and the chat's timer", async () => {
    await reportMessage(bob, m1);
    await db.exec(`update messages set body = null, is_unsent = true where id = '${m1}'; delete from messages where id = '${m1}'`);
    expect((await evidence(mod)).map((e) => e.body)).toEqual(["send me your card"]);
    expect(await rows("select message_id, status from message_reports")).toEqual([{ message_id: null, status: "open" }]);
  });

  it("says which post or Shot was shared", async () => {
    await db.exec(`update messages set kind = 'post', body = null, post_id = '${post}' where id = '${m1}'`);
    await reportMessage(bob, m1);
    expect((await evidence(mod)).map((e) => [e.kind, e.metadata])).toEqual([["post", { post_id: post }]]);
  });

  it("must be from the chat the report names", async () => {
    await expect(
      as(bob, `insert into message_reports (message_id, reporter_id, conversation_id) values ('${m1}', '${bob}', '${other}')`),
    ).rejects.toThrow(/Cannot report/);
    expect(await rows("select 1 from message_reports")).toEqual([]);
  });

  it("covers reports filed before this, once each", () => {
    expect(backfilled).toEqual([{ message_report_id: oldReport, author_id: ann, body: "from before" }]);
  });
});

describe("a photo in a reported message", () => {
  const path = `${ann}/a.jpg`;

  it("opens for an admin once reported, not before", async () => {
    expect(await canRead(mod, path)).toBe(false);
    await reportMessage(bob, m3);
    expect(await canRead(mod, path)).toBe(true);
    expect(await canRead(mod, `${ann}/other.jpg`)).toBe(false);
  });

  it("opens nobody else's door", async () => {
    await reportMessage(bob, m3);
    expect(await canRead(cat, path)).toBe(false);
    // The people in the chat, as before.
    expect(await canRead(bob, path)).toBe(true);
    expect(await canRead(ann, path)).toBe(true);
  });

  it("is only one the message really sent: naming someone else's file opens nothing", async () => {
    await db.exec(`update messages set body = 'https://x/chat-media/${cat}/secret.jpg' where id = '${m3}'`);
    await reportMessage(bob, m3);
    expect(await canRead(mod, `${cat}/secret.jpg`)).toBe(false);
  });

  it("opens when it was forwarded from the person whose file it is", async () => {
    await db.exec(`insert into messages (id, conversation_id, sender_id, kind, body)
      values ('${id(24)}', '${other}', '${cat}', 'image', 'https://x/chat-media/${cat}/f.jpg');
      update messages set body = 'https://x/chat-media/${cat}/f.jpg' where id = '${m3}'`);
    await reportMessage(bob, m3);
    expect(await canRead(mod, `${cat}/f.jpg`)).toBe(true);
  });
});

describe("a Spotlight page", () => {
  it("is reported with what it said and showed", async () => {
    await reportPage(bob);
    expect(await rows("select reporter_id, target_type, reason, details, status from reports")).toEqual([
      { reporter_id: bob, target_type: "spotlight_page", reason: "Scam or fraud", details: "they asked for money", status: "open" },
    ]);
    expect(await evidence(mod)).toEqual([
      { author_id: ann, kind: "spotlight_page", body: "buy my coins", image_url: "https://x/p.jpg", metadata: { track: { id: "t1" } } },
    ]);
  });

  it("is one report each, however often it is pressed, and a new page is a new one", async () => {
    await reportPage(bob);
    await reportPage(bob);
    await reportPage(cat);
    expect(await rows("select count(distinct target_id)::int pages, count(*)::int n from reports")).toEqual([{ pages: 1, n: 2 }]);
    await db.exec(`update notes set text = 'another', created_at = created_at + interval '1 hour'`);
    await reportPage(bob, "2026-12-25 10:00:00.123456+00");
    expect(await rows("select count(distinct target_id)::int pages, count(*)::int n from reports")).toEqual([{ pages: 2, n: 3 }]);
  });

  it("cannot be reported by its writer, by someone it is hidden from, signed out, or after it changed", async () => {
    await expect(reportPage(ann)).rejects.toThrow(/no longer up/);
    await expect(reportPage(bob, "2026-12-24 09:00:00+00")).rejects.toThrow(/no longer up/);
    await expect(as(null, `select report_spotlight_page('${ann}', '${WRITTEN}', 'Spam')`)).rejects.toThrow(/permission denied/);
    await db.exec("update notes set audience = 'close'");
    await expect(reportPage(bob)).rejects.toThrow(/no longer up/);
    await db.exec(`insert into close_friends values ('${ann}', '${bob}')`);
    await reportPage(bob);
    expect(await rows("select count(*)::int n from reports")).toEqual([{ n: 1 }]);
  });

  it("comes down when an admin removes it, and its writer is told", async () => {
    await reportPage(bob);
    const [{ id: report }] = await rows("select id from reports");
    await expect(as(bob, `select admin_remove_spotlight_page('${report}')`)).rejects.toThrow(/Not authorised/);
    await as(mod, `select admin_remove_spotlight_page('${report}', 'Scam or fraud')`);
    expect(await rows("select 1 from notes")).toEqual([]);
    expect(await notices()).toEqual([
      {
        user_id: ann, actor_id: null, type: "content_removed", target_type: "spotlight_page",
        body: "Your Spotlight page “buy my coins” was removed for breaking the Community Guidelines (Scam or fraud). Tap to see how to appeal.",
      },
    ]);
    expect(await rows("select status, resolved_by, resolved_at is not null at from reports")).toEqual([{ status: "resolved", resolved_by: mod, at: true }]);
    expect(await rows("select actor_id, action, target_type, target_user_id from moderation_actions")).toEqual([
      { actor_id: mod, action: "remove", target_type: "spotlight_page", target_user_id: ann },
    ]);
  });

  it("is not taken down in place of the one that was reported", async () => {
    await reportPage(bob);
    const [{ id: report }] = await rows("select id from reports");
    await db.exec("update notes set text = 'a fine page', created_at = now()");
    await expect(as(mod, `select admin_remove_spotlight_page('${report}')`)).rejects.toThrow(/already come down/);
    expect(await rows("select text from notes")).toEqual([{ text: "a fine page" }]);
    expect(await notices()).toEqual([]);
  });
});

describe("being told something was removed", () => {
  const remove = (type: string, target: string, reason: string | null = null, report: string | null = null) =>
    as(mod, `select admin_remove_content('${type}', '${target}', ${reason ? `'${reason}'` : "null"}, ${report ? `'${report}'` : "null"})`);

  it("names the thing, the rule and the way to appeal, and not the moderator", async () => {
    await db.exec(`insert into posts (id, user_id, caption) values ('${post}', '${ann}', 'My    new\nlook')`);
    await remove("post", post, "Spam");
    expect(await notices()).toEqual([
      {
        user_id: ann, actor_id: null, type: "content_removed", target_type: "post",
        body: "Your post “My new look” was removed for breaking the Community Guidelines (Spam). Tap to see how to appeal.",
      },
    ]);
    // Who did it is on the record for staff.
    expect(await rows("select actor_id from moderation_actions")).toEqual([{ actor_id: mod }]);
  });

  it("cuts long words, quotes a post's body when it has no caption, and leaves out a reason that says nothing", async () => {
    await db.exec(`insert into posts (id, user_id, body) values ('${post}', '${ann}', '${"abcdefghi ".repeat(8)}');
      insert into shots (id, user_id) values ('${shot}', '${ann}');`);
    await remove("post", post, "Other");
    await remove("shot", shot);
    expect((await notices()).map((n) => n.body)).toEqual([
      "Your post “abcdefghi abcdefghi abcdefghi abcdefghi…” was removed for breaking the Community Guidelines. Tap to see how to appeal.",
      "Your Shot was removed for breaking the Community Guidelines. Tap to see how to appeal.",
    ]);
  });

  it("quotes a message's words, never a file's address", async () => {
    await remove("message", m1);
    await remove("message", m3);
    expect((await notices()).map((n) => n.body)).toEqual([
      "Your message “send me your card” was removed for breaking the Community Guidelines. Tap to see how to appeal.",
      "Your message was removed for breaking the Community Guidelines. Tap to see how to appeal.",
    ]);
  });

  it("covers sticker packs, and something put back", async () => {
    await db.exec(`insert into sticker_packs values ('${pack}', '${ann}', 'Cats'); insert into comments (id, user_id, body) values ('${comment}', '${ann}', 'hey')`);
    await as(mod, `select admin_remove_sticker_pack('${pack}', 'Spam')`);
    await remove("comment", comment);
    await as(mod, `select admin_restore_content('comment', '${comment}')`);
    expect((await notices()).map((n) => [n.type, n.actor_id, n.body])).toEqual([
      ["content_removed", null, "Your sticker pack “Cats” was removed for breaking the Community Guidelines (Spam). Tap to see how to appeal."],
      ["content_removed", null, "Your comment “hey” was removed for breaking the Community Guidelines. Tap to see how to appeal."],
      ["content_restored", null, "Your comment “hey” is back up. We looked at it again."],
    ]);
  });

  it("closes the report it came from, a message's too, and keeps who took it in hand first", async () => {
    await reportMessage(bob, m1);
    const [{ id: report }] = await rows("select id from message_reports");
    await db.exec(`update message_reports set acknowledged_at = '2026-12-25', acknowledged_by = '${mod2}'`);
    await remove("message", m1, "Spam", report as string);
    expect(await rows("select status, resolved_by, resolved_at is not null at, acknowledged_by from message_reports")).toEqual([
      { status: "resolved", resolved_by: mod, at: true, acknowledged_by: mod2 },
    ]);
  });

  it("is still an admin's decision alone", async () => {
    await expect(as(bob, `select admin_remove_content('message', '${m1}')`)).rejects.toThrow(/Not authorised/);
    await expect(as(bob, `select admin_restore_content('message', '${m1}')`)).rejects.toThrow(/Not authorised/);
    await expect(as(bob, `select admin_remove_sticker_pack('${pack}')`)).rejects.toThrow(/Not authorised/);
    for (const call of [`close_removed_report('${post}')`, `moderated_words('message', '${m1}')`, "prune_report_evidence()"]) {
      await expect(as(bob, `select ${call}`), call).rejects.toThrow(/permission denied/);
    }
  });
});

describe("the rest of the queue", () => {
  it("tells only an admin how full it is", async () => {
    await reportMessage(bob, m1);
    const open = async (who: string) => (await as<{ open_total: number }>(who, "select open_total from report_sla()"))[0].open_total;
    expect(await open(mod)).toBe(1);
    expect(await open(bob)).toBe(0);
  });

  it("drops its copies after 180 days, but never one still open", async () => {
    await reportMessage(bob, m1);
    await reportMessage(bob, m2);
    await reportPage(bob);
    await db.exec(`update report_evidence set taken_at = now() - interval '181 days';
      update message_reports set status = 'resolved' where message_id = '${m1}';
      select prune_report_evidence();`);
    expect((await rows("select body from report_evidence order by body")).map((r) => r.body)).toEqual(["a private word", "buy my coins"]);
    await db.exec(`update report_evidence set taken_at = now() - interval '179 days'; update message_reports set status = 'resolved';
      update reports set status = 'dismissed'; select prune_report_evidence();`);
    expect(await rows("select count(*)::int n from report_evidence")).toEqual([{ n: 2 }]);
  });
});
