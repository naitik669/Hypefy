-- ─────────────────────────────────────────────────────────────────────
-- What a session has proved since it began.
--
-- Two things the auth server's token cannot say:
--
-- 1. "I used a backup code." A code could only turn two-step off, because
--    nothing here can mint a token that says a second step was given. It can
--    be written down instead: second_factor_ok reads it, so a code now lets
--    its session in and two-step stays on.
--
-- 2. "It's still me." Confirm it's you signs in again, which made a second
--    session in the same browser: that browser was listed twice and its owner
--    was told of a new sign-in. Now the second session says so about the
--    first one, and ends.
--
-- A row lives as long as its session.
-- ─────────────────────────────────────────────────────────────────────

create table if not exists public.session_proofs (
  session_id   uuid primary key references auth.sessions(id) on delete cascade,
  user_id      uuid not null references auth.users(id) on delete cascade,
  confirmed_at timestamptz,
  backup_at    timestamptz
);
create index if not exists session_proofs_user_idx on public.session_proofs (user_id);
alter table public.session_proofs enable row level security;
revoke all on table public.session_proofs from anon, authenticated;

-- ── 1. Backup codes ──────────────────────────────────────────────────
-- 0243's question, with one more way to answer it.
create or replace function public.second_factor_ok()
returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when auth.uid() is null then true
    when exists (
      select 1 from public.session_proofs p
       where p.session_id::text = auth.jwt() ->> 'session_id'
         and p.user_id = auth.uid()
         and p.backup_at is not null
    ) then true
    when exists (
      select 1 from public.email_second_step e
       where e.user_id = auth.uid() and e.on_since is not null
    ) then
      public.inbox_proven()
      or (
        coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
        and exists (
          select 1
            from auth.sessions s
            join auth.mfa_factors f on f.id = s.factor_id and f.user_id = s.user_id
            join public.email_second_step e on e.user_id = s.user_id
           where s.id::text = auth.jwt() ->> 'session_id'
             and s.user_id = auth.uid()
             and f.status = 'verified'
             and f.id = any (e.authenticators)
        )
      )
    else
      coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
      or not exists (
        select 1 from auth.mfa_factors f
         where f.user_id = auth.uid() and f.status = 'verified'
      )
  end;
$$;

-- The doors for a session that owes a code gain the one that spends a backup
-- code, and the question itself, so that asking it is answered and not refused.
create or replace function public.check_second_factor()
returns void
language plpgsql stable set search_path = '' as $$
begin
  if public.second_factor_ok() then return; end if;

  if current_setting('request.path', true)
     ~ '^(/rest/v1)?/rpc/(verify_mfa_recovery_code|pass_with_backup_code|second_factor_ok|invite_is_open|finish_email_step)$' then
    return;
  end if;

  raise sqlstate 'PT403' using
    message = 'Enter your two-factor code to continue.',
    detail = 'mfa_required';
end $$;

-- Spend a code for this session. verify_mfa_recovery_code keeps its limit on
-- guesses and marks the code used.
create or replace function public.pass_with_backup_code(p_code text)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_sid uuid := nullif(auth.jwt() ->> 'session_id', '')::uuid;
  v_left int;
begin
  if v_uid is null or v_sid is null then raise exception 'Not authenticated'; end if;
  if not public.verify_mfa_recovery_code(p_code) then return false; end if;

  insert into public.session_proofs (session_id, user_id, backup_at) values (v_sid, v_uid, now())
  on conflict (session_id) do update set backup_at = now();

  select count(*) into v_left from public.mfa_recovery_codes where user_id = v_uid and used_at is null;
  insert into public.notifications (user_id, actor_id, type, target_type, target_id, body)
  values (v_uid, null, 'security_alert', null, null, 'A backup code was used. ' || v_left || ' left');
  return true;
end $$;
revoke all on function public.pass_with_backup_code(text) from public, anon;
grant execute on function public.pass_with_backup_code(text) to authenticated;

-- The auth server lets only an aal2 session remove an authenticator, and a
-- backup code is what someone has when they can't be one. So this takes a
-- code spent in the last ten minutes, by this session, and nothing less.
create or replace function public.remove_authenticator(p_factor uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.session_proofs p
     where p.session_id::text = auth.jwt() ->> 'session_id'
       and p.user_id = auth.uid()
       and p.backup_at > now() - interval '10 minutes'
  ) then raise exception 'Use a backup code first'; end if;
  delete from auth.mfa_factors where id = p_factor and user_id = auth.uid();
end $$;
revoke all on function public.remove_authenticator(uuid) from public, anon;
grant execute on function public.remove_authenticator(uuid) to authenticated;

-- ── 2. Confirm it's you ──────────────────────────────────────────────
-- Called by the session a password or an emailed code has just started,
-- about the one the browser is using. It ends itself, so there is nothing
-- left to list. Holding the older session is not enough to call it: that one
-- did not start just now.
create or replace function public.confirm_session(p_session uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_sid uuid := nullif(auth.jwt() ->> 'session_id', '')::uuid;
begin
  if v_uid is null or not exists (
    select 1 from auth.sessions s
     where s.id = v_sid and s.user_id = v_uid and s.created_at > now() - interval '2 minutes'
  ) then raise exception 'Not authenticated'; end if;

  insert into public.session_proofs (session_id, user_id, confirmed_at)
  select s.id, s.user_id, now() from auth.sessions s
   where s.id = p_session and s.user_id = v_uid and s.id <> v_sid
  on conflict (session_id) do update set confirmed_at = now();
  if not found then raise exception 'Not signed in'; end if;

  delete from auth.sessions where id = v_sid;
end $$;
revoke all on function public.confirm_session(uuid) from public, anon;
grant execute on function public.confirm_session(uuid) to authenticated;

-- 0115's question, now also answered by the two proofs above. Definer, to
-- read them.
create or replace function public.recently_authenticated(p_seconds int default 300)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
      from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) e
     where e ->> 'method' in ('password', 'totp', 'oauth', 'otp')
       and (e ->> 'timestamp') ~ '^[0-9]+$'
       and (e ->> 'timestamp')::bigint > extract(epoch from now()) - p_seconds
  ) or exists (
    select 1 from public.session_proofs p
     where p.session_id::text = auth.jwt() ->> 'session_id'
       and p.user_id = auth.uid()
       and greatest(p.confirmed_at, p.backup_at) > now() - make_interval(secs => p_seconds)
  );
$$;

-- ── Turning email codes on, in the browser that asked ────────────────
-- That one does move to the session the code started, because the database
-- wants the inbox proved. It is the same browser, so the new session takes
-- the old one's name and push, and the old one goes without an alert.
-- Only the session that asked can be taken over: a stranger's sign-in must
-- not be able to replace a device quietly.
alter table public.email_second_step add column if not exists started_by uuid;

create or replace function public.start_email_step()
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_sid uuid := nullif(auth.jwt() ->> 'session_id', '')::uuid;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  insert into public.email_second_step (user_id, started_by) values (auth.uid(), v_sid)
  on conflict (user_id) do update set started_at = now(), started_by = v_sid
   where email_second_step.on_since is null;

  -- Two-step is off altogether, so a backup code spent back when it was on
  -- must not let that session past the new one.
  if not exists (select 1 from public.email_second_step e where e.user_id = auth.uid() and e.on_since is not null)
     and not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified') then
    update public.session_proofs set backup_at = null where user_id = auth.uid();
  end if;
end $$;

create or replace function public.take_over_session()
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_sid uuid := nullif(auth.jwt() ->> 'session_id', '')::uuid;
  v_old uuid;
begin
  if v_uid is null or v_sid is null or not public.inbox_proven() then raise exception 'Not authenticated'; end if;
  update public.email_second_step e set started_by = null
    from (select user_id, started_by from public.email_second_step where user_id = v_uid) was
   where e.user_id = was.user_id
     and e.on_since > now() - interval '5 minutes'
     and was.started_by <> v_sid
  returning was.started_by into v_old;
  if v_old is null then return; end if;

  delete from public.auth_sessions_seen where user_id = v_uid and session_id = v_sid;
  update public.auth_sessions_seen set session_id = v_sid where user_id = v_uid and session_id = v_old;
  update public.push_devices set session_id = v_sid where user_id = v_uid and session_id = v_old;
  update public.push_subscriptions set session_id = v_sid where user_id = v_uid and session_id = v_old;
  delete from auth.sessions where id = v_old and user_id = v_uid;
end $$;
revoke all on function public.take_over_session() from public, anon;
grant execute on function public.take_over_session() to authenticated;
