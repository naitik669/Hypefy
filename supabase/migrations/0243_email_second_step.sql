-- ─────────────────────────────────────────────────────────────────────
-- Email codes as a second step.
--
-- How a session shows it gave one: the auth server says so. Typing an
-- emailed code starts a new session whose token lists "otp" among the ways
-- it was proved (the `amr` claim), and it keeps that for life. So with this
-- on, a session made with a password or with Google alone is refused, and one
-- made with a code from the inbox is let in. There is no list of our own to
-- forge or to fall out of step.
--
-- What it stops is a stolen password. It does not stop someone who can read
-- the inbox, and nothing by email can: they could already reset the password.
--
-- WHEN PHONE CODES ARRIVE: the auth server calls those "otp" too. Give them
-- their own check before letting anyone sign in with one, or a phone code
-- will count here as an email code.
--
-- The authenticator needs care. The auth server lets ANY session of an
-- account with no authenticator set one up, and calls that session aal2. So
-- a thief with the password could pass by enrolling their own. With email
-- codes on, aal2 therefore only counts for an authenticator this file has
-- been told about, by a session that had already passed.
--
-- TO SWITCH IT OFF for everyone: delete from public.email_second_step;
-- ─────────────────────────────────────────────────────────────────────

create table if not exists public.email_second_step (
  user_id        uuid primary key references auth.users(id) on delete cascade,
  -- Null while it is being turned on: asked for, no code typed yet.
  on_since       timestamptz,
  started_at     timestamptz not null default now(),
  -- The authenticators that count. See above.
  authenticators uuid[] not null default '{}'
);
alter table public.email_second_step enable row level security;
revoke all on table public.email_second_step from anon, authenticated;

-- Was this session started with something sent to the inbox?
create or replace function public.inbox_proven()
returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select 1 from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) m
     where m ->> 'method' in ('otp', 'magiclink', 'recovery')
  );
$$;
revoke all on function public.inbox_proven() from public;
grant execute on function public.inbox_proven() to anon, authenticated, service_role;

-- 0241's question, with the new way to answer it.
create or replace function public.second_factor_ok()
returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when auth.uid() is null then true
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

-- 0241's hook, with one more door for a session that still owes a code:
-- finish_email_step is called by the session the code itself started, which
-- on an account with an authenticator is only aal1. It asks for its own proof.
create or replace function public.check_second_factor()
returns void
language plpgsql stable set search_path = '' as $$
begin
  if public.second_factor_ok() then return; end if;

  if current_setting('request.path', true)
     ~ '^(/rest/v1)?/rpc/(verify_mfa_recovery_code|invite_is_open|finish_email_step)$' then
    return;
  end if;

  raise sqlstate 'PT403' using
    message = 'Enter your two-factor code to continue.',
    detail = 'mfa_required';
end $$;

-- The screens read whether it is on from the account itself (app_metadata,
-- which a person cannot write), so neither client needs a request to decide
-- where to send somebody. It is a copy: the table above is what counts.
create or replace function public.flag_email_step(p_user uuid, p_on boolean)
returns void
language sql security definer set search_path = '' as $$
  update auth.users
     set raw_app_meta_data = case when p_on
           then coalesce(raw_app_meta_data, '{}'::jsonb) || '{"email_step": true}'::jsonb
           else coalesce(raw_app_meta_data, '{}'::jsonb) - 'email_step' end
   where id = p_user;
$$;
revoke all on function public.flag_email_step(uuid, boolean) from public, anon, authenticated;

-- ── Turning it on, in two halves ─────────────────────────────────────
--
-- 1. The session in use says it wants to. It has passed whatever the account
--    asks for today, or the hook would have stopped it.
-- 2. A code is emailed and typed. That starts another session, and that one
--    calls finish_email_step, which proves the inbox can be read.
--
-- Neither half is enough: the inbox alone must not be able to put an email
-- code beside somebody's authenticator, and the session alone must not lock
-- its owner behind an address that receives nothing.
create or replace function public.start_email_step()
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  insert into public.email_second_step (user_id) values (auth.uid())
  on conflict (user_id) do update set started_at = now()
   where email_second_step.on_since is null;
end $$;
revoke all on function public.start_email_step() from public, anon;
grant execute on function public.start_email_step() to authenticated;

create or replace function public.finish_email_step()
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.inbox_proven() then raise exception 'Not authenticated'; end if;

  -- The authenticator already there was set up before today, by its owner.
  update public.email_second_step e
     set on_since = now(),
         authenticators = array(select f.id from auth.mfa_factors f
                                 where f.user_id = e.user_id and f.status = 'verified')
   where e.user_id = auth.uid()
     and e.on_since is null
     and e.started_at > now() - interval '15 minutes';
  if not found then raise exception 'Start again from Settings'; end if;

  perform public.flag_email_step(auth.uid(), true);
  insert into public.notifications (user_id, actor_id, type, target_type, target_id, body)
  values (auth.uid(), null, 'security_alert', null, null, 'Email codes were turned on for signing in');
end $$;
revoke all on function public.finish_email_step() from public, anon;
grant execute on function public.finish_email_step() to authenticated;

-- ── Turning it off ───────────────────────────────────────────────────
create or replace function public.stop_email_step()
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  -- The screens ask "Confirm it's you" first. This is the half that counts.
  if not public.recently_authenticated(600) then raise exception 'Confirm it is you first'; end if;

  delete from public.email_second_step where user_id = auth.uid();
  if not found then return; end if;
  perform public.flag_email_step(auth.uid(), false);

  -- Backup codes stand in for a second step, and there may be none left.
  if not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified') then
    delete from public.mfa_recovery_codes where user_id = auth.uid();
  end if;
  insert into public.notifications (user_id, actor_id, type, target_type, target_id, body)
  values (auth.uid(), null, 'security_alert', null, null, 'Email codes were turned off for signing in');
end $$;
revoke all on function public.stop_email_step() from public, anon;
grant execute on function public.stop_email_step() to authenticated;

create or replace function public.email_step_on()
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.email_second_step e where e.user_id = auth.uid() and e.on_since is not null);
$$;
revoke all on function public.email_step_on() from public, anon;
grant execute on function public.email_step_on() to authenticated;

-- ── The authenticators that count ────────────────────────────────────
-- Called right after one is set up. A session that owes a code never gets
-- here, so a thief's authenticator is never added.
create or replace function public.keep_authenticator(p_factor uuid)
returns void
language sql security definer set search_path = '' as $$
  update public.email_second_step e
     set authenticators = array_append(array_remove(e.authenticators, p_factor), p_factor)
   where e.user_id = auth.uid()
     and exists (select 1 from auth.mfa_factors f
                  where f.id = p_factor and f.user_id = e.user_id and f.status = 'verified');
$$;
revoke all on function public.keep_authenticator(uuid) from public, anon;
grant execute on function public.keep_authenticator(uuid) to authenticated;

-- One that was never added is not the owner's. Left alone it would still
-- stop them changing their password, because the auth server counts it.
create or replace function public.drop_unknown_authenticators()
returns void
language sql security definer set search_path = '' as $$
  delete from auth.mfa_factors f
   using public.email_second_step e
   where e.user_id = auth.uid() and e.on_since is not null
     and f.user_id = e.user_id and f.status = 'verified'
     and f.id <> all (e.authenticators);
$$;
revoke all on function public.drop_unknown_authenticators() from public, anon;
grant execute on function public.drop_unknown_authenticators() to authenticated;

-- ── A backup code turns everything off ───────────────────────────────
-- For /api/mfa/recover, after it has checked the code.
create or replace function public.clear_email_step(p_user uuid)
returns void
language sql security definer set search_path = '' as $$
  delete from public.email_second_step where user_id = p_user;
  select public.flag_email_step(p_user, false);
$$;
revoke all on function public.clear_email_step(uuid) from public, anon, authenticated;
grant execute on function public.clear_email_step(uuid) to service_role;

-- ── Quieter about a session nobody used ──────────────────────────────
-- 0242's function. The password session that waited for the code is ended
-- once the code has started its own, and that is not news: it never opened
-- the app. Only a session that did is worth an alert.
create or replace function public.end_my_session(p_session_id uuid)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_label text;
begin
  if v_uid is null then raise exception 'Not authenticated'; end if;
  if p_session_id::text = auth.jwt() ->> 'session_id' then return false; end if;

  delete from auth.sessions where id = p_session_id and user_id = v_uid;
  if not found then return false; end if;

  delete from public.push_devices where user_id = v_uid and session_id = p_session_id;
  delete from public.push_subscriptions where user_id = v_uid and session_id = p_session_id;

  select a.label into v_label from public.auth_sessions_seen a
   where a.user_id = v_uid and a.session_id = p_session_id;
  if found then
    -- Not log_security_alert: its hourly limit raises, which would undo the
    -- sign out above.
    insert into public.notifications (user_id, actor_id, type, target_type, target_id, body)
    values (v_uid, null, 'security_alert', null, null,
            'Signed out ' || coalesce(v_label, 'a device'));
  end if;
  return true;
end $$;
