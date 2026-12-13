set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
create function pg_temp.meta(k text, m jsonb) returns jsonb language sql as $$
  select (public.send_message('00000000-0000-0000-0000-000000000c01'::uuid, 'https://x/y.jpg', k,
          null, null, null, null, m, null) ->> 'metadata')::jsonb $$;

do $$ declare r jsonb; begin
  -- 1. A GIPHY sticker keeps its flag, beside its size.
  r := pg_temp.meta('gif', '{"w": 200, "h": 200, "giphy_sticker": true}');
  if r <> '{"w": 200, "h": 200, "giphy_sticker": true}'::jsonb then raise exception 'FAILED 1: flag not kept: %', r; end if;

  -- 2. Only on a gif.
  r := pg_temp.meta('image', '{"giphy_sticker": true}');
  if r ? 'giphy_sticker' then raise exception 'FAILED 2a: an image kept the flag: %', r; end if;
  r := pg_temp.meta('text', '{"giphy_sticker": true}');
  if r ? 'giphy_sticker' then raise exception 'FAILED 2b: a text kept the flag: %', r; end if;

  -- 3. Only a real boolean true.
  r := pg_temp.meta('gif', '{"giphy_sticker": false}');
  if r ? 'giphy_sticker' then raise exception 'FAILED 3a: false was kept: %', r; end if;
  r := pg_temp.meta('gif', '{"giphy_sticker": "true"}');
  if r ? 'giphy_sticker' then raise exception 'FAILED 3b: a string was kept: %', r; end if;
  r := pg_temp.meta('gif', '{"giphy_sticker": 1}');
  if r ? 'giphy_sticker' then raise exception 'FAILED 3c: a number was kept: %', r; end if;

  -- 4. A plain GIF stays a plain GIF.
  r := pg_temp.meta('gif', '{"w": 480, "h": 270}');
  if r <> '{"w": 480, "h": 270}'::jsonb then raise exception 'FAILED 4: %', r; end if;
end $$;
select 'ALL CHECKS PASSED';
