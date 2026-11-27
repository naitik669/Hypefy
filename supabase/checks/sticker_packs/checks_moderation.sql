-- 0225: Report pack has somewhere to go. Runs after checks_packs.sql: the
-- link pack is a's and d has reported it; d is the admin in stub.sql.
reset role;
insert into public.t_ids select 'report', id from public.reports where target_type = 'sticker_pack' limit 1;
set role authenticated;

-- only an admin can look a pack up by id
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
select public.t_expect_error(format('select * from public.admin_sticker_packs(array[%L]::uuid[])', (select id from public.t_ids where k='link')), 'Not authorised');
select public.t_expect_error(format('select public.admin_remove_sticker_pack(%L)', (select id from public.t_ids where k='link')), 'Not authorised');
-- the maker cannot use the admin door either
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select public.t_expect_error(format('select public.admin_remove_sticker_pack(%L)', (select id from public.t_ids where k='link')), 'Not authorised');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', false);
select public.t_assert((select owner_id = '00000000-0000-0000-0000-00000000000a' and code = public.t_code('link') and deleted_at is null
  from public.admin_sticker_packs(array[(select id from public.t_ids where k='link')]::uuid[])), 'the admin sees which pack, its code and its maker');
select public.admin_remove_sticker_pack((select id from public.t_ids where k='link'), 'spam',
  (select id from public.t_ids where k='report'));
select public.t_expect_error(format('select public.admin_remove_sticker_pack(%L)', (select id from public.t_ids where k='link')), 'already removed');

reset role;
select public.t_assert((select deleted_at is not null from public.sticker_packs where id = (select id from public.t_ids where k='link')), 'taking it down deletes the pack');
select public.t_assert((select count(*) from public.stickers where id in ('aaaaaaaa-0000-0000-0000-000000000001','bbbbbbbb-0000-0000-0000-000000000001') and deleted_at is null) = 2, 'but not its stickers');
select public.t_assert((select count(*) from public.moderation_actions where action = 'remove' and target_type = 'sticker_pack' and target_user_id = '00000000-0000-0000-0000-00000000000a') = 1, 'it is logged once, against the maker');
select public.t_assert((select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-00000000000a' and type = 'content_removed' and target_type = 'sticker_pack') = 1, 'the maker is told');
select public.t_assert((select status from public.reports where target_type = 'sticker_pack' limit 1) = 'resolved', 'the report is resolved');
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
select public.t_assert(public.sticker_pack_by_code(public.t_code('link')) is null, 'and it no longer opens by code');
reset role;
select public.t_assert(not has_function_privilege('anon', 'public.admin_sticker_packs(uuid[])', 'execute'), 'anon cannot run the lookup');
select public.t_assert(not has_function_privilege('anon', 'public.admin_remove_sticker_pack(uuid, text, uuid)', 'execute'), 'anon cannot run the takedown');
