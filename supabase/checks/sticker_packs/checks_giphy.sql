-- 0238: kept GIPHY stickers. Runs last, after checks_packs.sql and its users.

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', false);
insert into public.t_ids select 'g1', (public.keep_giphy_sticker('3o7TKSjRrfIPjeiVyM', '200w.webp', 200, 150)->>'id')::uuid;
select public.t_assert((public.keep_giphy_sticker('3o7TKSjRrfIPjeiVyM', '200w.webp', 999, 999)->>'id')::uuid = (select id from public.t_ids where k='g1'), 'keeping the same GIPHY sticker again is the same row');
select public.t_assert((public.keep_giphy_sticker('3o7TKSjRrfIPjeiVyM', '200w.webp', 999, 999)->>'width')::int = 200, 'keeping it again does not change its size');
-- someone else keeps it too: still one row
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', false);
select public.t_assert((public.keep_giphy_sticker('3o7TKSjRrfIPjeiVyM', '200w.webp', 200, 150)->>'id')::uuid = (select id from public.t_ids where k='g1'), 'one row however many keep it');
-- only GIPHY-shaped ids and files
select public.t_expect_error($$select public.keep_giphy_sticker('../../x', '200w.webp', 200, 150)$$, 'Not a GIPHY sticker');
select public.t_expect_error($$select public.keep_giphy_sticker('abc', '../x.webp', 200, 150)$$, 'Not a GIPHY sticker');
select public.t_expect_error($$select public.keep_giphy_sticker('abc', '200w.svg', 200, 150)$$, 'Not a GIPHY sticker');
select public.t_expect_error($$select public.keep_giphy_sticker('abc', '200w.webp', 0, 150)$$, 'Not a GIPHY sticker');
select public.t_expect_error($$select public.keep_giphy_sticker('abc', '200w.webp', 200, 5000)$$, 'Not a GIPHY sticker');
-- a user cannot write a GIPHY row themselves, nor delete one
select public.t_expect_error($$insert into public.stickers (owner_id, path, width, height) values (null, 'giphy/abc/200w.webp', 1, 1)$$, 'row-level security|permission denied');
select public.t_expect_error($$insert into public.stickers (owner_id, path, width, height) values ('00000000-0000-0000-0000-00000000000d', 'giphy/abc/200w.webp', 1, 1)$$, 'stickers_path_is_owners|row-level security');
update public.stickers set deleted_at = now() where id = (select id from public.t_ids where k='g1');
reset role;
select public.t_assert((select deleted_at is null from public.stickers where id = (select id from public.t_ids where k='g1')), 'nobody can delete a GIPHY sticker');
select public.t_assert((select owner_id is null from public.stickers where id = (select id from public.t_ids where k='g1')), 'a GIPHY sticker has no owner');
-- the pairing holds for the database owner too
select public.t_expect_error($$insert into public.stickers (owner_id, path, width, height) values (null, '00000000-0000-0000-0000-00000000000a/11111111-1111-1111-1111-111111111111.webp', 1, 1)$$, 'stickers_path_is_owners');
select public.t_expect_error($$insert into public.stickers (owner_id, path, width, height) values ('00000000-0000-0000-0000-00000000000a', 'giphy/abc/200w.webp', 1, 1)$$, 'stickers_path_is_owners');
select public.t_expect_error($$insert into public.stickers (owner_id, path, width, height) values (null, 'giphy/a/b/c.webp', 1, 1)$$, 'stickers_path_check');
set role authenticated;
-- a, who never kept it, can still use it: in a pack, and as a favourite
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select public.t_assert(public.can_see_sticker((select id from public.t_ids where k='g1')), 'anyone signed in can use a kept GIPHY sticker');
insert into public.t_ids select 'gpack', (public.create_sticker_pack('Giphy mix', 'link', array['aaaaaaaa-0000-0000-0000-000000000001', (select id from public.t_ids where k='g1')]::uuid[])->>'id')::uuid;
select public.t_assert(((select x from json_array_elements(public.my_sticker_packs()) x where x->>'name' = 'Giphy mix')->'stickers'->1->>'path') = 'giphy/3o7TKSjRrfIPjeiVyM/200w.webp', 'a pack holds a GIPHY sticker, path and all');
select public.set_sticker_favourite((select id from public.t_ids where k='g1'), true);
select public.t_assert(exists (select 1 from public.my_favourite_stickers() f where f.id = (select id from public.t_ids where k='g1')), 'a GIPHY sticker can be a favourite');
-- and it sends like any sticker
select public.t_assert((public.send_sticker('11111111-1111-1111-1111-111111111111', (select id from public.t_ids where k='g1'))->'metadata'->>'path') = 'giphy/3o7TKSjRrfIPjeiVyM/200w.webp', 'it sends as a sticker with its GIPHY path');
-- signed out, no
reset role;
set role anon;
select public.t_expect_error($$select public.keep_giphy_sticker('abc', '200w.webp', 200, 150)$$, 'permission denied');
reset role;
