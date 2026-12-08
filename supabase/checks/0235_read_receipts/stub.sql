-- A stand-in for the parts of the live schema 0235 touches. DROPS the public
-- and auth schemas: never point this at a real project.
drop schema if exists public cascade; drop schema if exists auth cascade;
create schema public; create schema auth;
do $$ begin create role anon; exception when others then null; end $$;
do $$ begin create role authenticated; exception when others then null; end $$;
grant usage on schema public, auth to anon, authenticated;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant execute on function auth.uid() to anon, authenticated;
create table public.profiles (id uuid primary key, hide_read_receipts boolean not null default false);
grant select on public.profiles to authenticated;
grant update (hide_read_receipts) on public.profiles to authenticated;
alter table public.profiles enable row level security;
create policy p_read on public.profiles for select using (true);
create policy p_own on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());
create table public.conversations (id uuid primary key);
create table public.messages (id uuid primary key default gen_random_uuid(), conversation_id uuid, sender_id uuid,
  body text, kind text default 'text', created_at timestamptz not null default now());
-- As live on 8 Dec 2026: table-level INSERT/DELETE, SELECT by column only.
create table public.conversation_members (conversation_id uuid, user_id uuid, created_at timestamptz default now(),
  role text, last_read_at timestamptz, muted_until timestamptz, archived_at timestamptz, blocked_at timestamptz,
  request_accepted boolean, muted_at timestamptz, pinned_at timestamptz, locked_at timestamptz, hidden_at timestamptz,
  primary key (conversation_id, user_id));
grant insert, delete on public.conversation_members to anon, authenticated;
grant select (conversation_id, user_id, created_at, role, last_read_at, muted_until, archived_at, blocked_at,
  request_accepted, muted_at, pinned_at) on public.conversation_members to authenticated;
grant update (muted_at, pinned_at) on public.conversation_members to authenticated;
alter table public.conversation_members enable row level security;
create function public.is_conv_member(c uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.conversation_members where conversation_id = c and user_id = auth.uid()) $$;
create policy m_read on public.conversation_members for select using (public.is_conv_member(conversation_id));
create policy m_upd on public.conversation_members for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create function public.has_lock_pin(k text) returns boolean language sql stable as $$ select false $$;

-- a (reads normally), h (hides receipts) and s (sends) share one chat.
insert into public.profiles values ('00000000-0000-0000-0000-00000000000a', false),
  ('00000000-0000-0000-0000-0000000000b0', true), ('00000000-0000-0000-0000-0000000000c0', false);
insert into public.conversations values ('00000000-0000-0000-0000-000000000c01');
-- Before 0235 the true position lives in last_read_at, for the hider too.
insert into public.conversation_members (conversation_id, user_id, last_read_at) values
  ('00000000-0000-0000-0000-000000000c01','00000000-0000-0000-0000-00000000000a', now() - interval '1 hour'),
  ('00000000-0000-0000-0000-000000000c01','00000000-0000-0000-0000-0000000000b0', now() - interval '1 hour'),
  ('00000000-0000-0000-0000-000000000c01','00000000-0000-0000-0000-0000000000c0', now() - interval '1 hour');
-- One message from s, older than everyone's position: read by all.
insert into public.messages (conversation_id, sender_id, created_at) values
  ('00000000-0000-0000-0000-000000000c01','00000000-0000-0000-0000-0000000000c0', now() - interval '2 hours');
