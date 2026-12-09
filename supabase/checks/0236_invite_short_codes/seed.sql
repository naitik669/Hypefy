-- The same people as the 0234 checks.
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

-- Between 0234 and 0236: links made the old way. owner (a0) has an unused
-- twelve-character link; kadmin (c0) has one already used once by f1.
insert into public.invite_links (code, owner_id, max_uses) values
  ('aaaaaaaaaaaa', '00000000-0000-0000-0000-0000000000a0', 5),
  ('bbbbbbbbbbbb', '00000000-0000-0000-0000-0000000000c0', 5);
insert into public.invite_claims (code, user_id) values ('bbbbbbbbbbbb', '00000000-0000-0000-0000-0000000000f1');
update public.invite_links set uses = 1 where code = 'bbbbbbbbbbbb';
