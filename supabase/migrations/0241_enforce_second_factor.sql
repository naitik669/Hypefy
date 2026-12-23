-- ─────────────────────────────────────────────────────────────────────
-- Two-factor, held by the database.
--
-- Until now it was held by screens: the site's middleware and the phone's
-- launch router both send a password-only (aal1) session to the code screen.
-- Neither is a boundary. Somebody with the password and no code could take
-- the token GoTrue gave them and call the API directly: on 22 Dec 2026, 0 of
-- 152 policies looked at `aal`, and neither did any of the 226 security
-- definer functions a signed-in caller can run.
--
-- Only accounts that turned two-factor on are affected. An account without a
-- verified factor passes, whatever its token says. (0 accounts had one on
-- 23 Dec 2026, so nobody is locked out by applying this.)
--
-- Three doors reach this data, and each needs its own lock:
--
--   REST and RPC  a function PostgREST runs before every request. A policy
--                 could not do this: security definer functions skip RLS.
--   Realtime      does not go through PostgREST. It reads through RLS, so
--                 the tables it publishes get a restrictive policy.
--   Storage       the same, on storage.objects.
--
-- A table added to the supabase_realtime publication later needs the same
-- policy. tests/second-factor-db.test.ts fails if one is missed.
--
-- TO SWITCH IT ALL OFF (one statement, takes effect at once):
--   create or replace function public.second_factor_ok() returns boolean
--   language sql stable security definer set search_path = '' as 'select true';
-- ─────────────────────────────────────────────────────────────────────

-- Has this request shown everything its account asks for?
--
-- Security definer because a signed-in caller cannot read auth.mfa_factors.
-- It takes no argument, so it can only answer about the caller. The factor is
-- read live rather than from the token: one turned on a minute ago counts for
-- tokens issued before it, and one removed by a recovery code stops counting.
create or replace function public.second_factor_ok()
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
      or auth.uid() is null
      or not exists (
        select 1 from auth.mfa_factors f
        where f.user_id = auth.uid() and f.status = 'verified'
      );
$$;

revoke all on function public.second_factor_ok() from public;
grant execute on function public.second_factor_ok() to anon, authenticated, service_role;

-- Runs before every PostgREST request, as the request's own role.
create or replace function public.check_second_factor()
returns void
language plpgsql stable set search_path = '' as $$
begin
  if public.second_factor_ok() then return; end if;

  -- What someone still owing a code must be able to call:
  --   verify_mfa_recovery_code  is how they get in without their phone. It
  --                             limits its own tries.
  --   invite_is_open            answers anyone signed out as well.
  if current_setting('request.path', true)
     ~ '^(/rest/v1)?/rpc/(verify_mfa_recovery_code|invite_is_open)$' then
    return;
  end if;

  -- PostgREST answers PT403 as a 403. The clients look for this detail.
  raise sqlstate 'PT403' using
    message = 'Enter your two-factor code to continue.',
    detail = 'mfa_required';
end $$;

revoke all on function public.check_second_factor() from public;
grant execute on function public.check_second_factor() to anon, authenticated, service_role;

-- The tables Realtime publishes. Wrapped in a select so it runs once per
-- statement, not once per row.
create policy second_factor on public.notifications
  as restrictive for all to authenticated using ((select public.second_factor_ok()));
create policy second_factor on public.conversation_members
  as restrictive for all to authenticated using ((select public.second_factor_ok()));
create policy second_factor on public.messages
  as restrictive for all to authenticated using ((select public.second_factor_ok()));
create policy second_factor on public.message_reactions
  as restrictive for all to authenticated using ((select public.second_factor_ok()));
create policy second_factor on public.call_sessions
  as restrictive for all to authenticated using ((select public.second_factor_ok()));

create policy second_factor on storage.objects
  as restrictive for all to authenticated using ((select public.second_factor_ok()));

-- Last, so the function it names already exists: PostgREST fails every
-- request if this points at nothing.
alter role authenticator set pgrst.db_pre_request = 'public.check_second_factor';
notify pgrst, 'reload config';
