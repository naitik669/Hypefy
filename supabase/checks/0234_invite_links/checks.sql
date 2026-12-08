-- o(wner) shares a link; f1..f6 are friends; old is a week-old account;
-- k is an admin; w1 is on the waitlist.
insert into public.profiles (id, username, is_admin, created_at) values
 ('00000000-0000-0000-0000-0000000000a0','owner',false,now()-interval '30 days'),
 ('00000000-0000-0000-0000-0000000000f1','f1',false,now()),('00000000-0000-0000-0000-0000000000f2','f2',false,now()),
 ('00000000-0000-0000-0000-0000000000f3','f3',false,now()),('00000000-0000-0000-0000-0000000000f4','f4',false,now()),
 ('00000000-0000-0000-0000-0000000000f5','f5',false,now()),('00000000-0000-0000-0000-0000000000f6','f6',false,now()),
 ('00000000-0000-0000-0000-0000000000b0','old',false,now()-interval '8 days'),
 ('00000000-0000-0000-0000-0000000000c0','kadmin',true,now()-interval '30 days'),
 ('00000000-0000-0000-0000-0000000000d0','wjoiner',false,now());
insert into public.waitlist (id, email) values ('00000000-0000-0000-0000-0000000000e1','w1@example.com');

create temp table t (k text primary key, v text);
grant all on t to anon, authenticated;

-- The tables are closed to clients, signed in or not.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a0';
do $$ begin
  begin perform 1 from public.invite_links; raise exception 'FAILED 0a: a member read invite_links directly';
  exception when insufficient_privilege then null; end;
  begin insert into public.invite_links (code, owner_id, max_uses) values ('aaaaaaaaaaaa', auth.uid(), 50);
        raise exception 'FAILED 0b: a member wrote their own link';
  exception when insufficient_privilege then null; end;
end $$;

-- 1. my_invite makes one link of five, and asking twice gives the same one.
insert into t select 'code', code from public.my_invite();
do $$ declare c text; n int; m int; begin
  select code, max_uses into c, m from public.my_invite();
  if c <> (select v from t where k='code') then raise exception 'FAILED 1a: a second call made a second link'; end if;
  if m <> 5 then raise exception 'FAILED 1b: max_uses %, want 5', m; end if;
  if c !~ '^[a-z0-9]{12}$' then raise exception 'FAILED 1c: code % is not 12 characters', c; end if;
end $$;
reset role;

-- 2. Signed out: the code opens the gate; a made-up one does not.
set role anon;
do $$ begin
  if not public.invite_is_open((select v from t where k='code')) then raise exception 'FAILED 2a: a fresh link does not open'; end if;
  if not public.invite_is_open(upper(' ' || (select v from t where k='code') || ' ')) then raise exception 'FAILED 2b: case or spaces matter'; end if;
  if public.invite_is_open('owner') then raise exception 'FAILED 2c: a username opened the gate'; end if;
  if public.invite_is_open('000000000000') then raise exception 'FAILED 2d: a made-up code opened the gate'; end if;
  begin perform public.claim_invite((select v from t where k='code')); raise exception 'FAILED 2e: signed out could claim';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- 3. Five friends claim; the sixth is refused and the gate shuts.
set role authenticated;
do $$ declare i int; ok boolean; begin
  for i in 1..5 loop
    perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f' || i, true);
    ok := public.claim_invite((select v from t where k='code'));
    if not ok then raise exception 'FAILED 3a: friend % was refused', i; end if;
    -- A second claim by the same person, while uses are left, does not count.
    if i = 1 and public.claim_invite((select v from t where k='code')) then
      raise exception 'FAILED 3b: one person claimed twice'; end if;
  end loop;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f6', true);
  if public.claim_invite((select v from t where k='code')) then raise exception 'FAILED 3c: a sixth claim was taken'; end if;
  if public.invite_is_open((select v from t where k='code')) then raise exception 'FAILED 3d: a used-up link still opens'; end if;
end $$;
reset role;
do $$ declare n int; begin
  select count(*) into n from public.profiles where referred_by = '00000000-0000-0000-0000-0000000000a0';
  if n <> 5 then raise exception 'FAILED 3e: % friends credited to the owner, want 5', n; end if;
  select count(*) into n from public.notifications where user_id = '00000000-0000-0000-0000-0000000000a0' and type = 'referral_joined';
  if n <> 5 then raise exception 'FAILED 3f: owner told % times, want 5', n; end if;
end $$;

-- 4. The owner sees who joined; an old account and the owner cannot claim.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a0';
do $$ declare u int; j jsonb; begin
  select uses, joined into u, j from public.my_invite();
  if u <> 5 or jsonb_array_length(j) <> 5 then raise exception 'FAILED 4a: uses % joined %', u, jsonb_array_length(j); end if;
end $$;
reset role;
insert into public.profiles (id, username, created_at) values ('00000000-0000-0000-0000-0000000000a9','owner2',now());
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a9';
delete from t where k = 'code2';
insert into t select 'code2', code from public.my_invite();
do $$ begin
  if public.claim_invite((select v from t where k='code2')) then raise exception 'FAILED 4b: an owner claimed their own link'; end if;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b0', true);
  if public.claim_invite((select v from t where k='code2')) then raise exception 'FAILED 4c: a week-old account claimed'; end if;
end $$;

-- 4d. A revoked link neither opens nor counts.
reset role;
update public.invite_links set revoked_at = now() where code = (select v from t where k='code2');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f6';
do $$ begin
  if public.invite_is_open((select v from t where k='code2')) then raise exception 'FAILED 4d: a revoked link opens'; end if;
  if public.claim_invite((select v from t where k='code2')) then raise exception 'FAILED 4e: a revoked link was claimed'; end if;
end $$;

-- 5. Waitlist: staff only, one link per person, joined once claimed.
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f2';
do $$ begin
  begin perform * from public.admin_waitlist(); raise exception 'FAILED 5a: a member read the waitlist';
  exception when insufficient_privilege then null; end;
  begin perform public.admin_invite_waitlister('00000000-0000-0000-0000-0000000000e1'); raise exception 'FAILED 5b: a member made a waitlist invite';
  exception when insufficient_privilege then null; end;
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c0';
insert into t values ('w', public.admin_invite_waitlister('00000000-0000-0000-0000-0000000000e1'));
do $$ declare r record; begin
  if public.admin_invite_waitlister('00000000-0000-0000-0000-0000000000e1') <> (select v from t where k='w') then
    raise exception 'FAILED 5c: asking twice made a second link'; end if;
  select * into r from public.admin_waitlist();
  if r.invited_at is null or r.joined then raise exception 'FAILED 5d: invited % joined %', r.invited_at, r.joined; end if;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d0', true);
  if not public.claim_invite((select v from t where k='w')) then raise exception 'FAILED 5e: the waitlister could not join'; end if;
  if public.invite_is_open((select v from t where k='w')) then raise exception 'FAILED 5f: a one-use link still opens'; end if;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c0', true);
  select * into r from public.admin_waitlist();
  if not r.joined then raise exception 'FAILED 5g: the waitlister does not show as joined'; end if;
end $$;
reset role;
do $$ begin
  if exists (select 1 from public.profiles where id = '00000000-0000-0000-0000-0000000000d0' and referred_by is not null) then
    raise exception 'FAILED 5h: a staff invite credited someone'; end if;
end $$;
select 'ALL CHECKS PASSED';
