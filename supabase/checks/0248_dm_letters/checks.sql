-- What 0248 must be true of. Each check raises on failure, so the script
-- stops at the first one; the last line only prints if every one passed.
\set ON_ERROR_STOP on

-- 1. Nobody may read the letters table. The words come out of open_letter
--    or not at all.
do $$ begin
  if has_table_privilege('authenticated', 'public.letters', 'SELECT') then
    raise exception 'FAILED: authenticated can select letters';
  end if;
  if has_table_privilege('anon', 'public.letters', 'SELECT') then
    raise exception 'FAILED: anon can select letters';
  end if;
end $$;

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select public.send_letter('00000000-0000-0000-0000-000000000c01'::uuid, 'Dear you, I have started this three times.', 'love', 'love', 'gold', 'hand', '#5a1424', '[{"k":"heart","x":10,"y":20}]'::jsonb, '{"kind":"moon","x":14,"y":128}'::jsonb, false);

-- 2. The message carries the envelope, not the words: a preview or a
--    notification reading `body` must learn nothing.
do $$ declare m public.messages%rowtype; begin
  select * into m from public.messages where kind = 'letter';
  if m.body <> '' then raise exception 'FAILED: the message body is not empty: %', m.body; end if;
  if m.metadata->>'wax' <> 'gold' then raise exception 'FAILED: no wax in the metadata'; end if;
  if (m.metadata->>'opened')::boolean then raise exception 'FAILED: a new letter is already opened'; end if;
  if m.metadata->>'letter_id' is null then raise exception 'FAILED: no letter_id in the metadata'; end if;
  if m.metadata::text ilike '%started this three times%' then
    raise exception 'FAILED: the words are in the message metadata';
  end if;
  if (select last_message_id from public.conversations where id = m.conversation_id) <> m.id then
    raise exception 'FAILED: the conversation was not moved up';
  end if;
end $$;

-- 3. The sender reading their own letter back does not count as opening it.
do $$ declare j json; begin
  select public.open_letter(m.id) into j from public.messages m where m.kind = 'letter';
  if j->>'body' not like 'Dear you%' then raise exception 'FAILED: the sender cannot read it back'; end if;
  if (select opened_at from public.letters) is not null then
    raise exception 'FAILED: the sender opening it marked it opened';
  end if;
end $$;

-- 4. The recipient opening it gives the words, stamps the time, and tells
--    the sender's screen through the message.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ declare j json; begin
  select public.open_letter(m.id) into j from public.messages m where m.kind = 'letter';
  if j->>'paper' <> 'love' then raise exception 'FAILED: wrong paper'; end if;
  if (j->>'allow_save')::boolean then raise exception 'FAILED: allow_save false was not kept'; end if;
  if (select opened_at from public.letters) is null then raise exception 'FAILED: opened_at was not set'; end if;
  if not (select (metadata->>'opened')::boolean from public.messages where kind = 'letter') then
    raise exception 'FAILED: the message was not marked opened';
  end if;
end $$;

-- 5. A stranger to the conversation gets nothing.
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000ff';
do $$ declare j json; begin
  begin
    select public.open_letter(m.id) into j from public.messages m where m.kind = 'letter';
    raise exception 'FAILED: a stranger opened the letter';
  exception when others then
    if sqlerrm like 'FAILED%' then raise; end if;
  end;
end $$;

-- 6. A letter taken back cannot be opened afterwards.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
update public.messages set is_unsent = true where kind = 'letter';
do $$ declare j json; begin
  begin
    select public.open_letter(m.id) into j from public.messages m where m.kind = 'letter';
    raise exception 'FAILED: an unsent letter still opened';
  exception when others then
    if sqlerrm like 'FAILED%' then raise; end if;
  end;
end $$;

-- 7. Nonsense is refused rather than stored: no words, and a paper the app
--    has no picture for.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ declare j json; begin
  begin
    select public.send_letter('00000000-0000-0000-0000-000000000c01'::uuid, '   ', 'love', 'love', 'red', 'hand') into j;
    raise exception 'FAILED: an empty letter was sent';
  exception when others then if sqlerrm like 'FAILED%' then raise; end if; end;
  begin
    select public.send_letter('00000000-0000-0000-0000-000000000c01'::uuid, 'hello', 'glitter', 'love', 'red', 'hand') into j;
    raise exception 'FAILED: an unknown paper was stored';
  exception when others then if sqlerrm like 'FAILED%' then raise; end if; end;
end $$;

-- 8. Someone who blocked you receives no letter either.
insert into public.blocked_users values ('00000000-0000-0000-0000-00000000000b'::uuid, '00000000-0000-0000-0000-00000000000a'::uuid);
do $$ declare j json; begin
  begin
    select public.send_letter('00000000-0000-0000-0000-000000000c01'::uuid, 'hello', 'love', 'love', 'red', 'hand') into j;
    raise exception 'FAILED: a blocked sender still sent a letter';
  exception when others then if sqlerrm like 'FAILED%' then raise; end if; end;
end $$;


-- The block from check 8 has done its work; the Inbox checks need a
-- conversation that letters can still travel down.
delete from public.blocked_users;

-- 9. The Inbox lists envelopes and never the words, in either direction.
do $$
declare mid uuid; inbox json; outbox json;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
  perform set_config('role', 'authenticated', true);
  mid := ((public.send_letter('00000000-0000-0000-0000-000000000c01', 'the inbox must not carry this',
          'plain', 'love', 'red', 'hand'))->>'id')::uuid;
  outbox := public.my_letters('out');
  if json_array_length(outbox) < 1 then raise exception 'FAILED: the sender sees no sent letter'; end if;
  if outbox::text like '%must not carry this%' then raise exception 'FAILED: the Inbox carries the words'; end if;
  if outbox::text not like '%aman%' then raise exception 'FAILED: a sent letter does not say who it went to'; end if;
  if public.my_letters('in')::text like '%must not carry this%' then raise exception 'FAILED: the Inbox carries the words'; end if;
  if json_array_length(public.my_letters('in')) <> 0 then raise exception 'FAILED: a letter you sent shows up as one you received'; end if;

  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
  inbox := public.my_letters('in');
  if json_array_length(inbox) < 1 then raise exception 'FAILED: the recipient sees no letter in the Inbox'; end if;
  if inbox::text like '%must not carry this%' then raise exception 'FAILED: the Inbox carries the words'; end if;
  if (inbox->0->>'opened')::boolean then raise exception 'FAILED: an unopened letter is listed as opened'; end if;
  if inbox::text not like '%naitik%' then raise exception 'FAILED: a received letter does not say who sent it'; end if;
  if json_array_length(public.my_letters('out')) <> 0 then raise exception 'FAILED: a received letter shows up as sent'; end if;

  perform public.open_letter(mid);
  if not ((public.my_letters('in')->0->>'opened')::boolean) then raise exception 'FAILED: an opened letter is still listed as sealed'; end if;
  raise notice 'check 9 ok';
end $$;

-- 10. A stranger's Inbox holds none of it.
do $$
declare n int;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000f', true);
  n := json_array_length(public.my_letters('in')) + json_array_length(public.my_letters('out'));
  if n <> 0 then raise exception 'FAILED: a stranger sees % letters', n; end if;
  raise notice 'check 10 ok';
end $$;

select 'ALL CHECKS PASSED' as result;
