-- 0231: a Shot's "More settings": hide its hype count, hide its share
-- count, and whether others may rehype it.
--
-- All three are chosen when the Shot is posted (or scheduled). The hides
-- are display choices: the counts are still kept, and the author still
-- sees them. Turning rehypes off is enforced HERE, in the rehype insert
-- policy, not by hiding the button.
--
-- Idempotent: every statement can run twice.

alter table public.shots
  add column if not exists hide_hype_count  boolean not null default false,
  add column if not exists hide_share_count boolean not null default false,
  add column if not exists allow_rehype     boolean not null default true;

alter table public.scheduled_shots
  add column if not exists hide_hype_count  boolean not null default false,
  add column if not exists hide_share_count boolean not null default false,
  add column if not exists allow_rehype     boolean not null default true;

-- 0150 grants shots INSERT one column at a time (see 0230), so a new column
-- is unwritable until named. Reads are table-level. scheduled_shots grants
-- are table-level (0211) and already cover these.
grant insert (hide_hype_count, hide_share_count, allow_rehype) on public.shots to authenticated;

-- Rehypes: the existing rule exactly (your own row; the Shot is yours or its
-- author is not private) plus the author allowing it. Your own Shot is not
-- exempt: off means off.
drop policy if exists shot_reposts_insert_own on public.shot_reposts;
create policy shot_reposts_insert_own
  on public.shot_reposts for insert
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1
        from public.shots s
        join public.profiles a on a.id = s.user_id
       where s.id = shot_reposts.shot_id
         and s.allow_rehype
         and (s.user_id = (select auth.uid()) or not coalesce(a.is_private, false))
    )
  );

-- A scheduled Shot carries its settings when it is published. Restated from
-- 0228 with the three columns added; nothing else changes.
create or replace function public.publish_due_scheduled_shots()
returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_count int;
begin
  with due as (
    delete from public.scheduled_shots
    where scheduled_at <= now()
    returning user_id, media_url, poster_url, caption, hashtags, mentions,
              track, duration_secs, trim_start, trim_end, audience, comments_off,
              layers, filter, clip_volume, song_volume,
              hide_hype_count, hide_share_count, allow_rehype
  ), ins as (
    insert into public.shots (user_id, media_url, poster_url, caption, hashtags, mentions,
                              track, duration_secs, trim_start, trim_end, audience,
                              comments_off, layers, filter, clip_volume, song_volume,
                              hide_hype_count, hide_share_count, allow_rehype,
                              created_at)
    select user_id, media_url, poster_url, caption, hashtags, mentions,
           track, duration_secs, trim_start, trim_end, audience, comments_off,
           layers, filter, clip_volume, song_volume,
           hide_hype_count, hide_share_count, allow_rehype, now()
    from due
    returning 1
  )
  select count(*) into v_count from ins;
  return coalesce(v_count, 0);
end;
$function$;

revoke all on function public.publish_due_scheduled_shots() from public, anon, authenticated;
