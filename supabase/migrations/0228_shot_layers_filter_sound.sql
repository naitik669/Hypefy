-- What is arranged on top of a Shot, the look it plays with, and how loud
-- its own sound and its song are.
--
-- A Shot has been a clip, a cover, a trim and one song. The Show editor has
-- had words, stickers and drawing since 0182; the Shot editor had none of
-- them, filters lived only on the Show camera, and choosing a song silenced
-- the clip outright. This is the storage for all three, so one migration
-- covers both halves of the creation-flow work:
--
--   layers       the Show layer list, same shape and same limits as
--                shows.layers (0182). Read by src/lib/show-layers.ts, which
--                never throws, so an unknown or half-written layer reads as
--                no layer and the clip still plays.
--   filter       a filter id from packages/core/src/photo-filters.ts,
--                applied as CSS when the Shot plays. Null is no filter. Not
--                checked against the list here: filterById reads an unknown
--                id as Normal, and a second copy of the list in Postgres
--                could disagree with the first.
--   clip_volume  0 to 1, how loud the clip's own sound plays.
--   song_volume  0 to 1, how loud the song plays over it.
--                Both null means "as every Shot before this played": the
--                clip silent when there is a song, at full when there is
--                not, and the song at full. Null, not a default of 1,
--                because 1 would turn on the clip's sound under the song
--                on every existing Shot that has one.
--
-- Nothing is re-encoded. Everything here is metadata the player reads, as
-- trim_start and trim_end already are.
--
-- Additive: every existing Shot reads as '[]' and three nulls, and plays
-- exactly as it does today.

alter table public.shots
  add column if not exists layers jsonb not null default '[]'::jsonb,
  add column if not exists filter text,
  add column if not exists clip_volume real,
  add column if not exists song_volume real;

alter table public.scheduled_shots
  add column if not exists layers jsonb not null default '[]'::jsonb,
  add column if not exists filter text,
  add column if not exists clip_volume real,
  add column if not exists song_volume real;

-- The same coarse bounds as 0182: an array, at most twelve, not enormous.
alter table public.shots drop constraint if exists shots_layers_shape;
alter table public.shots add constraint shots_layers_shape check (
  jsonb_typeof(layers) = 'array'
  and jsonb_array_length(layers) <= 12
  and pg_column_size(layers) <= 24576
);
alter table public.scheduled_shots drop constraint if exists scheduled_shots_layers_shape;
alter table public.scheduled_shots add constraint scheduled_shots_layers_shape check (
  jsonb_typeof(layers) = 'array'
  and jsonb_array_length(layers) <= 12
  and pg_column_size(layers) <= 24576
);

alter table public.shots drop constraint if exists shots_filter_shape;
alter table public.shots add constraint shots_filter_shape check (filter is null or length(filter) <= 32);
alter table public.scheduled_shots drop constraint if exists scheduled_shots_filter_shape;
alter table public.scheduled_shots add constraint scheduled_shots_filter_shape check (filter is null or length(filter) <= 32);

alter table public.shots drop constraint if exists shots_volume_range;
alter table public.shots add constraint shots_volume_range check (
  (clip_volume is null or clip_volume between 0 and 1)
  and (song_volume is null or song_volume between 0 and 1)
);
alter table public.scheduled_shots drop constraint if exists scheduled_shots_volume_range;
alter table public.scheduled_shots add constraint scheduled_shots_volume_range check (
  (clip_volume is null or clip_volume between 0 and 1)
  and (song_volume is null or song_volume between 0 and 1)
);

-- 0150 grants shots columns one at a time, so new ones are unwritable
-- until named. Insert only: a Shot's look is set when it is made.
-- scheduled_shots' grants are table-level (0211) and already cover these.
grant insert (layers, filter, clip_volume, song_volume) on public.shots to authenticated;

-- Restated in full, as 0215 did: the column list is the whole function. A
-- scheduled Shot has to come up with what it was scheduled with.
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
              layers, filter, clip_volume, song_volume
  ), ins as (
    insert into public.shots (user_id, media_url, poster_url, caption, hashtags, mentions,
                              track, duration_secs, trim_start, trim_end, audience,
                              comments_off, layers, filter, clip_volume, song_volume,
                              created_at)
    select user_id, media_url, poster_url, caption, hashtags, mentions,
           track, duration_secs, trim_start, trim_end, audience, comments_off,
           layers, filter, clip_volume, song_volume, now()
    from due
    returning 1
  )
  select count(*) into v_count from ins;
  return coalesce(v_count, 0);
end;
$function$;
