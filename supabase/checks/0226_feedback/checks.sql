-- 0226: who can send, read and triage feedback. Acts as each person in turn
-- by calling the functions and the table, never by reading the migration.
-- Each t_assert / t_expect_error raises on failure, so the run stops there.

create or replace function public.t_expect_error(sql text, pat text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then
    if sqlerrm !~* pat then raise exception 'wrong error for [%]: % (wanted %)', sql, sqlerrm, pat; end if;
    return;
  end;
  raise exception 'FAILED: expected error % for [%] but it succeeded', pat, sql;
end $$;
grant execute on function public.t_expect_error(text, text) to anon, authenticated;
create or replace function public.t_assert(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FAILED: %', what; end if; end $$;
grant execute on function public.t_assert(boolean, text) to anon, authenticated;
create table public.t_ids (k text primary key, id uuid); grant all on public.t_ids to anon, authenticated;
-- Superuser-side peek at the table, so checks can see what really landed.
create or replace function public.t_row(p_id uuid) returns public.feedback language sql security definer set search_path = public as $$
  select * from public.feedback where id = p_id $$;
grant execute on function public.t_row(uuid) to anon, authenticated;

-- ── Signed out ─────────────────────────────────────────────────────────
set role anon;
select set_config('request.jwt.claim.sub', '', false);
select public.t_expect_error($$select public.submit_feedback('idea', 'hello')$$, 'permission denied');
select public.t_expect_error($$select * from public.admin_list_feedback()$$, 'permission denied');
select public.t_expect_error($$select * from public.feedback$$, 'permission denied');
reset role;

-- ── Member a: sending ──────────────────────────────────────────────────
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
insert into public.t_ids select 'a1', public.submit_feedback('idea', '   Dark mode for Shows please  ', 'v1.2.3', 'web', 'Mozilla/5.0', '/help');
select public.t_assert((public.t_row((select id from public.t_ids where k='a1'))).body = 'Dark mode for Shows please', 'the text is stored trimmed');
select public.t_assert((public.t_row((select id from public.t_ids where k='a1'))).user_id = '00000000-0000-0000-0000-00000000000a', 'it is stored as the caller, not as anyone they name');
select public.t_assert((public.t_row((select id from public.t_ids where k='a1'))).status = 'new', 'it starts as new');
select public.t_assert((public.t_row((select id from public.t_ids where k='a1'))).platform = 'web', 'platform web is kept');
select public.t_assert((public.t_row((select id from public.t_ids where k='a1'))).from_path = '/help', 'the page it came from is kept');
insert into public.t_ids select 'a2', public.submit_feedback('bug', repeat('x', 2500), null, 'ios', repeat('u', 900), null);
select public.t_assert(char_length((public.t_row((select id from public.t_ids where k='a2'))).body) = 2000, 'text past 2000 characters is cut to 2000, not refused');
select public.t_assert((public.t_row((select id from public.t_ids where k='a2'))).platform is null, 'an unknown platform is dropped, not stored');
select public.t_assert(char_length((public.t_row((select id from public.t_ids where k='a2'))).user_agent) = 512, 'the user agent is capped at 512');
select public.t_expect_error($$select public.submit_feedback('idea', '   ')$$, 'Write something');
select public.t_expect_error($$select public.submit_feedback('idea', null)$$, 'Write something');
select public.t_expect_error($$select public.submit_feedback('complaint', 'hi')$$, 'Pick idea or bug');
select public.t_expect_error($$select public.submit_feedback(null, 'hi')$$, 'Pick idea or bug');

-- ── Member a: no way in except the function ────────────────────────────
select public.t_expect_error($$select * from public.feedback$$, 'permission denied');
select public.t_expect_error($$insert into public.feedback (user_id, kind, body) values ('00000000-0000-0000-0000-00000000000b','idea','forged')$$, 'permission denied');
select public.t_expect_error($$update public.feedback set status = 'done'$$, 'permission denied');
select public.t_expect_error($$delete from public.feedback$$, 'permission denied');
select public.t_expect_error($$select * from public.admin_list_feedback()$$, 'Not authorised');
select public.t_expect_error(format($$select public.admin_triage_feedback(%L, 'done')$$, (select id from public.t_ids where k='a1')), 'Not authorised');
select public.t_assert((public.t_row((select id from public.t_ids where k='a1'))).status = 'new', 'a refused triage changed nothing');

-- ── Rate limit: five a day ─────────────────────────────────────────────
select public.submit_feedback('idea', 'three');
select public.submit_feedback('idea', 'four');
select public.submit_feedback('idea', 'five');
select public.t_expect_error($$select public.submit_feedback('idea', 'six')$$, 'Rate limit');
-- The limit is per person: b is unaffected.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
insert into public.t_ids select 'b1', public.submit_feedback('bug', 'Upload button does nothing');

-- ── Admin z: reading ───────────────────────────────────────────────────
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000f', false);
select public.t_assert((select count(*) from public.admin_list_feedback()) = 6, 'the admin sees every piece of feedback from everyone');
select public.t_assert((select count(*) from public.admin_list_feedback(null, 'bug')) = 2, 'filtering by kind works');
select public.t_assert((select username from public.admin_list_feedback() where id = (select id from public.t_ids where k='b1')) = 'ub', 'each row names who sent it');
select public.t_assert((select id from public.admin_list_feedback(null, null, 1)) = (select id from public.t_ids where k='b1'), 'newest first, and the limit applies');
-- The admin still cannot touch the table directly: the functions are the only way.
select public.t_expect_error($$select * from public.feedback$$, 'permission denied');

-- ── Admin z: triage ────────────────────────────────────────────────────
select public.admin_triage_feedback((select id from public.t_ids where k='a1'), 'read', 'Good idea, check with Aman');
select public.t_assert((public.t_row((select id from public.t_ids where k='a1'))).status = 'read', 'triage sets the status');
select public.t_assert((public.t_row((select id from public.t_ids where k='a1'))).handled_by = '00000000-0000-0000-0000-00000000000f', 'triage records who handled it');
select public.t_assert((public.t_row((select id from public.t_ids where k='a1'))).handled_at is not null, 'triage records when');
select public.t_assert((public.t_row((select id from public.t_ids where k='a1'))).staff_note = 'Good idea, check with Aman', 'the note is stored');
select public.admin_triage_feedback((select id from public.t_ids where k='a1'), 'done');
select public.t_assert((public.t_row((select id from public.t_ids where k='a1'))).staff_note = 'Good idea, check with Aman', 'a null note leaves the existing note alone');
select public.admin_triage_feedback((select id from public.t_ids where k='a1'), 'done', '  ');
select public.t_assert((public.t_row((select id from public.t_ids where k='a1'))).staff_note is null, 'an empty note clears it');
select public.t_assert((select count(*) from public.admin_list_feedback('done')) = 1, 'filtering by status works');
select public.t_expect_error(format($$select public.admin_triage_feedback(%L, 'archived')$$, (select id from public.t_ids where k='a1')), 'Unknown status');
select public.t_expect_error($$select public.admin_triage_feedback(gen_random_uuid(), 'read')$$, 'No such feedback');

-- ── Admin rights are read from the database, not claimed ───────────────
reset role;
update public.profiles set is_admin = false where id = '00000000-0000-0000-0000-00000000000f';
set role authenticated;
select public.t_expect_error($$select * from public.admin_list_feedback()$$, 'Not authorised');
reset role;

-- ── Deleting an account takes its feedback with it ─────────────────────
delete from auth.users where id = '00000000-0000-0000-0000-00000000000b';
select public.t_assert(public.t_row((select id from public.t_ids where k='b1')) is null or (public.t_row((select id from public.t_ids where k='b1'))).id is null, 'a deleted account''s feedback is gone');
