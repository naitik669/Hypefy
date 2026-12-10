-- Who can read a Showcase, now that /showcase/<id> opens to signed-out
-- visitors past the invite gate. The gate opening is the app's half; this is
-- the database's half: a private account's boards and items must stay
-- invisible to anyone signed out and to a signed-in stranger, and visible
-- to the owner and to a follower.

grant select on public.showcases, public.showcase_items to anon, authenticated;

-- pub = public account, priv = private account, fan follows priv, stranger does not.
insert into public.profiles values
  ('00000000-0000-0000-0000-0000000000a1','pub',false),
  ('00000000-0000-0000-0000-0000000000b2','priv',true),
  ('00000000-0000-0000-0000-0000000000c3','fan',false),
  ('00000000-0000-0000-0000-0000000000d4','stranger',false);
insert into public.follows values ('00000000-0000-0000-0000-0000000000c3','00000000-0000-0000-0000-0000000000b2');
insert into public.showcases (id, user_id, title) values
  ('11111111-1111-1111-1111-111111111111','00000000-0000-0000-0000-0000000000a1','Pub board'),
  ('22222222-2222-2222-2222-222222222222','00000000-0000-0000-0000-0000000000b2','Priv board');
insert into public.showcase_items (showcase_id, kind, media_url) values
  ('11111111-1111-1111-1111-111111111111','upload','https://x/pub.jpg'),
  ('22222222-2222-2222-2222-222222222222','upload','https://x/priv.jpg');

create function pg_temp.expect(label text, got bigint, want bigint) returns void language plpgsql as $$
begin
  if got is distinct from want then raise exception 'FAILED: % (got %, want %)', label, got, want; end if;
end $$;

-- Signed out.
set role anon;
select set_config('request.jwt.claim.sub', '', false);
select pg_temp.expect('signed out sees the public board', (select count(*) from public.showcases where id = '11111111-1111-1111-1111-111111111111'), 1);
select pg_temp.expect('signed out sees the public board''s item', (select count(*) from public.showcase_items where showcase_id = '11111111-1111-1111-1111-111111111111'), 1);
select pg_temp.expect('signed out cannot see the private board', (select count(*) from public.showcases where id = '22222222-2222-2222-2222-222222222222'), 0);
select pg_temp.expect('signed out cannot see the private board''s items', (select count(*) from public.showcase_items where showcase_id = '22222222-2222-2222-2222-222222222222'), 0);
reset role;

-- Signed in, not following.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d4', false);
select pg_temp.expect('a stranger cannot see the private board', (select count(*) from public.showcases where id = '22222222-2222-2222-2222-222222222222'), 0);
select pg_temp.expect('a stranger cannot see its items', (select count(*) from public.showcase_items where showcase_id = '22222222-2222-2222-2222-222222222222'), 0);

-- A follower, and the owner.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c3', false);
select pg_temp.expect('a follower sees the private board', (select count(*) from public.showcases where id = '22222222-2222-2222-2222-222222222222'), 1);
select pg_temp.expect('a follower sees its items', (select count(*) from public.showcase_items where showcase_id = '22222222-2222-2222-2222-222222222222'), 1);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
select pg_temp.expect('the owner sees their private board', (select count(*) from public.showcases where id = '22222222-2222-2222-2222-222222222222'), 1);
reset role;

select 'ALL CHECKS PASSED';
