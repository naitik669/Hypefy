-- ─────────────────────────────────────────────────────────────────────
-- What the live database has that these files did not say (29 Dec 2026).
--
-- A database built from this folder was compared with the live one, object by
-- object. These seven were the last differences: two functions corrected by
-- hand, and grants taken away by hand. Everything here is already so on the
-- live database, so running it there changes nothing. Safe to run twice.
-- ─────────────────────────────────────────────────────────────────────

create or replace function public.admin_acknowledge_report(p_table text, p_id uuid)
returns void
language plpgsql security definer set search_path to 'public' as $function$
declare
  v_me uuid := (select auth.uid());
begin
  if not public.is_admin() then
    raise exception 'Not authorised' using errcode = '42501';
  end if;
  if p_table not in ('reports', 'message_reports') then
    raise exception 'Unknown report table %', p_table;
  end if;

  execute format(
    'update public.%I set acknowledged_at = now(), acknowledged_by = $1
      where id = $2 and acknowledged_at is null', p_table
  ) using v_me, p_id;
end;
$function$;

-- Resolving keeps the time a report was first acknowledged, which is what the
-- 24-hour promise is measured on.
create or replace function public.admin_resolve_report(p_table text, p_id uuid, p_status text)
returns void
language plpgsql security definer set search_path to 'public' as $function$
declare
  v_me uuid := (select auth.uid());
begin
  if not public.is_admin() then
    raise exception 'Not authorised' using errcode = '42501';
  end if;
  if p_table not in ('reports', 'message_reports') then
    raise exception 'Unknown report table %', p_table;
  end if;
  if p_status not in ('open', 'resolved', 'dismissed') then
    raise exception 'Unknown status %', p_status;
  end if;

  if p_status = 'open' then
    execute format(
      'update public.%I set status = $1, resolved_at = null, resolved_by = null
        where id = $2', p_table
    ) using p_status, p_id;
  else
    execute format(
      'update public.%I
          set status = $1,
              resolved_at = now(),
              resolved_by = $2,
              acknowledged_at = coalesce(acknowledged_at, now()),
              acknowledged_by = coalesce(acknowledged_by, $2)
        where id = $3', p_table
    ) using p_status, v_me, p_id;
  end if;

  insert into public.moderation_actions (actor_id, action, target_type, target_id, report_id)
  values (v_me, case when p_status = 'dismissed' then 'dismiss' else 'resolve' end,
          p_table, p_id, p_id);
end;
$function$;

revoke execute on function public.api_rate_limit(text) from public, anon;
grant  execute on function public.api_rate_limit(text) to authenticated;
revoke execute on function public.get_poll_counts(uuid) from public, anon;
grant  execute on function public.get_poll_counts(uuid) to authenticated;

-- Triggers run without this grant; nobody calls them by name.
revoke execute on function public.tg_rate_limit_comments() from public, anon, authenticated;
revoke execute on function public.tg_rate_limit_follows()  from public, anon, authenticated;
revoke execute on function public.tg_rate_limit_reports()  from public, anon, authenticated;
