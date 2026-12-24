// @vitest-environment node
import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

/**
 * Deleted chats, blocking, private comments and scheduled posts, held by the
 * database (migration 0245).
 *
 * Driven, not read: the migration runs on a real Postgres (PGlite) over the
 * columns it touches, and each person is asked what they can see and do. The
 * same scenarios were run by hand on a full local copy of the live schema.
 */

const MIGRATION = "supabase/migrations/0245_audit_safety.sql";
const id = (n: number) => `00000000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const [ann, bob, cat] = [id(1), id(2), id(3)];
const [post, shot] = [id(11), id(12)];

let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    grant usage on schema auth, public to anon, authenticated;

    create table profiles (id uuid primary key, is_private boolean default false, dm_privacy text default 'everyone');
    create table follows (follower_id uuid, following_id uuid, primary key (follower_id, following_id));
    create table follow_requests (requester_id uuid, target_id uuid, primary key (requester_id, target_id));
    create table close_friends (user_id uuid, friend_id uuid);
    create table blocked_users (id uuid default gen_random_uuid(), blocker_id uuid, blocked_id uuid, unique (blocker_id, blocked_id));
    create table posts (id uuid primary key default gen_random_uuid(), user_id uuid, caption text check (char_length(caption) <= 2200),
      body text, image_url text, image_urls text[], hashtags text[], mentions text[], track jsonb, poll jsonb, aspect_ratio numeric,
      media jsonb, comments_off boolean, created_at timestamptz default now(), comment_count int, hype_count int);
    create table shots (id uuid primary key default gen_random_uuid(), user_id uuid, media_url text, poster_url text, caption text, hashtags text[],
      mentions text[], track jsonb, duration_secs numeric, trim_start numeric, trim_end numeric, audience text default 'everyone',
      comments_off boolean, layers jsonb, filter text, clip_volume real, song_volume real, hide_hype_count boolean,
      hide_share_count boolean, allow_rehype boolean, created_at timestamptz default now(), comment_count int, hype_count int);
    create table shows (id uuid primary key, user_id uuid, hype_count int);
    create table scheduled_posts (id uuid primary key default gen_random_uuid(), user_id uuid, caption text, body text, image_url text,
      image_urls text[], hashtags text[] default '{}', mentions text[], track jsonb, poll jsonb, aspect_ratio numeric, media jsonb,
      comments_off boolean, scheduled_at timestamptz);
    create table scheduled_shots (id uuid primary key default gen_random_uuid(), user_id uuid, media_url text, poster_url text, caption text,
      hashtags text[], mentions text[], track jsonb, duration_secs numeric, trim_start numeric, trim_end numeric, audience text,
      comments_off boolean, layers jsonb, filter text, clip_volume real, song_volume real, hide_hype_count boolean,
      hide_share_count boolean, allow_rehype boolean, scheduled_at timestamptz);
    create table comments (id uuid primary key default gen_random_uuid(), post_id uuid, shot_id uuid, user_id uuid, body text, parent_id uuid,
      image_url text, deleted_at timestamptz, removed_at timestamptz, hype_count int);
    create table hypes (id uuid primary key default gen_random_uuid(), user_id uuid, target_type text, target_id uuid);
    create table notifications (user_id uuid, actor_id uuid, type text, target_type text, target_id uuid, body text);
    create table saved_sounds (user_id uuid, track_id text, track jsonb, primary key (user_id, track_id));
    create table conversations (id uuid primary key default gen_random_uuid(), type text not null default 'dm', title text, created_by uuid,
      last_message_at timestamptz default now());
    create table conversation_members (conversation_id uuid, user_id uuid, role text default 'member', request_accepted boolean default true,
      read_at timestamptz, locked_at timestamptz, hidden_at timestamptz, primary key (conversation_id, user_id));
    create table messages (id uuid primary key default gen_random_uuid(), conversation_id uuid, sender_id uuid, body text,
      created_at timestamptz default clock_timestamp(), removed_at timestamptz);

    create function is_admin() returns boolean language sql as $$ select false $$;
    create function is_comment_image(p_url text) returns boolean language sql as $$ select true $$;
    create function can_see_show(p uuid) returns boolean language sql as $$ select true $$;
    create function blocked_either_way() returns setof uuid language sql stable security definer as $$
      select case when blocker_id = auth.uid() then blocked_id else blocker_id end from blocked_users where auth.uid() in (blocker_id, blocked_id) $$;
    create function can_see_profile(p uuid) returns boolean language sql stable security definer as $$
      select p = auth.uid() or not exists (select 1 from profiles where id = p and is_private)
        or exists (select 1 from follows where following_id = p and follower_id = auth.uid()) $$;
    create function is_hyper_of(p uuid) returns boolean language sql stable security definer as $$
      select exists (select 1 from close_friends where user_id = p and friend_id = auth.uid()) $$;
    create function is_conv_member(c uuid) returns boolean language sql stable security definer as $$
      select exists (select 1 from conversation_members where conversation_id = c and user_id = auth.uid()) $$;

    alter table posts enable row level security; alter table shots enable row level security;
    alter table comments enable row level security; alter table messages enable row level security;
    alter table saved_sounds enable row level security;
    create policy r on posts for select using (can_see_profile(user_id));
    create policy r on shots for select using (can_see_profile(user_id) and (user_id = auth.uid() or audience = 'everyone' or is_hyper_of(user_id)));
    create policy "comments: anyone can read non-deleted" on comments for select using (deleted_at is null);
    create policy "messages: members read" on messages for select using (is_conv_member(conversation_id));
    create policy w on messages for insert with check (is_conv_member(conversation_id));
    create policy r on saved_sounds for select to authenticated using (auth.uid() = user_id);
    create policy w on saved_sounds for insert to authenticated with check (auth.uid() = user_id);
    grant select on posts, shots, comments, messages to anon, authenticated;
    grant insert on messages, blocked_users to authenticated;
    grant select, insert, delete on saved_sounds to authenticated;
    grant select on blocked_users to authenticated;
  `);
  await db.exec(readFileSync(MIGRATION, "utf8"));
  // It says it can be run twice.
  await db.exec(readFileSync(MIGRATION, "utf8"));
}, 60_000);
afterAll(() => db.close());

beforeEach(async () => {
  await db.exec(`
    truncate profiles, follows, follow_requests, close_friends, blocked_users, posts, shots, comments, hypes, notifications,
      saved_sounds, conversations, conversation_members, messages, scheduled_posts, scheduled_shots, dm_departures;
    insert into profiles (id) values ('${ann}'), ('${bob}'), ('${cat}');
    insert into posts (id, user_id) values ('${post}', '${ann}');
    insert into shots (id, user_id) values ('${shot}', '${ann}');
  `);
});

/** Runs one statement as a person, or signed out. */
async function as<T = Record<string, unknown>>(who: string | null, sql: string): Promise<T[]> {
  await db.exec(`select set_config('test.uid', '${who ?? ""}', false); set role ${who ? "authenticated" : "anon"};`);
  try {
    return (await db.query<T>(sql)).rows;
  } finally {
    await db.exec("reset role; select set_config('test.uid', '', false);");
  }
}
const rows = async (sql: string) => (await db.query<Record<string, unknown>>(sql)).rows;
const say = (who: string, conv: string, body: string) =>
  as(who, `insert into messages (conversation_id, sender_id, body) values ('${conv}', '${who}', '${body}')`);
const reads = async (who: string, conv: string) =>
  (await as<{ body: string }>(who, `select body from messages where conversation_id = '${conv}' order by created_at`)).map((m) => m.body);
const dm = async (who: string, other: string) => (await as<{ c: string }>(who, `select get_or_create_dm('${other}') c`))[0].c;
const leave = (who: string, conv: string) => as(who, `select leave_conversation('${conv}')`);
const block = (who: string, other: string) =>
  as(who, `insert into blocked_users (blocker_id, blocked_id) values ('${who}', '${other}')`);

describe("a chat you deleted", () => {
  it("comes back with the next message, and nothing from before", async () => {
    const c = await dm(ann, bob);
    await say(ann, c, "old");
    await leave(bob, c);
    expect(await reads(bob, c)).toEqual([]);
    await say(ann, c, "new");
    expect(await reads(bob, c)).toEqual(["new"]);
    // The other person keeps their own copy whole.
    expect(await reads(ann, c)).toEqual(["old", "new"]);
  });

  it("opening it again finds the same chat, still cleared for whoever deleted it", async () => {
    const c = await dm(ann, bob);
    await say(ann, c, "old");
    await leave(bob, c);
    expect(await dm(bob, ann)).toBe(c);
    expect(await reads(bob, c)).toEqual([]);
    await leave(bob, c);
    await leave(ann, c);
    expect(await dm(ann, bob)).toBe(c);
    expect(await reads(ann, c)).toEqual([]);
    expect(await rows(`select user_id from conversation_members where conversation_id = '${c}'`)).toHaveLength(2);
  });

  it("stays gone when the sender was blocked", async () => {
    const c = await dm(ann, bob);
    await leave(bob, c);
    await block(bob, ann);
    await expect(say(ann, c, "hi")).rejects.toThrow("blocked");
    expect(await rows(`select 1 from conversation_members where user_id = '${bob}'`)).toEqual([]);
  });

  it("a locked chat comes back locked, and a request comes back as a request", async () => {
    const c = await dm(ann, bob);
    await db.exec(`update conversation_members set locked_at = now() where user_id = '${bob}'`);
    await leave(bob, c);
    await say(ann, c, "new");
    expect(await rows(`select request_accepted, locked_at is not null locked from conversation_members where user_id = '${bob}'`)).toEqual([
      { request_accepted: false, locked: true },
    ]);
  });

  it("a group you left stays left", async () => {
    const [{ g }] = await as<{ g: string }>(ann, `select create_group('trip', array['${bob}', '${cat}']::uuid[]) g`);
    await leave(bob, g);
    await say(ann, g, "hi");
    expect(await reads(bob, g)).toEqual([]);
  });

  it("a DM is never a group of two", async () => {
    const [{ g }] = await as<{ g: string }>(ann, `select create_group('two', array['${bob}']::uuid[]) g`);
    expect(await dm(ann, bob)).not.toBe(g);
  });

  it("nobody can put someone in a chat, or read who left", async () => {
    const c = await dm(ann, bob);
    await leave(bob, c);
    await expect(as(ann, `select return_to_dm('${c}', '${bob}')`)).rejects.toThrow(/permission denied/);
    await expect(as(ann, "select * from dm_departures")).rejects.toThrow(/permission denied/);
  });
});

describe("blocking", () => {
  it("ends the follow, the request and Hype buddies, both ways, and nobody else's", async () => {
    await db.exec(`
      insert into follows values ('${ann}', '${bob}'), ('${bob}', '${ann}'), ('${cat}', '${ann}');
      insert into follow_requests values ('${bob}', '${ann}');
      insert into close_friends values ('${ann}', '${bob}'), ('${ann}', '${cat}');`);
    await block(ann, bob);
    expect(await rows("select follower_id from follows")).toEqual([{ follower_id: cat }]);
    expect(await rows("select * from follow_requests")).toEqual([]);
    expect(await rows("select friend_id from close_friends")).toEqual([{ friend_id: cat }]);
  });

  it("refuses comments and hypes in both directions", async () => {
    await block(ann, bob);
    await expect(as(bob, `select create_comment('${post}', 'hi')`)).rejects.toThrow("Not available");
    await expect(as(bob, `select create_shot_comment('${shot}', 'hi')`)).rejects.toThrow("Not available");
    await expect(as(bob, `select toggle_hype('post', '${post}')`)).rejects.toThrow("Not available");
    await as(cat, `select create_comment('${post}', 'hi')`);
    expect(await rows("select user_id from comments")).toEqual([{ user_id: cat }]);
  });

  it("keeps them out of new groups", async () => {
    await block(ann, bob);
    await as(bob, `select create_group('g', array['${ann}', '${cat}']::uuid[])`);
    expect(await rows(`select 1 from conversation_members where user_id = '${ann}'`)).toEqual([]);
    expect(await rows(`select 1 from conversation_members where user_id = '${cat}'`)).toHaveLength(1);
    await expect(as(bob, `select create_group('g', array['${ann}']::uuid[])`)).rejects.toThrow("Add at least one member");
  });
});

describe("comments on something you cannot see", () => {
  beforeEach(async () => {
    await db.exec(`insert into follows values ('${bob}', '${ann}')`);
    await as(bob, `select create_comment('${post}', 'lovely')`);
    await as(bob, `select create_shot_comment('${shot}', 'nice')`);
  });
  const count = async (who: string | null) => (await as(who, "select id from comments")).length;

  it("are public on a public account", async () => {
    expect([await count(null), await count(cat)]).toEqual([2, 2]);
  });

  it("are hidden on a private one from everyone but followers", async () => {
    await db.exec(`update profiles set is_private = true where id = '${ann}'`);
    expect([await count(null), await count(cat), await count(bob), await count(ann)]).toEqual([0, 0, 2, 2]);
    await expect(as(cat, `select create_comment('${post}', 'hi')`)).rejects.toThrow("Not available");
    await expect(as(cat, `select toggle_hype('post', '${post}')`)).rejects.toThrow("Not available");
  });

  it("follow a Hype buddies Shot's audience", async () => {
    await db.exec(`update shots set audience = 'hypers'`);
    expect([await count(cat), await count(ann)]).toEqual([1, 2]);
    await expect(as(cat, `select create_shot_comment('${shot}', 'hi')`)).rejects.toThrow("Not available");
  });
});

describe("who is told", () => {
  it("the real owner, whoever the caller names", async () => {
    await as(bob, `select toggle_hype('post', '${post}', '${cat}')`);
    await as(bob, `select create_comment('${post}', 'hi', '${cat}')`);
    await as(bob, `select create_shot_comment('${shot}', 'hi', '${cat}')`);
    expect(await rows("select user_id, type from notifications order by type")).toEqual([
      { user_id: ann, type: "comment_post" },
      { user_id: ann, type: "comment_shot" },
      { user_id: ann, type: "hype_post" },
    ]);
  });
});

describe("saving a sound", () => {
  it("works twice, and only on your own shelf", async () => {
    const save = `insert into saved_sounds values ('${ann}', 't', '{}') on conflict (user_id, track_id) do update set track = excluded.track`;
    await as(ann, save);
    await as(ann, save);
    await as(bob, "update saved_sounds set track = '1'");
    expect(await rows("select track from saved_sounds")).toEqual([{ track: {} }]);
  });
});

describe("scheduled posts", () => {
  it("a caption over the limit is refused when it is scheduled", async () => {
    await expect(db.query(`insert into scheduled_posts (user_id, caption) values ('${ann}', repeat('x', 2201))`)).rejects.toThrow(/caption_len/);
  });

  it("one that cannot be posted waits, and the others go out", async () => {
    // A foreign failure the limits cannot foresee, as a suspended author is.
    await db.exec(`
      create function refuse() returns trigger language plpgsql as $$ begin if new.caption = 'bad' then raise exception 'no'; end if; return new; end $$;
      create trigger refuse before insert on posts for each row execute function refuse();
      create trigger refuse before insert on shots for each row execute function refuse();
      insert into scheduled_posts (user_id, caption, scheduled_at) values ('${ann}', 'bad', now()), ('${ann}', 'good', now()), ('${ann}', 'later', now() + interval '1 day');
      insert into scheduled_shots (user_id, caption, audience, scheduled_at) values ('${ann}', 'bad', 'everyone', now()), ('${ann}', 'good', 'everyone', now());`);
    expect(await rows("select publish_due_scheduled_posts() a, publish_due_scheduled_shots() b")).toEqual([{ a: 1, b: 1 }]);
    expect(await rows("select caption from posts where caption is not null")).toEqual([{ caption: "good" }]);
    expect((await rows("select caption from scheduled_posts order by caption")).map((r) => r.caption)).toEqual(["bad", "later"]);
    expect(await rows("select caption from scheduled_shots")).toEqual([{ caption: "bad" }]);
  });
});
