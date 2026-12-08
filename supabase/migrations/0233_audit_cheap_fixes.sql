-- 0233 — five small fixes from the 8 Dec 2026 gap audit.
--
-- Run by hand in the SQL editor (threads cannot apply migrations). Every
-- part is idempotent: running it twice changes nothing the second time.
--
-- 1. Staff are told when a report arrives.
-- 2. An @mention in a comment notifies the person mentioned.
-- 3. A Showcase owner can no longer write the removal columns.
-- 4. get_suggested_people leaves out suspended accounts.
-- 5. The countdown-reminder job, which has nothing to deliver, stops.

begin;

-- ─── 1. Report alerts ────────────────────────────────────────────────────
-- Nine reports sat from 3 June to 1 December because nothing told anyone
-- they existed: the only triggers on reports were the suspension block and
-- the rate limit. /grievance promises acknowledgement within 24 hours, which
-- needs somebody to know. Every admin gets one notification per report.
--
-- actor_id stays null: the reporter is not named on this row, to staff or
-- anyone (the queue itself is where staff read the report). Push delivery
-- needs nothing new: on_notification_push already sends every notification,
-- and notif_pref_key has no level for this type, so no Tune setting can
-- switch it off by accident.

create or replace function public.notify_staff_of_report()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.notifications (user_id, actor_id, type, target_type, target_id, body)
  select p.id, null, 'report_received', null, null,
         case when tg_table_name = 'message_reports'
              then 'A message was reported. It is waiting in the queue.'
              else 'Something was reported. It is waiting in the queue.'
         end
    from public.profiles p
   where p.is_admin;
  return new;
end;
$$;

revoke all on function public.notify_staff_of_report() from public, anon, authenticated;

drop trigger if exists notify_staff_on_report on public.reports;
create trigger notify_staff_on_report
  after insert on public.reports
  for each row execute function public.notify_staff_of_report();

drop trigger if exists notify_staff_on_message_report on public.message_reports;
create trigger notify_staff_on_message_report
  after insert on public.message_reports
  for each row execute function public.notify_staff_of_report();

-- ─── 2. Mentions in comments ─────────────────────────────────────────────
-- Posts, Shots, Shows and messages each have a mention trigger; comments
-- never did, though comments are where people actually write @names (10 on
-- live, 0 notified). Comments have no mentions column, so the names are
-- read from the body with the username rule from profiles_username_format.
--
-- Left out, because they already hear about this comment another way: the
-- commenter, the owner of the post or Shot (comment_post / comment_shot),
-- and the author of the comment being replied to (comment_reply). Also left
-- out: anyone whose mention_privacy refuses the commenter, and anyone on
-- either side of a block. At most ten names per comment.

create or replace function public.handle_comment_mentions()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
  v_parent_author uuid;
  v_target uuid;
begin
  if new.body is null or position('@' in new.body) = 0 then
    return new;
  end if;

  if new.post_id is not null then
    select user_id into v_owner from public.posts where id = new.post_id;
  elsif new.shot_id is not null then
    select user_id into v_owner from public.shots where id = new.shot_id;
  end if;

  if new.parent_id is not null then
    select user_id into v_parent_author from public.comments where id = new.parent_id;
  end if;

  for v_target in
    select distinct pr.id
      from (
        select lower(m[1]) as name
          from regexp_matches(new.body, '(?:^|[^a-zA-Z0-9_.])@([a-zA-Z0-9_.]{3,20})', 'g') as m
         limit 10
      ) names
      join public.profiles pr on pr.username = names.name
  loop
    continue when v_target = new.user_id;
    continue when v_target is not distinct from v_owner;
    continue when v_target is not distinct from v_parent_author;
    continue when exists (
      select 1 from public.blocked_users b
       where (b.blocker_id = v_target and b.blocked_id = new.user_id)
          or (b.blocker_id = new.user_id and b.blocked_id = v_target)
    );
    continue when not public.mention_allowed(v_target, new.user_id);

    insert into public.notifications (user_id, actor_id, type, target_type, target_id, body)
    values (v_target, new.user_id, 'mention_comment', 'comment', new.id, 'mentioned you in a comment');
  end loop;

  return new;
end;
$$;

revoke all on function public.handle_comment_mentions() from public, anon, authenticated;

drop trigger if exists on_comment_mentions on public.comments;
create trigger on_comment_mentions
  after insert on public.comments
  for each row execute function public.handle_comment_mentions();

-- ─── 3. Showcase removal columns ─────────────────────────────────────────
-- Signed-in users held table-wide INSERT and UPDATE on showcases and
-- showcase_items, and the owner policies don't look at removed_at, so an
-- owner could clear an admin's removal or forge removed_by. Swap the table
-- grants for column grants that leave the three removal columns out. The
-- removal and restore functions are SECURITY DEFINER and are unaffected.
-- No client writes these columns (checked: src/lib/showcase-edit.ts,
-- ShowcaseEditor.tsx, packages/core/src/show-keep.ts).

revoke insert, update on public.showcases from authenticated;
grant insert (id, user_id, title, cover_url, position, color, emoji, created_at, updated_at)
  on public.showcases to authenticated;
grant update (title, cover_url, position, color, emoji, updated_at)
  on public.showcases to authenticated;

revoke insert, update on public.showcase_items from authenticated;
grant insert (id, showcase_id, kind, show_id, shot_id, media_url, poster_url, caption, position, created_at)
  on public.showcase_items to authenticated;
grant update (caption, position, poster_url)
  on public.showcase_items to authenticated;

-- ─── 4. Suggested people skip suspended accounts ─────────────────────────
-- The website already drops them itself (src/lib/people-suggestions.ts);
-- anything else calling the function got them back. Same body as before
-- with one more condition, is_suspended, which honours suspended_until.

create or replace function public.get_suggested_people(p_limit integer default 12)
returns table(id uuid, display_name text, username text, avatar_hue integer, avatar_url text, bio text, profile_tags text[], is_verified boolean, score numeric)
language sql
security definer
set search_path = public
as $$
  with me as (select auth.uid() as uid),
  my_prof as (select interests, profile_tags from public.profiles where id = (select uid from me)),
  my_tags as (
    select array(select distinct lower(x) from (
      select unnest(coalesce((select interests from my_prof), array[]::text[])) as x
      union all
      select unnest(coalesce((select profile_tags from my_prof), array[]::text[]))
    ) z) as tags
  ),
  my_follows as (select following_id as id from public.follows where follower_id = (select uid from me)),
  blocked as (
    select blocked_id as id from public.blocked_users where blocker_id = (select uid from me)
    union
    select blocker_id from public.blocked_users where blocked_id = (select uid from me)
  ),
  fof as (
    select f2.following_id as id, count(*)::numeric as fof_count
      from public.follows f1
      join public.follows f2 on f2.follower_id = f1.following_id
     where f1.follower_id = (select uid from me)
     group by f2.following_id
  ),
  followers_of_me as (select follower_id as id from public.follows where following_id = (select uid from me)),
  follower_counts as (select following_id as id, count(*)::numeric as c from public.follows group by following_id),
  candidates as (
    select id from fof
    union select id from followers_of_me
    union select id from public.profiles
      where profile_completed and id <> (select uid from me) and profile_tags && (select tags from my_tags)
  )
  select pr.id, pr.display_name, pr.username, pr.avatar_hue, pr.avatar_url, pr.bio, pr.profile_tags, pr.is_verified,
    (
        coalesce(fof.fof_count, 0) * 3.0
      + (case when fm.id is not null then 4.0 else 0 end)
      + coalesce(cardinality(shared.tags), 0) * 2.0
      + (case when pr.last_seen_at >= now() - interval '7 days' then 1.5 else 0 end)
      - log(greatest(coalesce(fc.c, 0), 1) + 1) * 1.2
      + random() * 0.5
    )::numeric as score
  from candidates cand
  join public.profiles pr on pr.id = cand.id
  left join fof on fof.id = pr.id
  left join followers_of_me fm on fm.id = pr.id
  left join follower_counts fc on fc.id = pr.id
  cross join lateral (
    select array(
      select unnest(coalesce(pr.profile_tags, array[]::text[]))
      intersect
      select unnest((select tags from my_tags))
    ) as tags
  ) shared
  where pr.profile_completed
    and pr.id <> (select uid from me)
    and pr.id not in (select id from my_follows)
    and pr.id not in (select id from blocked)
    and not public.is_suspended(pr.id)
  order by score desc
  limit p_limit;
$$;

-- ─── 5. The countdown-reminder job ───────────────────────────────────────
-- "Remind me" on a countdown was never built, so show_countdown_reminders
-- has had no rows, and this job has run 2,880 times a day finding nothing.
-- The function and table stay; whoever builds Remind me schedules it again.

select cron.unschedule(jobid)
  from cron.job
 where jobname = 'deliver-countdown-reminders';

commit;
