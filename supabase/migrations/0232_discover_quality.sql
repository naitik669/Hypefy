-- 0232: quality signals for Discover's ranking (8 Dec 2026).
--
-- Naitik chose to rank on watch time and hypes-per-person "at full weight"
-- (decision card, 8 Dec). Both need numbers the ranker cannot read: views
-- and watch stats are readable only by their viewer and by the content's
-- author (RLS), so a reader ranking someone else's Shot sees none of them.
--
-- This returns, for the ids the caller already fetched, two coarse ratios
-- and nothing else: no counts, no viewer ids.
--   hype_rate  = hypes / distinct people who viewed it, 0..1, to one decimal
--   completion = average furthest point watched (Shots only), 0..1, one decimal
-- Rounded to tenths on purpose, so the ratio cannot be divided back into an
-- exact view count.
--
-- Visibility is the caller's: ghost_can_view (block either way, private
-- author not followed) filters every row, and removed content returns
-- nothing. A signed-out caller gets nothing at all.
--
-- Purely additive: one new function. Idempotent.

create or replace function public.discover_quality(p_post_ids uuid[], p_shot_ids uuid[])
returns table (kind text, id uuid, hype_rate numeric, completion numeric)
language sql
stable
security definer
set search_path to 'public'
as $$
  with me as (select (select auth.uid()) as uid)
  (
    select 'post'::text, p.id,
      round(least(1, p.hype_count::numeric / nullif(r.reach, 0)), 1),
      null::numeric
    from public.posts p
    cross join me
    cross join lateral (
      select count(distinct v.viewer_id) as reach
      from public.post_views v
      where v.post_id = p.id and v.viewer_id <> p.user_id
    ) r
    where me.uid is not null
      and p.id = any ((coalesce(p_post_ids, '{}'))[1:300])
      and p.removed_at is null
      and public.ghost_can_view(me.uid, p.user_id)
  )
  union all
  (
    select 'shot'::text, s.id,
      round(least(1, s.hype_count::numeric / nullif(r.reach, 0)), 1),
      (select round(avg(w.max_completion) / 100.0, 1)
         from public.shot_watch_stats w where w.shot_id = s.id)
    from public.shots s
    cross join me
    cross join lateral (
      select count(distinct v.viewer_id) as reach
      from public.shot_views v
      where v.shot_id = s.id and v.viewer_id <> s.user_id
    ) r
    where me.uid is not null
      and s.id = any ((coalesce(p_shot_ids, '{}'))[1:300])
      and s.removed_at is null
      and public.ghost_can_view(me.uid, s.user_id)
  );
$$;
