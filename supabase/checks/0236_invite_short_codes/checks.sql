create temp table t (k text primary key, v text);
grant all on t to anon, authenticated;

-- 1. The unused old link got a short code; the used one kept its code.
do $$ begin
  if exists (select 1 from public.invite_links where code = 'aaaaaaaaaaaa') then
    raise exception 'FAILED 1a: an unused twelve-character link kept its code'; end if;
  if (select code from public.invite_links where owner_id = '00000000-0000-0000-0000-0000000000a0') !~ '^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$' then
    raise exception 'FAILED 1b: the rotated link is not a short code'; end if;
  if not exists (select 1 from public.invite_links where code = 'bbbbbbbbbbbb') then
    raise exception 'FAILED 1c: a used link lost its code'; end if;
end $$;

-- 2. Fresh codes: six characters, none of 0 O 1 I, and they differ.
do $$ declare c text; seen int; begin
  for i in 1..400 loop
    c := public.new_invite_code();
    if c !~ '^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$' then raise exception 'FAILED 2a: code % has the wrong shape', c; end if;
  end loop;
  select count(distinct public.new_invite_code()) into seen from generate_series(1, 200);
  if seen < 199 then raise exception 'FAILED 2b: codes repeat (% distinct of 200)', seen; end if;
end $$;

-- 3. A member's link is a short code, and asking again gives the same one.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a0';
insert into t select 'code', code from public.my_invite();
do $$ begin
  if (select v from t where k = 'code') !~ '^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$' then
    raise exception 'FAILED 3a: my_invite gave %', (select v from t where k = 'code'); end if;
  if (select code from public.my_invite()) <> (select v from t where k = 'code') then
    raise exception 'FAILED 3b: a second call made a second link'; end if;
end $$;
reset role;
insert into t values ('typed', lower(substr((select v from t where k='code'),1,3)) || '-' || lower(substr((select v from t where k='code'),4,3)) || ' ');

-- 4. Signed out: any spelling opens it, and the preview says whose it is.
set role anon;
do $$ declare r record; begin
  if not public.invite_is_open((select v from t where k = 'typed')) then
    raise exception 'FAILED 4a: a lower-case dashed code does not open'; end if;
  if not public.invite_is_open('BBBBBBBBBBBB') then
    raise exception 'FAILED 4b: an old used link with uses left no longer opens'; end if;
  if public.invite_is_open('ZZZZZZ') then raise exception 'FAILED 4c: a made-up code opens'; end if;
  select * into r from public.invite_preview((select v from t where k = 'typed'));
  if r.username is distinct from 'owner' or r.kind <> 'member' or not r.open or r.max_uses <> 5 then
    raise exception 'FAILED 4d: preview gave %', row_to_json(r); end if;
  if exists (select 1 from public.invite_preview('ZZZZZZ')) then raise exception 'FAILED 4e: preview of a made-up code returned a row'; end if;
  begin perform public.new_invite_code(); raise exception 'FAILED 4f: anon can call new_invite_code';
  exception when insufficient_privilege then null; end;
  begin perform public.make_invite_link(null, null, 50); raise exception 'FAILED 4g: anon can call make_invite_link';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- 5. A new account claims with the typed spelling.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f2';
do $$ begin
  if not public.claim_invite((select v from t where k = 'typed')) then raise exception 'FAILED 5a: claim with a typed code failed'; end if;
end $$;
reset role;
do $$ begin
  if (select uses from public.invite_links where code = (select v from t where k = 'code')) <> 1 then
    raise exception 'FAILED 5b: the claim was not counted'; end if;
end $$;

-- 6. Staff: a waitlist invite is short, one use, and previews as the waitlist.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c0';
insert into t select 'wl', public.admin_invite_waitlister('00000000-0000-0000-0000-0000000000e1');
reset role;
set role anon;
do $$ declare r record; begin
  select * into r from public.invite_preview((select v from t where k = 'wl'));
  if (select v from t where k='wl') !~ '^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$' or r.kind <> 'waitlist' or r.username is not null or r.max_uses <> 1 then
    raise exception 'FAILED 6a: waitlist preview gave % for %', row_to_json(r), (select v from t where k='wl'); end if;
end $$;
reset role;

-- 6b. Once its one use is spent, the preview says it no longer opens.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f4';
do $$ begin
  if not public.claim_invite((select v from t where k = 'wl')) then raise exception 'FAILED 6b: the waitlister could not claim'; end if;
end $$;
reset role;
set role anon;
do $$ begin
  if (select open from public.invite_preview((select v from t where k = 'wl'))) then
    raise exception 'FAILED 6c: a spent invite still previews as open'; end if;
end $$;
reset role;

-- 7. A clash with an existing code is retried, not lost.
-- A sequence, because a failed insert rolls back anything written to a table.
create sequence clash_n;
grant usage on sequence clash_n to authenticated;
create or replace function public.new_invite_code() returns text language sql volatile set search_path = public as $$
  select case when nextval('clash_n') = 1 then (select v from t where k = 'code') else 'CCCCCC' end
$$;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f3';
do $$ begin
  if (select code from public.my_invite()) <> 'CCCCCC' then raise exception 'FAILED 7a: a clashing code was not retried'; end if;
  if (select max_uses from public.my_invite()) <> 5 then raise exception 'FAILED 7b: a new member link does not let in five'; end if;
end $$;
reset role;

select 'ALL CHECKS PASSED';
