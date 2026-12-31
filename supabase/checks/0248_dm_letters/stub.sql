-- A stand-in for the parts of the live schema the letters migration touches. DROPS
-- the public and auth schemas: never point this at a real project.
drop schema if exists public cascade; drop schema if exists auth cascade;
create schema public; create schema auth;
do $$ begin create role anon; exception when others then null; end $$;
do $$ begin create role authenticated; exception when others then null; end $$;
grant usage on schema public, auth to anon, authenticated;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table public.conversations (id uuid primary key, last_message_at timestamptz, last_message_id uuid, updated_at timestamptz);
create table public.conversation_members (conversation_id uuid, user_id uuid, primary key (conversation_id, user_id));
create table public.blocked_users (blocker_id uuid, blocked_id uuid);
create table public.comments (id uuid primary key, post_id uuid, shot_id uuid, deleted_at timestamptz, removed_at timestamptz);
create table public.messages (id uuid primary key default gen_random_uuid(), conversation_id uuid, sender_id uuid,
  body text, kind text default 'text', post_id uuid, shot_id uuid, reply_to_id uuid, is_unsent boolean not null default false,
  metadata jsonb, created_at timestamptz not null default now());
create table public.profiles (id uuid primary key, username text, display_name text, avatar_url text, avatar_hue int default 0);
insert into public.profiles (id, username, display_name) values
  ('00000000-0000-0000-0000-00000000000a', 'naitik', 'Naitik'),
  ('00000000-0000-0000-0000-00000000000b', 'aman', 'Aman');
create table public.oneshots (message_id uuid, sender_id uuid, conversation_id uuid, storage_path text);
create table public.notifications (user_id uuid, actor_id uuid, type text, target_type text, target_id uuid, body text);
create function public.is_conv_member(c uuid) returns boolean language sql stable as $$
  select exists (select 1 from public.conversation_members where conversation_id = c and user_id = auth.uid()) $$;
create function public.can_see_show(s uuid) returns boolean language sql stable as $$ select true $$;
insert into public.conversations (id) values ('00000000-0000-0000-0000-000000000c01');
insert into public.conversation_members values
  ('00000000-0000-0000-0000-000000000c01', '00000000-0000-0000-0000-00000000000a'),
  ('00000000-0000-0000-0000-000000000c01', '00000000-0000-0000-0000-00000000000b');
create schema if not exists ext;
create table if not exists auth.users (id uuid primary key);
insert into auth.users (id) values
  ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b')
  on conflict do nothing;
