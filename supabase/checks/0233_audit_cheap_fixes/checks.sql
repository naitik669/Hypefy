-- People: a(lice) comments, d(ave) owns the post, b(ob) and c(arol) are
-- mentioned, x is blocked by alice, n says nobody may mention them, p wrote
-- the parent comment, s is suspended, e's suspension has ended. Admins: k, m.
insert into public.profiles (id, username, is_admin, mention_privacy, suspended_at, suspended_until, profile_tags) values
 ('00000000-0000-0000-0000-00000000000a','alice',false,'everyone',null,null,'{music}'),
 ('00000000-0000-0000-0000-00000000000b','bob',false,'everyone',null,null,'{music}'),
 ('00000000-0000-0000-0000-00000000000c','carol',false,'everyone',null,null,'{music}'),
 ('00000000-0000-0000-0000-00000000000d','dave',false,'everyone',null,null,'{music}'),
 ('00000000-0000-0000-0000-0000000000a1','xblocked',false,'everyone',null,null,'{music}'),
 ('00000000-0000-0000-0000-0000000000a2','nomention',false,'nobody',null,null,'{music}'),
 ('00000000-0000-0000-0000-0000000000a3','parent',false,'everyone',null,null,'{music}'),
 ('00000000-0000-0000-0000-0000000000a4','suspended',false,'everyone',now() - interval '1 day',null,'{music}'),
 ('00000000-0000-0000-0000-0000000000a5','served',false,'everyone',now() - interval '9 days',now() - interval '1 day','{music}'),
 ('00000000-0000-0000-0000-0000000000f1','kadmin',true,'everyone',null,null,null),
 ('00000000-0000-0000-0000-0000000000f2','madmin',true,'everyone',null,null,null);
insert into public.blocked_users values ('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-0000000000a1');
insert into public.posts values ('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-00000000000d');
insert into public.comments (id, post_id, user_id, body) values
 ('00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000a3','first');

do $$
declare n int;
begin
  -- 1. A report tells every admin, names nobody, and tells no one else.
  insert into public.reports (reporter_id, target_type, target_id)
    values ('00000000-0000-0000-0000-00000000000b','post','00000000-0000-0000-0000-0000000000b1');
  select count(*) into n from public.notifications where type = 'report_received';
  if n <> 2 then raise exception 'FAILED 1a: % admin alerts for one report, want 2', n; end if;
  select count(*) into n from public.notifications where type = 'report_received' and (actor_id is not null
    or user_id not in ('00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-0000000000f2'));
  if n <> 0 then raise exception 'FAILED 1b: an alert named the reporter or reached a non-admin'; end if;
  insert into public.message_reports (reporter_id) values ('00000000-0000-0000-0000-00000000000b');
  select count(*) into n from public.notifications where type = 'report_received';
  if n <> 4 then raise exception 'FAILED 1c: a message report sent % alerts in total, want 4', n; end if;

  -- 2. Comment mentions: only bob and carol, once each.
  insert into public.comments (post_id, parent_id, user_id, body) values (
    '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1',
    '00000000-0000-0000-0000-00000000000a',
    '@bob and @Carol and @bob again, @dave @alice @xblocked @nomention @parent mail me at x@served @nobodyreal');
  select count(*) into n from public.notifications where type = 'mention_comment';
  if n <> 2 then raise exception 'FAILED 2a: % mention notifications, want 2 (bob, carol)', n; end if;
  select count(*) into n from public.notifications where type = 'mention_comment'
    and user_id in ('00000000-0000-0000-0000-00000000000b','00000000-0000-0000-0000-00000000000c')
    and actor_id = '00000000-0000-0000-0000-00000000000a' and target_type = 'comment';
  if n <> 2 then raise exception 'FAILED 2b: the two went to the wrong people or point at the wrong thing'; end if;
  insert into public.comments (post_id, user_id, body) values ('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-00000000000a','no names here');
  select count(*) into n from public.notifications where type = 'mention_comment';
  if n <> 2 then raise exception 'FAILED 2c: a comment with no names notified someone'; end if;

  -- 5. The empty job is gone and the others stay.
  select count(*) into n from cron.job where jobname = 'deliver-countdown-reminders';
  if n <> 0 then raise exception 'FAILED 5a: countdown job still scheduled'; end if;
  select count(*) into n from cron.job;
  if n <> 1 then raise exception 'FAILED 5b: another job was removed'; end if;
end $$;

-- 3. As the owner: the removal columns refuse, the ordinary ones still work.
insert into public.showcases (id, user_id, title, removed_at, removed_by)
  values ('00000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-00000000000a','Board', now(), '00000000-0000-0000-0000-0000000000f1');
insert into public.showcase_items (id, showcase_id, kind, removed_at) values ('00000000-0000-0000-0000-0000000000e2','00000000-0000-0000-0000-0000000000e1','show', now());
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update public.showcases set title = 'Renamed' where id = '00000000-0000-0000-0000-0000000000e1';
update public.showcase_items set position = 2 where id = '00000000-0000-0000-0000-0000000000e2';
insert into public.showcases (user_id, title) values ('00000000-0000-0000-0000-00000000000a','Second');
do $$ begin
  begin update public.showcases set removed_at = null where id = '00000000-0000-0000-0000-0000000000e1';
        raise exception 'FAILED 3a: owner cleared removed_at on a board';
  exception when insufficient_privilege then null; end;
  begin update public.showcases set removed_by = auth.uid() where id = '00000000-0000-0000-0000-0000000000e1';
        raise exception 'FAILED 3b: owner forged removed_by on a board';
  exception when insufficient_privilege then null; end;
  begin update public.showcase_items set removed_at = null where id = '00000000-0000-0000-0000-0000000000e2';
        raise exception 'FAILED 3c: owner cleared removed_at on an item';
  exception when insufficient_privilege then null; end;
  begin insert into public.showcases (user_id, title, removal_reason) values (auth.uid(), 'x', 'self-cleared');
        raise exception 'FAILED 3d: owner inserted a board with a removal reason';
  exception when insufficient_privilege then null; end;
end $$;

-- 4. Suggestions: the suspended account is left out, the served one is back.
do $$ declare ids uuid[]; begin
  select array_agg(id) into ids from public.get_suggested_people(50);
  if '00000000-0000-0000-0000-0000000000a4' = any(ids) then raise exception 'FAILED 4a: a suspended account was suggested'; end if;
  if not ('00000000-0000-0000-0000-0000000000a5' = any(ids)) then raise exception 'FAILED 4b: a finished suspension still hides the account'; end if;
  if not ('00000000-0000-0000-0000-00000000000b' = any(ids)) then raise exception 'FAILED 4c: ordinary suggestions vanished'; end if;
end $$;
reset role;
select 'ALL CHECKS PASSED';
