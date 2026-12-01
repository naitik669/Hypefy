-- A stand-in for the parts of the live schema 0226 touches: profiles with
-- is_admin, is_admin(), and the rate limiter from 0026, with auth.uid()
-- read from a setting so each check can act as a different person.
-- DROPS the public and auth schemas.

drop schema if exists public cascade; drop schema if exists auth cascade;
create schema public; create schema auth;
do $$ begin create role anon; exception when others then null; end $$;
do $$ begin create role authenticated; exception when others then null; end $$;
grant usage on schema public, auth to anon, authenticated;
-- As on Supabase: every new table in public is granted to anon and
-- authenticated by default, so a migration has to revoke, not just omit.
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant execute on function auth.uid() to anon, authenticated;
create table public.profiles (id uuid primary key references auth.users(id) on delete cascade, username text, display_name text, avatar_url text, is_admin boolean not null default false);
grant select on public.profiles to anon, authenticated;
-- is_admin() exactly as live.
create function public.is_admin() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from public.profiles where id = (select auth.uid())), false); $$;
grant execute on function public.is_admin() to anon, authenticated;
-- rate_events / rate_limit exactly as 0026.
create table public.rate_events (id bigint generated always as identity primary key, user_id uuid not null, action text not null, created_at timestamptz not null default now());
alter table public.rate_events enable row level security;
create or replace function public.rate_limit(p_action text, p_limit int, p_window interval)
returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := (select auth.uid()); v_count int;
begin
  if v_uid is null then return; end if;
  select count(*) into v_count from public.rate_events
    where user_id = v_uid and action = p_action and created_at > now() - p_window;
  if v_count >= p_limit then
    raise exception 'Rate limit exceeded for %, please slow down.', p_action using errcode = 'check_violation';
  end if;
  insert into public.rate_events (user_id, action) values (v_uid, p_action);
end $$;
revoke all on function public.rate_limit(text, int, interval) from anon, authenticated;
-- people: a and b are members, z is an admin
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'),('00000000-0000-0000-0000-00000000000b'),('00000000-0000-0000-0000-00000000000f');
insert into public.profiles (id, username, display_name, is_admin) values
  ('00000000-0000-0000-0000-00000000000a','ua','User A',false),
  ('00000000-0000-0000-0000-00000000000b','ub','User B',false),
  ('00000000-0000-0000-0000-00000000000f','uz','Admin Z',true);
