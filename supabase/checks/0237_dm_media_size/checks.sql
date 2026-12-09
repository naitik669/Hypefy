set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
create function pg_temp.meta(k text, m jsonb) returns jsonb language sql as $$
  select (public.send_message('00000000-0000-0000-0000-000000000c01'::uuid, 'https://x/y.jpg', k,
          null, null, null, null, m, null) ->> 'metadata')::jsonb $$;

do $$ declare r jsonb; begin
  -- 1. A photo, video and GIF keep their size.
  r := pg_temp.meta('image', '{"w": 1080, "h": 1350}');
  if r <> '{"w": 1080, "h": 1350}'::jsonb then raise exception 'FAILED 1a: image size not kept: %', r; end if;
  r := pg_temp.meta('video', '{"w": 720, "h": 1280}');
  if r <> '{"w": 720, "h": 1280}'::jsonb then raise exception 'FAILED 1b: video size not kept: %', r; end if;
  r := pg_temp.meta('gif', '{"w": 480, "h": 270}');
  if r <> '{"w": 480, "h": 270}'::jsonb then raise exception 'FAILED 1c: gif size not kept: %', r; end if;

  -- 2. Other kinds never get one.
  r := pg_temp.meta('text', '{"w": 10, "h": 10}');
  if r ? 'w' or r ? 'h' then raise exception 'FAILED 2: a text message kept a size: %', r; end if;

  -- 3. Clamped and floored, never failing the insert.
  r := pg_temp.meta('image', '{"w": 0.4, "h": 99999999999999999999999}');
  if r <> '{"w": 1, "h": 10000}'::jsonb then raise exception 'FAILED 3a: not clamped: %', r; end if;
  r := pg_temp.meta('image', '{"w": -5, "h": 812.9}');
  if r <> '{"w": 1, "h": 812}'::jsonb then raise exception 'FAILED 3b: not clamped/floored: %', r; end if;

  -- 4. Not numbers, or only one of the two: no size at all.
  r := pg_temp.meta('image', '{"w": "1080", "h": 1350}');
  if r ? 'w' or r ? 'h' then raise exception 'FAILED 4a: a string width was kept: %', r; end if;
  r := pg_temp.meta('image', '{"w": 1080}');
  if r ? 'w' or r ? 'h' then raise exception 'FAILED 4b: half a size was kept: %', r; end if;
  r := pg_temp.meta('image', null);
  if r <> '{}'::jsonb then raise exception 'FAILED 4c: no metadata did not stay empty: %', r; end if;

  -- 5. What was there before still works alongside it.
  r := pg_temp.meta('gif', '{"w": 480, "h": 270, "forwarded": true, "junk": 1}');
  if r <> '{"w": 480, "h": 270, "forwarded": true}'::jsonb then raise exception 'FAILED 5: %', r; end if;
end $$;
select 'ALL CHECKS PASSED';
