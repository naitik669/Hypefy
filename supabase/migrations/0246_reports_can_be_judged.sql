-- ─────────────────────────────────────────────────────────────────────
-- Reports a person can act on (end-to-end audit, 24 Dec 2026).
--
-- 1. A reported message, and only that message, can be read by an admin.
--    /privacy says staff look at a message only when it is reported; until
--    now they could not even then, so the queue showed "Scam" and nothing to
--    judge, and Remove was pressed blind.
-- 2. A Spotlight page can be reported and taken down.
-- 3. The author of something removed is told what it was, why, and how to
--    appeal, and is never told which moderator did it.
-- 4. Only staff can read how full the reports queue is.
--
-- Safe to run twice. Apply in the SQL editor (house style: no CLI ledger).
-- ─────────────────────────────────────────────────────────────────────

begin;

-- ── 1. What was reported, as it stood ────────────────────────────────
-- A copy, taken when the report is filed. The original can be edited, unsent,
-- replaced after 24 hours or deleted by a chat's timer before anyone looks.
-- Written only by the functions below. Goes with its report, and with the
-- account of whoever wrote it.
create table if not exists public.report_evidence (
  id                uuid primary key default gen_random_uuid(),
  report_id         uuid unique references public.reports(id) on delete cascade,
  message_report_id uuid unique references public.message_reports(id) on delete cascade,
  author_id         uuid not null references public.profiles(id) on delete cascade,
  kind              text not null,
  body              text,
  metadata          jsonb not null default '{}'::jsonb,
  image_url         text,
  said_at           timestamptz not null,
  taken_at          timestamptz not null default now(),
  constraint report_evidence_one_report check (num_nonnulls(report_id, message_report_id) = 1)
);
create index if not exists report_evidence_author_idx on public.report_evidence (author_id);

alter table public.report_evidence enable row level security;
revoke all on table public.report_evidence from anon, authenticated;
grant select on public.report_evidence to authenticated;
drop policy if exists "report_evidence: admin read" on public.report_evidence;
create policy "report_evidence: admin read" on public.report_evidence
  for select to authenticated using (public.is_admin());
-- As every table since 0241: a session still owing its second step reads nothing.
drop policy if exists second_factor on public.report_evidence;
create policy second_factor on public.report_evidence as restrictive
  for all to authenticated
  using ((select public.second_factor_ok())) with check ((select public.second_factor_ok()));

create or replace function public.keep_reported_message()
returns trigger
language plpgsql security definer set search_path = 'public' as $$
declare m public.messages;
begin
  select * into m from public.messages where id = new.message_id;
  -- The insert policy asks whether you are in the chat you named, not whether
  -- the message is from it.
  if m.id is null or m.conversation_id is distinct from new.conversation_id then
    raise exception 'Cannot report' using errcode = '42501';
  end if;
  insert into public.report_evidence (message_report_id, author_id, kind, body, metadata, said_at)
  values (new.id, m.sender_id, m.kind, m.body,
          coalesce(m.metadata, '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object('post_id', m.post_id, 'shot_id', m.shot_id)),
          m.created_at);
  return new;
end $$;
revoke execute on function public.keep_reported_message() from public, anon, authenticated;
drop trigger if exists keep_reported_message on public.message_reports;
create trigger keep_reported_message after insert on public.message_reports
  for each row execute function public.keep_reported_message();

-- Reports filed before today, while their message is still there.
insert into public.report_evidence (message_report_id, author_id, kind, body, metadata, said_at)
select r.id, m.sender_id, m.kind, m.body,
       coalesce(m.metadata, '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object('post_id', m.post_id, 'shot_id', m.shot_id)),
       m.created_at
  from public.message_reports r
  join public.messages m on m.id = r.message_id
on conflict do nothing;

-- A message deleted by its chat's timer took its report with it.
alter table public.message_reports alter column message_id drop not null;
alter table public.message_reports alter column conversation_id drop not null;
alter table public.message_reports drop constraint if exists message_reports_message_id_fkey;
alter table public.message_reports add constraint message_reports_message_id_fkey
  foreign key (message_id) references public.messages(id) on delete set null;
alter table public.message_reports drop constraint if exists message_reports_conversation_id_fkey;
alter table public.message_reports add constraint message_reports_conversation_id_fkey
  foreign key (conversation_id) references public.conversations(id) on delete set null;

-- The photo, video or voice note in a reported message. The first two arms
-- are 0245's function unchanged; the third is for staff, for files a reported
-- message really sent: its author's own, or one forwarded from its owner.
create or replace function public.can_read_chat_media(p_path text)
returns boolean
language sql stable security definer set search_path = 'public' as $$
  select coalesce(
    (storage.foldername(p_path))[1] = auth.uid()::text
    or (
      exists (
        select 1 from public.messages m
        join public.conversation_members cm on cm.conversation_id = m.conversation_id
        where cm.user_id = auth.uid()
          and m.is_unsent = false
          and m.kind in ('image','video','voice','document','album')
          and m.body is not null
          and strpos(m.body, p_path) > 0
      )
      and exists (
        select 1 from public.messages m0
        where m0.sender_id::text = (storage.foldername(p_path))[1]
          and m0.is_unsent = false
          and m0.body is not null
          and strpos(m0.body, p_path) > 0
      )
    )
    or (
      public.is_admin()
      and exists (
        select 1 from public.report_evidence e
        where e.message_report_id is not null
          and e.kind in ('image','video','voice','document','album')
          and strpos(e.body, p_path) > 0
          and (
            e.author_id::text = (storage.foldername(p_path))[1]
            or exists (
              select 1 from public.messages m0
              where m0.sender_id::text = (storage.foldername(p_path))[1]
                and m0.body is not null
                and strpos(m0.body, p_path) > 0
            )
          )
      )
    ),
    false);
$$;

-- Copies are kept as long as the law asks of removed content (180 days), then go.
create or replace function public.prune_report_evidence()
returns void
language sql security definer set search_path = 'public' as $$
  delete from public.report_evidence e
   where e.taken_at < now() - interval '180 days'
     and not exists (select 1 from public.reports r where r.id = e.report_id and r.status = 'open')
     and not exists (select 1 from public.message_reports r where r.id = e.message_report_id and r.status = 'open');
$$;
revoke execute on function public.prune_report_evidence() from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('prune-report-evidence', '50 3 * * *', 'select public.prune_report_evidence();');
  end if;
end $$;

-- /api/readiness counts every scheduled job, so this one joins its list. The
-- rest of the function is as it was.
create or replace function public.ops_readiness()
 RETURNS TABLE(cron_expected integer, cron_active integer, cron_missing text[], moderation_secret_set boolean, fingerprints_unverified integer, fingerprints_oldest_unverified_hours integer, blocked_media_count integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  expected text[] := array[
    'publish-scheduled-posts',
    'publish-scheduled-shots',
    'capture-creator-daily-stats',
    'reap-oneshots',
    'purge-expired-messages',
    'expire-lapsed-subscriptions',
    'remind-trials-ending',
    'send-hype-summaries',
    'prune-rate-events',
    'prune-retention',
    'verify-media-hashes',
    'deliver-scheduled-messages',
    'reap-expired-shows',
    'deliver-countdown-reminders',
    'prune-report-evidence'
  ];
begin
  if not public.is_admin() then
    raise exception 'Not authorised' using errcode = '42501';
  end if;

  return query
  select
    array_length(expected, 1),
    (select count(*)::int from cron.job j where j.jobname = any(expected) and j.active),
    (select coalesce(array_agg(e order by e), '{}')
       from unnest(expected) e
      where not exists (
        select 1 from cron.job j where j.jobname = e and j.active
      )),
    exists (select 1 from vault.decrypted_secrets where name = 'moderation_verify_secret'),
    (select count(*)::int from public.media_fingerprints where not verified),
    (select coalesce(max(extract(epoch from (now() - created_at)) / 3600), 0)::int
       from public.media_fingerprints where not verified),
    (select count(*)::int from public.blocked_media);
end;
$function$;

-- ── 2. Spotlight pages ───────────────────────────────────────────────
alter table public.reports drop constraint if exists reports_target_type_check;
alter table public.reports add constraint reports_target_type_check
  check (target_type in ('post','comment','message','profile','shot','show','conversation','sticker_pack','spotlight_page'));

-- A page has no id: a person has one row, rewritten with each page. Its
-- writer and the moment it went up name it, so next week's page is another.
create or replace function public.spotlight_page_id(p_owner uuid, p_written_at timestamptz)
returns uuid
language sql immutable set search_path = 'public' as $$
  select md5(p_owner::text || '/' || extract(epoch from p_written_at)::text)::uuid;
$$;

create or replace function public.report_spotlight_page(
  p_owner uuid, p_written_at timestamptz, p_reason text, p_details text default null
) returns void
language plpgsql security definer set search_path = 'public' as $$
declare v_me uuid := (select auth.uid()); n public.notes; v_report uuid;
begin
  if v_me is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'Pick a reason.' using errcode = '22023'; end if;

  -- Only a page this person can see. get_notes_for already knows who that is.
  select * into n from public.notes
   where user_id = p_owner and created_at = p_written_at and p_owner <> v_me
     and exists (select 1 from public.get_notes_for(array[p_owner]));
  if n.user_id is null then
    raise exception 'That page is no longer up.' using errcode = 'P0002';
  end if;

  insert into public.reports (reporter_id, target_type, target_id, reason, details, status)
  values (v_me, 'spotlight_page', public.spotlight_page_id(n.user_id, n.created_at),
          left(btrim(p_reason), 200), nullif(left(btrim(coalesce(p_details, '')), 1000), ''), 'open')
  on conflict (reporter_id, target_type, target_id) do nothing
  returning id into v_report;
  if v_report is null then return; end if; -- reported already

  insert into public.report_evidence (report_id, author_id, kind, body, metadata, image_url, said_at)
  values (v_report, n.user_id, 'spotlight_page', n.text,
          case when n.track is null then '{}'::jsonb else jsonb_build_object('track', n.track) end,
          n.image_url, n.created_at);
end $$;
revoke execute on function public.report_spotlight_page(uuid, timestamptz, text, text) from public, anon;
grant  execute on function public.report_spotlight_page(uuid, timestamptz, text, text) to authenticated;

-- ── 3. Telling the author ────────────────────────────────────────────
-- What Activity and the push both show, so it has to stand on its own.
create or replace function public.moderation_notice(
  p_type text, p_quote text, p_reason text, p_restored boolean default false
) returns text
language sql immutable set search_path = 'public' as $$
  select 'Your '
    || case p_type when 'shot' then 'Shot' when 'show' then 'Show' when 'sticker_pack' then 'sticker pack'
                   when 'spotlight_page' then 'Spotlight page' else p_type end
    || coalesce(' “' || case when char_length(q.t) > 40 then rtrim(left(q.t, 40)) || '…' else q.t end || '”', '')
    || case
         when p_restored then ' is back up. We looked at it again.'
         else ' was removed for breaking the Community Guidelines'
           || coalesce(' (' || nullif(nullif(btrim(p_reason), ''), 'Other') || ')', '')
           || '. Tap to see how to appeal.'
       end
  from (select nullif(btrim(regexp_replace(coalesce(p_quote, ''), '\s+', ' ', 'g')), '') as t) q;
$$;

create or replace function public.moderated_words(p_type text, p_id uuid)
returns text
language plpgsql stable security definer set search_path = 'public' as $$
declare v text;
begin
  case p_type
    when 'post'    then select coalesce(nullif(btrim(caption), ''), body) into v from public.posts where id = p_id;
    when 'shot'    then select caption into v from public.shots where id = p_id;
    when 'comment' then select body into v from public.comments where id = p_id;
    -- Any other kind keeps a file's address in body.
    when 'message' then select body into v from public.messages where id = p_id and kind = 'text';
    else v := null;
  end case;
  return v;
end $$;

-- Removing what was reported closes the report, whichever queue it came from,
-- with who and when, as the Resolve button does.
create or replace function public.close_removed_report(p_id uuid)
returns void
language plpgsql security definer set search_path = 'public' as $$
declare v_me uuid := (select auth.uid());
begin
  if p_id is null then return; end if;
  update public.reports
     set status = 'resolved', resolved_at = now(), resolved_by = v_me,
         acknowledged_at = coalesce(acknowledged_at, now()), acknowledged_by = coalesce(acknowledged_by, v_me)
   where id = p_id;
  update public.message_reports
     set status = 'resolved', resolved_at = now(), resolved_by = v_me,
         acknowledged_at = coalesce(acknowledged_at, now()), acknowledged_by = coalesce(acknowledged_by, v_me)
   where id = p_id;
end $$;
revoke execute on function public.close_removed_report(uuid) from public, anon, authenticated;

create or replace function public.admin_remove_content(
  p_target_type text, p_target_id uuid, p_reason text default null, p_report_id uuid default null
) returns void
language plpgsql security definer set search_path = 'public' as $$
declare v_me uuid := (select auth.uid()); v_author uuid; v_table text;
begin
  if not public.is_admin() then
    raise exception 'Not authorised' using errcode = '42501';
  end if;

  v_table := case p_target_type
    when 'post' then 'posts' when 'shot' then 'shots' when 'show' then 'shows'
    when 'comment' then 'comments' when 'message' then 'messages' else null end;
  if v_table is null then
    raise exception 'Cannot remove a %', p_target_type;
  end if;

  -- `and removed_at is null` makes this idempotent: a double-tap in the queue
  -- reports "already removed" rather than logging a second action.
  execute format(
    'update public.%I set removed_at = now(), removed_by = $1, removal_reason = $2
       where id = $3 and removed_at is null
     returning %I', v_table,
     case when v_table = 'messages' then 'sender_id' else 'user_id' end)
  using v_me, p_reason, p_target_id into v_author;

  if v_author is null then
    raise exception 'Not found, or already removed';
  end if;

  insert into public.moderation_actions
    (actor_id, action, target_type, target_id, target_user_id, reason, report_id)
  values (v_me, 'remove', p_target_type, p_target_id, v_author, p_reason, p_report_id);

  -- No actor: the decision is Hypefy's, and moderation_actions knows whose it was.
  insert into public.notifications (user_id, actor_id, type, target_type, target_id, body)
  values (v_author, null, 'content_removed', p_target_type, p_target_id,
          public.moderation_notice(p_target_type, public.moderated_words(p_target_type, p_target_id), p_reason));

  perform public.close_removed_report(p_report_id);
end $$;

create or replace function public.admin_restore_content(p_target_type text, p_target_id uuid)
returns void
language plpgsql security definer set search_path = 'public' as $$
declare v_me uuid := (select auth.uid()); v_author uuid; v_table text;
begin
  if not public.is_admin() then
    raise exception 'Not authorised' using errcode = '42501';
  end if;

  v_table := case p_target_type
    when 'post' then 'posts' when 'shot' then 'shots' when 'show' then 'shows'
    when 'comment' then 'comments' when 'message' then 'messages' else null end;
  if v_table is null then
    raise exception 'Cannot restore a %', p_target_type;
  end if;

  execute format(
    'update public.%I set removed_at = null, removed_by = null, removal_reason = null
       where id = $1 and removed_at is not null
     returning %I', v_table,
     case when v_table = 'messages' then 'sender_id' else 'user_id' end)
  using p_target_id into v_author;

  if v_author is null then
    raise exception 'Not found, or not removed';
  end if;

  insert into public.moderation_actions
    (actor_id, action, target_type, target_id, target_user_id)
  values (v_me, 'restore', p_target_type, p_target_id, v_author);

  insert into public.notifications (user_id, actor_id, type, target_type, target_id, body)
  values (v_author, null, 'content_restored', p_target_type, p_target_id,
          public.moderation_notice(p_target_type, public.moderated_words(p_target_type, p_target_id), null, true));
end $$;

create or replace function public.admin_remove_sticker_pack(
  p_pack_id uuid, p_reason text default null, p_report_id uuid default null
) returns void
language plpgsql security definer set search_path = 'public' as $$
declare v_me uuid := (select auth.uid()); v_owner uuid; v_name text;
begin
  if not public.is_admin() then
    raise exception 'Not authorised' using errcode = '42501';
  end if;

  update public.sticker_packs
     set deleted_at = now(), updated_at = now()
   where id = p_pack_id and deleted_at is null
  returning owner_id, name into v_owner, v_name;

  if v_owner is null then
    raise exception 'Not found, or already removed';
  end if;

  insert into public.moderation_actions
    (actor_id, action, target_type, target_id, target_user_id, reason, report_id)
  values (v_me, 'remove', 'sticker_pack', p_pack_id, v_owner, p_reason, p_report_id);

  insert into public.notifications (user_id, actor_id, type, target_type, target_id, body)
  values (v_owner, null, 'content_removed', 'sticker_pack', p_pack_id,
          public.moderation_notice('sticker_pack', v_name, p_reason));

  perform public.close_removed_report(p_report_id);
end $$;

-- Takes the page down if it is still the one that was reported. It moves to
-- the writer's own archive, as a page they take down themselves does; nobody
-- else can read that.
create or replace function public.admin_remove_spotlight_page(p_report_id uuid, p_reason text default null)
returns void
language plpgsql security definer set search_path = 'public' as $$
declare v_me uuid := (select auth.uid()); e public.report_evidence;
begin
  if not public.is_admin() then
    raise exception 'Not authorised' using errcode = '42501';
  end if;

  select * into e from public.report_evidence where report_id = p_report_id and kind = 'spotlight_page';
  if e.id is null then raise exception 'Not found' using errcode = 'P0002'; end if;

  delete from public.notes where user_id = e.author_id and created_at = e.said_at;
  if not found then
    raise exception 'That page has already come down.' using errcode = 'P0002';
  end if;

  insert into public.moderation_actions
    (actor_id, action, target_type, target_id, target_user_id, reason, report_id)
  values (v_me, 'remove', 'spotlight_page', public.spotlight_page_id(e.author_id, e.said_at), e.author_id, p_reason, p_report_id);

  insert into public.notifications (user_id, actor_id, type, target_type, target_id, body)
  values (e.author_id, null, 'content_removed', 'spotlight_page', public.spotlight_page_id(e.author_id, e.said_at),
          public.moderation_notice('spotlight_page', e.body, p_reason));

  perform public.close_removed_report(p_report_id);
end $$;

revoke execute on function public.spotlight_page_id(uuid, timestamptz) from public, anon, authenticated;
revoke execute on function public.moderation_notice(text, text, text, boolean) from public, anon, authenticated;
revoke execute on function public.moderated_words(text, uuid) from public, anon, authenticated;
revoke execute on function public.admin_remove_spotlight_page(uuid, text) from public, anon;
grant  execute on function public.admin_remove_spotlight_page(uuid, text) to authenticated;

-- ── 4. The queue's numbers are for staff ─────────────────────────────
-- /api/readiness and the queue both ask as the signed-in admin.
create or replace function public.report_sla()
returns table(open_total integer, unacknowledged_over_24h integer, open_over_15_days integer, oldest_open_hours integer)
language sql stable security definer set search_path = 'public' as $$
  with all_open as (
    select created_at, acknowledged_at from public.reports where status = 'open'
    union all
    select created_at, acknowledged_at from public.message_reports where status = 'open'
  )
  select
    count(*)::int,
    count(*) filter (
      where acknowledged_at is null and created_at < now() - interval '24 hours'
    )::int,
    count(*) filter (where created_at < now() - interval '15 days')::int,
    coalesce(max(extract(epoch from (now() - created_at)) / 3600), 0)::int
  from all_open
  where public.is_admin();
$$;

commit;
