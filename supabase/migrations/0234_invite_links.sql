-- 0234 — invite links that open the gate, and invites for the waitlist.
--
-- Run by hand in the SQL editor. Idempotent.
--
-- Until now an invite was a profile link with ?ref=: it opened the profile,
-- then the friend met the one shared invite code at sign-up, and no referral
-- was ever credited (referred_by was empty on all 28 accounts, 8 Dec 2026).
-- Now each member has one link that lets up to five people in, and staff can
-- make a one-use link for each person on the waitlist.
--
-- A code is only ever checked here, by invite_is_open: the gate never trusts
-- a username, so knowing someone's handle gets nobody in.
--
-- What counts against the five is a SIGN-UP (claim_invite), not a visit: a
-- link opened and never used costs nothing. The trade-off, accepted for a
-- closed beta: while a link has uses left, everyone who opens it passes the
-- gate, so a link posted publicly could let more than five sign up before
-- the claims catch up. The owner and staff can see every claim.

begin;

create table if not exists public.invite_links (
  code        text primary key,
  -- The member it belongs to. Null for a staff invite made for the waitlist.
  owner_id    uuid references public.profiles(id) on delete cascade,
  waitlist_id uuid references public.waitlist(id) on delete set null,
  max_uses    int  not null check (max_uses between 1 and 50),
  uses        int  not null default 0 check (uses >= 0),
  created_at  timestamptz not null default now(),
  revoked_at  timestamptz,
  constraint invite_links_code_shape check (code ~ '^[a-z0-9]{12}$'),
  constraint invite_links_one_kind check ((owner_id is null) <> (waitlist_id is null))
);
create unique index if not exists invite_links_one_per_member on public.invite_links (owner_id) where owner_id is not null;
create unique index if not exists invite_links_one_per_waitlister on public.invite_links (waitlist_id) where waitlist_id is not null;

create table if not exists public.invite_claims (
  code       text not null references public.invite_links(code) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id)
);

-- Only the functions below touch these tables.
alter table public.invite_links enable row level security;
alter table public.invite_claims enable row level security;
revoke all on public.invite_links, public.invite_claims from anon, authenticated;

alter table public.waitlist add column if not exists invited_at timestamptz;

-- Twelve lower-case hex characters: 48 bits from gen_random_uuid, which is
-- core Postgres (pgcrypto lives in the extensions schema, off this path).
-- Guessing is also limited per address by the /i/ route.
create or replace function public.new_invite_code()
returns text
language sql
volatile
set search_path = public
as $$
  select substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)
$$;
revoke all on function public.new_invite_code() from public, anon, authenticated;

-- Is this code worth letting someone past the gate with? Signed-out callers
-- ask this, so it says yes or no and nothing else: not whose it is.
create or replace function public.invite_is_open(p_code text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.invite_links
     where code = lower(trim(p_code))
       and revoked_at is null
       and uses < max_uses
  )
$$;
revoke all on function public.invite_is_open(text) from public;
grant execute on function public.invite_is_open(text) to anon, authenticated;

-- Your own link, made the first time you ask, with who has joined from it.
create or replace function public.my_invite()
returns table (code text, max_uses int, uses int, joined jsonb)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := (select auth.uid());
begin
  if v_me is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  insert into public.invite_links (code, owner_id, max_uses)
  values (public.new_invite_code(), v_me, 5)
  on conflict do nothing;

  return query
  select l.code, l.max_uses, l.uses,
         coalesce((
           select jsonb_agg(jsonb_build_object(
                    'username', p.username,
                    'display_name', p.display_name,
                    'avatar_url', p.avatar_url,
                    'avatar_hue', p.avatar_hue
                  ) order by c.created_at desc)
             from public.invite_claims c
             join public.profiles p on p.id = c.user_id
            where c.code = l.code
         ), '[]'::jsonb)
    from public.invite_links l
   where l.owner_id = v_me;
end;
$$;
revoke all on function public.my_invite() from public, anon;
grant execute on function public.my_invite() to authenticated;

-- Called once a new account exists. Counts the sign-up against the link,
-- credits the member who shared it (through claim_referral, which already
-- notifies them), and marks a waitlister as joined. Quietly false for
-- anything that does not qualify: an old account, a used-up or revoked
-- link, your own link, a second claim.
create or replace function public.claim_invite(p_code text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := (select auth.uid());
  v_link public.invite_links%rowtype;
  v_owner_name text;
begin
  if v_me is null or coalesce(trim(p_code), '') = '' then
    return false;
  end if;

  select * into v_link from public.invite_links
   where code = lower(trim(p_code))
   for update;
  if not found or v_link.revoked_at is not null or v_link.uses >= v_link.max_uses then
    return false;
  end if;
  if v_link.owner_id = v_me then
    return false;
  end if;
  if not exists (select 1 from public.profiles where id = v_me and created_at > now() - interval '7 days') then
    return false;
  end if;

  insert into public.invite_claims (code, user_id) values (v_link.code, v_me)
  on conflict (user_id) do nothing;
  if not found then
    return false;
  end if;

  update public.invite_links set uses = uses + 1 where code = v_link.code;

  if v_link.owner_id is not null then
    select username into v_owner_name from public.profiles where id = v_link.owner_id;
    if v_owner_name is not null then
      perform public.claim_referral(v_owner_name);
    end if;
  end if;

  return true;
end;
$$;
revoke all on function public.claim_invite(text) from public, anon;
grant execute on function public.claim_invite(text) to authenticated;

-- Staff: the waitlist, newest first, with where each person has got to.
create or replace function public.admin_waitlist()
returns table (id uuid, email text, created_at timestamptz, invited_at timestamptz, joined boolean)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return query
  select w.id, w.email, w.created_at, w.invited_at,
         exists (select 1 from public.invite_links l join public.invite_claims c on c.code = l.code
                  where l.waitlist_id = w.id)
    from public.waitlist w
   order by w.created_at desc;
end;
$$;
revoke all on function public.admin_waitlist() from public, anon;
grant execute on function public.admin_waitlist() to authenticated;

-- Staff: a one-use link for one person on the waitlist. Asking again gives
-- back the same link rather than making a second.
create or replace function public.admin_invite_waitlister(p_waitlist_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
begin
  if not public.is_admin() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if not exists (select 1 from public.waitlist where id = p_waitlist_id) then
    raise exception 'No such person on the waitlist';
  end if;

  insert into public.invite_links (code, waitlist_id, max_uses)
  values (public.new_invite_code(), p_waitlist_id, 1)
  on conflict do nothing;

  select code into v_code from public.invite_links where waitlist_id = p_waitlist_id;
  update public.waitlist set invited_at = coalesce(invited_at, now()) where id = p_waitlist_id;
  return v_code;
end;
$$;
revoke all on function public.admin_invite_waitlister(uuid) from public, anon;
grant execute on function public.admin_invite_waitlister(uuid) to authenticated;

commit;
