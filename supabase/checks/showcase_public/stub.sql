-- A stand-in for the parts of the live schema 0068 touches: just enough
-- tables and helpers, with auth.uid() read from a setting so each check can
-- act as a different person (empty = signed out). DROPS the public and auth
-- schemas: never point this at a real project.

drop schema if exists public cascade; drop schema if exists auth cascade;
create schema public; create schema auth;
do $$ begin create role anon; exception when others then null; end $$;
do $$ begin create role authenticated; exception when others then null; end $$;
grant usage on schema public, auth to anon, authenticated;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant execute on function auth.uid() to anon, authenticated;
create table public.profiles (id uuid primary key, username text, is_private boolean);
create table public.follows (follower_id uuid, following_id uuid);
create table public.shows (id uuid primary key);
create table public.shots (id uuid primary key);
grant select on public.profiles, public.follows to anon, authenticated;
create function public.is_admin() returns boolean language sql stable as $$ select false $$;
create function public.set_updated_at() returns trigger language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
create function public.tg_block_suspended() returns trigger language plpgsql as $$ begin return new; end $$;
