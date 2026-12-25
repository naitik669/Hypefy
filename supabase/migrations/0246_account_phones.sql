-- ─────────────────────────────────────────────────────────────────────
-- Phone numbers on accounts (phone login plan, step 3).
--
-- auth.users.phone is unique, and one number may hold several accounts here,
-- so numbers live in a table of their own. No client can read or write it:
-- the site's server does, and a person can ask for their own number.
--
-- A number is stored only once a code sent to it has been typed back. While
-- a code is out, what is kept is a keyed hash of the account, the number and
-- the code together, so an attempt nobody finishes leaves no number behind.
--
-- Everything here is new: nothing existing is changed.
-- ─────────────────────────────────────────────────────────────────────

create table if not exists public.account_phones (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  phone       text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  verified_at timestamptz not null default now()
);
create index if not exists account_phones_phone_idx on public.account_phones (phone);
alter table public.account_phones enable row level security;
revoke all on table public.account_phones from public, anon, authenticated;

create table if not exists public.phone_codes (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  code_hash  text not null,
  expires_at timestamptz not null,
  tries      int not null default 0
);
alter table public.phone_codes enable row level security;
revoke all on table public.phone_codes from public, anon, authenticated;

-- A new code replaces the last one, and its tries.
create or replace function public.start_phone_code(p_user uuid, p_hash text)
returns void
language sql security definer set search_path = '' as $$
  insert into public.phone_codes (user_id, code_hash, expires_at)
  values (p_user, p_hash, now() + interval '10 minutes')
  on conflict (user_id) do update
     set code_hash = excluded.code_hash, expires_at = excluded.expires_at, tries = 0;
$$;
revoke all on function public.start_phone_code(uuid, text) from public, anon, authenticated;
grant execute on function public.start_phone_code(uuid, text) to service_role;

-- 'ok', 'wrong', 'expired' (or never sent), 'spent' (five wrong tries) or
-- 'full' (five other accounts already use the number). An answer rather than
-- an exception, because raising would undo the count of wrong tries. 'full'
-- is only ever said to somebody holding the right code.
create or replace function public.finish_phone_code(p_user uuid, p_phone text, p_hash text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_code public.phone_codes;
  v_old  text;
begin
  select * into v_code from public.phone_codes where user_id = p_user for update;
  if not found or v_code.expires_at <= now() then return 'expired'; end if;
  if v_code.tries >= 5 then return 'spent'; end if;
  if v_code.code_hash <> p_hash then
    update public.phone_codes set tries = tries + 1 where user_id = p_user;
    return 'wrong';
  end if;
  delete from public.phone_codes where user_id = p_user;

  -- Two accounts finishing at once must not both become the fifth.
  perform pg_advisory_xact_lock(hashtextextended('account_phones:' || p_phone, 0));
  if (select count(*) from public.account_phones a where a.phone = p_phone and a.user_id <> p_user) >= 5 then
    return 'full';
  end if;

  select a.phone into v_old from public.account_phones a where a.user_id = p_user;
  insert into public.account_phones (user_id, phone) values (p_user, p_phone)
  on conflict (user_id) do update set phone = excluded.phone, verified_at = now();

  if v_old is distinct from p_phone then
    insert into public.notifications (user_id, actor_id, type, target_type, target_id, body)
    values (p_user, null, 'security_alert', null, null,
            case when v_old is null then 'A phone number was added to your account'
                 else 'Your phone number was changed' end);
  end if;
  return 'ok';
end $$;
revoke all on function public.finish_phone_code(uuid, text, text) from public, anon, authenticated;
grant execute on function public.finish_phone_code(uuid, text, text) to service_role;

create or replace function public.remove_account_phone(p_user uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.phone_codes where user_id = p_user;
  delete from public.account_phones where user_id = p_user;
  if not found then return; end if;
  insert into public.notifications (user_id, actor_id, type, target_type, target_id, body)
  values (p_user, null, 'security_alert', null, null, 'Your phone number was removed');
end $$;
revoke all on function public.remove_account_phone(uuid) from public, anon, authenticated;
grant execute on function public.remove_account_phone(uuid) to service_role;

-- Your own number: for Settings, and for "Download your data".
create or replace function public.my_phone()
returns text
language sql stable security definer set search_path = '' as $$
  select a.phone from public.account_phones a where a.user_id = auth.uid();
$$;
revoke all on function public.my_phone() from public, anon;
grant execute on function public.my_phone() to authenticated;
