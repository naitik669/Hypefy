-- ─────────────────────────────────────────────────────────────────────
-- Where you're signed in: the list, and a sign out for each line.
--
-- The names come from the clients, not from auth.sessions.user_agent. That
-- column holds whoever refreshed the session last, which for the website is
-- its own middleware: on 23 Dec 2026 live web sessions read "node".
--
-- Signing a device out deletes its row in auth.sessions, and its refresh
-- tokens go with it. The site asks the auth server on every page, so a
-- browser is out at once. An access token a phone already holds still reads
-- until it expires, an hour at most; the screens say so.
-- ─────────────────────────────────────────────────────────────────────

alter table public.auth_sessions_seen
  add column if not exists label text,
  add column if not exists last_seen timestamptz;

-- The name each session was announced with. record_login_session wrote both
-- rows in one transaction, so their times are equal to the microsecond.
update public.auth_sessions_seen s
   set label = left(substr(n.body, length('New sign-in from ') + 1), 60)
  from public.notifications n
 where n.user_id = s.user_id
   and n.type = 'security_alert'
   and n.created_at = s.first_seen
   and n.body like 'New sign-in from %'
   and s.label is null;

-- The phone app reports itself from now on and never did before. Without
-- this, every phone already signed in would be announced as a new sign-in.
insert into public.auth_sessions_seen (user_id, session_id)
select user_id, id from auth.sessions
on conflict (user_id, session_id) do nothing;

create or replace function public.record_login_session(
  p_session_id uuid,
  p_label text default null
)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := (select auth.uid());
  -- The session this request was made with. The argument is only for a token
  -- that carries none, so one session cannot rename another.
  v_sid uuid := coalesce(nullif(auth.jwt() ->> 'session_id', '')::uuid, p_session_id);
  v_label text := nullif(left(btrim(p_label), 60), '');
  v_inserted int := 0;
begin
  if v_uid is null or v_sid is null then return; end if;

  insert into public.auth_sessions_seen (user_id, session_id, label, last_seen)
  values (v_uid, v_sid, v_label, now())
  on conflict (user_id, session_id) do nothing;

  -- Nothing inserted means we have seen this session before, which is every
  -- call after the first: the alert must fire once per sign-in, not once
  -- per page render.
  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    -- Every page load lands here, so it writes at most once in five minutes.
    update public.auth_sessions_seen
       set last_seen = now(), label = coalesce(v_label, label)
     where user_id = v_uid and session_id = v_sid
       and (last_seen is null
            or last_seen < now() - interval '5 minutes'
            or label is distinct from coalesce(v_label, label));
    return;
  end if;

  insert into public.notifications (user_id, actor_id, type, target_type, target_id, body)
  values (
    v_uid, null, 'security_alert', null, null,
    coalesce('New sign-in from ' || v_label, 'New sign-in to your account')
  );
end $$;

revoke all on function public.record_login_session(uuid, text) from public, anon;
grant execute on function public.record_login_session(uuid, text) to authenticated;

-- ── Push, tied to the session that asked for it ──────────────────────
--
-- A push token outlives the session. Without this, a phone you signed out
-- from here would go on showing your messages on its lock screen.
alter table public.push_devices add column if not exists session_id uuid;
alter table public.push_subscriptions add column if not exists session_id uuid;

create or replace function public.stamp_push_session()
returns trigger
language plpgsql set search_path = '' as $$
begin
  -- Never the caller's own value. The service role has no session, and
  -- leaves what is there.
  new.session_id := coalesce(
    nullif(auth.jwt() ->> 'session_id', '')::uuid,
    case when tg_op = 'UPDATE' then old.session_id end
  );
  return new;
end $$;

drop trigger if exists stamp_push_session on public.push_devices;
create trigger stamp_push_session before insert or update on public.push_devices
  for each row execute function public.stamp_push_session();
drop trigger if exists stamp_push_session on public.push_subscriptions;
create trigger stamp_push_session before insert or update on public.push_subscriptions
  for each row execute function public.stamp_push_session();

-- ── The list ─────────────────────────────────────────────────────────
create or replace function public.list_my_sessions()
returns table (id uuid, label text, signed_in_at timestamptz, last_active timestamptz, is_current boolean)
language sql stable security definer set search_path = '' as $$
  select s.id, a.label, s.created_at,
         -- refreshed_at has no zone; the auth server writes it in UTC.
         greatest(s.created_at, s.refreshed_at at time zone 'UTC', a.last_seen),
         coalesce(s.id::text = auth.jwt() ->> 'session_id', false)
    from auth.sessions s
    left join public.auth_sessions_seen a on a.user_id = s.user_id and a.session_id = s.id
   where s.user_id = auth.uid()
     and (s.not_after is null or s.not_after > now())
   order by 5 desc, 4 desc;
$$;

revoke all on function public.list_my_sessions() from public, anon;
grant execute on function public.list_my_sessions() to authenticated;

-- ── Sign one out ─────────────────────────────────────────────────────
-- True when a session ended. Never the one asking: that is Log out, which
-- also clears what the device keeps.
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
  -- Not log_security_alert: its hourly limit raises, which would undo the
  -- sign out above.
  insert into public.notifications (user_id, actor_id, type, target_type, target_id, body)
  values (v_uid, null, 'security_alert', null, null,
          'Signed out ' || coalesce(v_label, 'a device'));
  return true;
end $$;

revoke all on function public.end_my_session(uuid) from public, anon;
grant execute on function public.end_my_session(uuid) to authenticated;

-- ── Sign out everywhere else ─────────────────────────────────────────
-- In place of the auth server's "others", which knows nothing about push.
create or replace function public.end_other_sessions()
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_sid uuid := nullif(auth.jwt() ->> 'session_id', '')::uuid;
begin
  -- Without a session of its own to keep, "others" would be all of them.
  if v_uid is null or v_sid is null then raise exception 'Not authenticated'; end if;

  delete from auth.sessions where user_id = v_uid and id <> v_sid;
  -- "is distinct from" takes the rows from before this file too, which name
  -- no session (four of them on 23 Dec 2026). One could be the lost phone.
  delete from public.push_devices where user_id = v_uid and session_id is distinct from v_sid;
  delete from public.push_subscriptions where user_id = v_uid and session_id is distinct from v_sid;

  insert into public.notifications (user_id, actor_id, type, target_type, target_id, body)
  values (v_uid, null, 'security_alert', null, null, 'Signed out of all other devices');
end $$;

revoke all on function public.end_other_sessions() from public, anon;
grant execute on function public.end_other_sessions() to authenticated;
