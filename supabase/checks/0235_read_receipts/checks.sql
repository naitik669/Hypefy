\set A '''00000000-0000-0000-0000-00000000000a'''
\set H '''00000000-0000-0000-0000-0000000000b0'''
\set S '''00000000-0000-0000-0000-0000000000c0'''
\set C '''00000000-0000-0000-0000-000000000c01'''

-- 1. The backfill kept everyone's true position, and the hider's is masked.
do $$ begin
  if (select count(*) from public.conversation_members where read_at is null) <> 0 then
    raise exception 'FAILED 1a: the backfill lost a read position'; end if;
  if (select last_read_at from public.conversation_members where user_id = '00000000-0000-0000-0000-0000000000b0') is not null then
    raise exception 'FAILED 1b: a hider''s read time is still visible after the backfill'; end if;
  if (select last_read_at from public.conversation_members where user_id = '00000000-0000-0000-0000-00000000000a') is null then
    raise exception 'FAILED 1c: an ordinary reader''s read time was hidden'; end if;
end $$;

-- 2. As the sender: the hider's read time cannot be seen, by either column.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c0';
do $$ begin
  if (select last_read_at from public.conversation_members where user_id = '00000000-0000-0000-0000-0000000000b0') is not null then
    raise exception 'FAILED 2a: another member reads a hider''s last_read_at'; end if;
  if (select last_read_at from public.conversation_members where user_id = '00000000-0000-0000-0000-00000000000a') is null then
    raise exception 'FAILED 2b: another member cannot read an ordinary reader''s last_read_at'; end if;
  begin
    perform read_at from public.conversation_members limit 1;
    raise exception 'FAILED 2c: a member can select read_at';
  exception when insufficient_privilege then null; end;
  begin
    update public.conversation_members set read_at = now() where user_id = auth.uid();
    raise exception 'FAILED 2d: a member can write read_at directly';
  exception when insufficient_privilege then null; end;
  begin
    update public.conversation_members set last_read_at = now() where user_id = auth.uid();
    raise exception 'FAILED 2e: a member can write last_read_at directly';
  exception when insufficient_privilege then null; end;
end $$;
-- s sends a new message.
reset role;
insert into public.messages (conversation_id, sender_id) values (:C, :S);

-- 3. The hider opens the chat: their position moves, nobody else sees it,
--    and their own unread counts still clear.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b0';
do $$ begin
  if public.unread_dm_count() <> 1 then raise exception 'FAILED 3a: the new message is not unread for the hider'; end if;
  perform public.mark_conversation_read('00000000-0000-0000-0000-000000000c01');
  if public.unread_dm_count() <> 0 then raise exception 'FAILED 3b: the hider''s unread count did not clear'; end if;
  if (select unread_count from public.get_inbox_summary(array['00000000-0000-0000-0000-000000000c01'::uuid])) <> 0 then
    raise exception 'FAILED 3c: the inbox still counts the read message for the hider'; end if;
  if (select read_at from public.my_read_marks(array['00000000-0000-0000-0000-000000000c01'::uuid])) is null
     or (select read_at from public.my_read_marks(array['00000000-0000-0000-0000-000000000c01'::uuid])) < now() - interval '1 minute' then
    raise exception 'FAILED 3d: my_read_marks does not give the hider their own true position'; end if;
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c0';
do $$ begin
  if (select last_read_at from public.conversation_members where user_id = '00000000-0000-0000-0000-0000000000b0') is not null then
    raise exception 'FAILED 3e: reading the chat showed the hider''s read time'; end if;
  if (select count(*) from public.my_read_marks(array['00000000-0000-0000-0000-000000000c01'::uuid])) <> 1 then
    raise exception 'FAILED 3f: my_read_marks returns other members'' rows'; end if;
end $$;

-- 4. An ordinary reader's read shows to others, and unread clears.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  perform public.mark_conversation_read('00000000-0000-0000-0000-000000000c01');
  if public.unread_dm_count() <> 0 then raise exception 'FAILED 4a: the reader''s unread did not clear'; end if;
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c0';
do $$ begin
  if (select last_read_at from public.conversation_members where user_id = '00000000-0000-0000-0000-00000000000a')
     < now() - interval '1 minute' then
    raise exception 'FAILED 4b: the sender does not see the ordinary reader''s new read time'; end if;
end $$;

-- 5. Switching the setting re-derives every row, both ways.
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b0';
update public.profiles set hide_read_receipts = false where id = auth.uid();
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c0';
do $$ begin
  if (select last_read_at from public.conversation_members where user_id = '00000000-0000-0000-0000-0000000000b0') is null then
    raise exception 'FAILED 5a: turning receipts back on did not show the read time'; end if;
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update public.profiles set hide_read_receipts = true where id = auth.uid();
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c0';
do $$ begin
  if (select last_read_at from public.conversation_members where user_id = '00000000-0000-0000-0000-00000000000a') is not null then
    raise exception 'FAILED 5b: turning receipts off left the read time visible'; end if;
end $$;
reset role;
do $$ begin
  if (select read_at from public.conversation_members where user_id = '00000000-0000-0000-0000-00000000000a') is null then
    raise exception 'FAILED 5c: turning receipts off lost the true position'; end if;
end $$;

-- 7. A locked chat: the vault's unread dot clears for a hider too.
reset role;
update public.profiles set hide_read_receipts = true where id = '00000000-0000-0000-0000-0000000000b0';
update public.conversation_members set locked_at = now() where user_id = '00000000-0000-0000-0000-0000000000b0';
insert into public.messages (conversation_id, sender_id) values (:C, :S);
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b0';
do $$ begin
  if not (select unread from public.vault_overview()) then raise exception 'FAILED 7a: the vault misses a new message'; end if;
  perform public.mark_conversation_read('00000000-0000-0000-0000-000000000c01');
  if (select unread from public.vault_overview()) then raise exception 'FAILED 7b: the vault stays unread for a hider who read it'; end if;
end $$;
reset role;

-- 6. Signed out, nothing is callable.
set role anon;
do $$ begin
  begin perform public.my_read_marks(array[]::uuid[]); raise exception 'FAILED 6a: anon can call my_read_marks';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

select 'ALL CHECKS PASSED';
