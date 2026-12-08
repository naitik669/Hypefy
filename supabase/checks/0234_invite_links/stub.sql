-- A stand-in for the parts of the live schema 0234 touches. DROPS the public
-- and auth schemas: never point this at a real project.
drop schema if exists public cascade; drop schema if exists auth cascade;
create schema public; create schema auth;
do $$ begin create role anon; exception when others then null; end $$;
do $$ begin create role authenticated; exception when others then null; end $$;
grant usage on schema public, auth to anon, authenticated;
-- As on Supabase: new tables are granted to the API roles by default, so a
-- table is closed only if the migration closes it.
alter default privileges in schema public grant all on tables to anon, authenticated;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant execute on function auth.uid() to anon, authenticated;
create table public.profiles (id uuid primary key, username text, display_name text, avatar_url text, avatar_hue int,
  is_admin boolean not null default false, referred_by uuid, created_at timestamptz not null default now());
create table public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, actor_id uuid, type text, target_type text, target_id uuid, body text);
create table public.waitlist (id uuid primary key default gen_random_uuid(), email text, created_at timestamptz not null default now());
grant select on public.profiles to authenticated;
create function public.is_admin() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from public.profiles where id = (select auth.uid())), false) $$;
-- claim_referral exactly as live.
create function public.claim_referral(p_ref_username text) returns boolean language plpgsql security definer set search_path = public as $$
declare v_me uuid := (select auth.uid()); v_ref uuid;
begin
  if v_me is null or coalesce(trim(p_ref_username), '') = '' then return false; end if;
  select id into v_ref from public.profiles where username = lower(trim(p_ref_username));
  if v_ref is null or v_ref = v_me then return false; end if;
  update public.profiles set referred_by = v_ref where id = v_me and referred_by is null and created_at > now() - interval '7 days';
  if not found then return false; end if;
  insert into public.notifications (user_id, actor_id, type, target_type, target_id, body)
  values (v_ref, v_me, 'referral_joined', 'profile', v_me, 'joined Hypefy from your invite');
  return true;
end; $$;
