-- 0236 — invite codes you can say out loud, and what an invite link shows.
--
-- Naitik picked the boarding-pass ticket (9 Dec 2026): a short code like
-- 7Q2-KXV, typed on the invite wall or opened as a link, and a link preview
-- that shows who sent it.
--
-- Codes become six characters from 2-9 and A-Z without I and O (32
-- symbols, about a billion codes), read without dashes or case. Links made
-- under 0234 (twelve hex characters) keep working once used; one never used
-- is given a short code here, so its owner's ticket shows the new kind.
--
-- invite_preview is what the invite page and its link preview read: whose
-- invite it is and whether it still opens. Signed-out callers may ask it,
-- because a chat app fetches the preview signed out; the app limits how
-- often one address may ask.
--
-- Run by hand in the SQL editor, after 0234. Idempotent.

begin;

-- Any spelling a person might type: dashes, spaces, lower case.
create or replace function public.invite_code_norm(p_code text)
returns text
language sql
immutable
set search_path = public
as $$
  select case when x ~ '^[0-9A-Fa-f]{12}$' then lower(x) else upper(x) end
    from (select regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g') as x) s
$$;
grant execute on function public.invite_code_norm(text) to anon, authenticated;

-- Six characters from the first six bytes of a v4 UUID (all random bits);
-- 256 is a multiple of 32, so every symbol is equally likely.
create or replace function public.new_invite_code()
returns text
language sql
volatile
set search_path = public
as $$
  select string_agg(substr('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', get_byte(u.b, i) % 32 + 1, 1), '' order by i)
    from (select uuid_send(gen_random_uuid()) as b) u, generate_series(0, 5) i
$$;
revoke all on function public.new_invite_code() from public, anon, authenticated;

alter table public.invite_links drop constraint if exists invite_links_code_shape;
alter table public.invite_links add constraint invite_links_code_shape
  check (code ~ '^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$' or code ~ '^[a-z0-9]{12}$');

-- The link for a member or a waitlister, made once. A short code can collide,
-- so a clash is tried again with a fresh one.
create or replace function public.make_invite_link(p_owner uuid, p_waitlist uuid, p_max int)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
  v_tries int := 0;
begin
  loop
    select code into v_code from public.invite_links
     where (p_owner is not null and owner_id = p_owner)
        or (p_waitlist is not null and waitlist_id = p_waitlist);
    if found then
      return v_code;
    end if;
    begin
      insert into public.invite_links (code, owner_id, waitlist_id, max_uses)
      values (public.new_invite_code(), p_owner, p_waitlist, p_max)
      returning code into v_code;
      return v_code;
    exception when unique_violation then
      v_tries := v_tries + 1;
      if v_tries > 8 then
        raise;
      end if;
    end;
  end loop;
end;
$$;
revoke all on function public.make_invite_link(uuid, uuid, int) from public, anon, authenticated;

-- 0234 links nobody has used yet get a short code. A used one keeps its
-- code: its claims point at it.
update public.invite_links
   set code = public.new_invite_code()
 where code ~ '^[a-z0-9]{12}$' and uses = 0
   and not exists (select 1 from public.invite_claims c where c.code = invite_links.code);

create or replace function public.invite_is_open(p_code text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.invite_links
     where code = public.invite_code_norm(p_code)
       and revoked_at is null
       and uses < max_uses
  )
$$;
revoke all on function public.invite_is_open(text) from public;
grant execute on function public.invite_is_open(text) to anon, authenticated;

-- What /i/<code> and its preview show. Nothing for a code that does not
-- exist; for a waitlist invite, no person.
create or replace function public.invite_preview(p_code text)
returns table (code text, open boolean, kind text, display_name text, username text,
               avatar_url text, avatar_hue int, uses int, max_uses int)
language sql
stable
security definer
set search_path = public
as $$
  select l.code,
         (l.revoked_at is null and l.uses < l.max_uses),
         case when l.owner_id is null then 'waitlist' else 'member' end,
         p.display_name, p.username, p.avatar_url, p.avatar_hue,
         l.uses, l.max_uses
    from public.invite_links l
    left join public.profiles p on p.id = l.owner_id
   where l.code = public.invite_code_norm(p_code)
$$;
revoke all on function public.invite_preview(text) from public;
grant execute on function public.invite_preview(text) to anon, authenticated;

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

  perform public.make_invite_link(v_me, null, 5);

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
   where code = public.invite_code_norm(p_code)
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

  v_code := public.make_invite_link(null, p_waitlist_id, 1);
  update public.waitlist set invited_at = coalesce(invited_at, now()) where id = p_waitlist_id;
  return v_code;
end;
$$;
revoke all on function public.admin_invite_waitlister(uuid) from public, anon;
grant execute on function public.admin_invite_waitlister(uuid) to authenticated;

commit;
