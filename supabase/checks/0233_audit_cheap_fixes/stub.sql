-- A stand-in for the parts of the live schema 0233 touches. DROPS the
-- public, auth and cron schemas: never point this at a real project.
drop schema if exists public cascade; drop schema if exists auth cascade; drop schema if exists cron cascade;
create schema public; create schema auth; create schema cron;
do $$ begin create role anon; exception when others then null; end $$;
do $$ begin create role authenticated; exception when others then null; end $$;
grant usage on schema public, auth to anon, authenticated;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant execute on function auth.uid() to anon, authenticated;

create table cron.job (jobid bigserial primary key, jobname text);
create function cron.unschedule(p bigint) returns boolean language sql as $$ delete from cron.job where jobid = p returning true $$;
insert into cron.job (jobname) values ('deliver-countdown-reminders'), ('publish-scheduled-posts');

create table public.profiles (
  id uuid primary key, username text, is_admin boolean not null default false,
  mention_privacy text not null default 'everyone', suspended_at timestamptz, suspended_until timestamptz,
  display_name text, avatar_hue int, avatar_url text, bio text, profile_tags text[], interests text[],
  is_verified boolean default false, profile_completed boolean default true, last_seen_at timestamptz);
create table public.follows (follower_id uuid, following_id uuid);
create table public.blocked_users (blocker_id uuid, blocked_id uuid);
create table public.posts (id uuid primary key, user_id uuid);
create table public.shots (id uuid primary key, user_id uuid);
create table public.comments (id uuid primary key default gen_random_uuid(), post_id uuid, shot_id uuid, parent_id uuid, user_id uuid, body text);
create table public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, actor_id uuid, type text, target_type text, target_id uuid, body text);
create table public.reports (id uuid primary key default gen_random_uuid(), reporter_id uuid, target_type text, target_id uuid);
create table public.message_reports (id uuid primary key default gen_random_uuid(), reporter_id uuid, message_id uuid);
create table public.showcases (id uuid primary key default gen_random_uuid(), user_id uuid, title text, cover_url text, position int, color text, emoji text,
  created_at timestamptz default now(), updated_at timestamptz default now(), removed_at timestamptz, removed_by uuid, removal_reason text);
create table public.showcase_items (id uuid primary key default gen_random_uuid(), showcase_id uuid, kind text, show_id uuid, shot_id uuid, media_url text, poster_url text,
  caption text, position int, created_at timestamptz default now(), removed_at timestamptz, removed_by uuid, removal_reason text);
-- What live grants today: table-wide, the hole 0233 closes.
grant select, insert, update on public.showcases, public.showcase_items to authenticated;
alter table public.showcases enable row level security;
create policy own on public.showcases for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
alter table public.showcase_items enable row level security;
create policy own on public.showcase_items for all to authenticated using (true) with check (true);

create function public.mention_allowed(p_target uuid, p_actor uuid) returns boolean language sql stable as $$
  select case (select mention_privacy from public.profiles where id = p_target)
    when 'nobody' then false
    when 'following' then exists (select 1 from public.follows f where f.follower_id = p_target and f.following_id = p_actor)
    else true end $$;
create function public.is_suspended(p_user uuid default null) returns boolean language sql stable as $$
  select exists (select 1 from public.profiles where id = coalesce(p_user, auth.uid())
    and suspended_at is not null and (suspended_until is null or suspended_until > now())) $$;
