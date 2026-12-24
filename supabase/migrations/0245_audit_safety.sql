-- ─────────────────────────────────────────────────────────────────────
-- Safety fixes from the end-to-end audit (24 Dec 2026).
--
-- 1. A deleted chat no longer swallows what the other person sends next.
-- 2. Blocking someone ends the follow, both ways, and keeps them out of
--    your comments, hypes and new groups.
-- 3. Comments are only readable by people who can see the post or Shot.
-- 4. Notifications go to the real owner, not to whoever the caller names.
-- 5. A sound can be saved, and one bad scheduled post stops only itself.
--
-- Safe to run twice. Apply in the SQL editor (house style: no CLI ledger).
-- ─────────────────────────────────────────────────────────────────────

begin;

-- ── 1. Deleted chats ─────────────────────────────────────────────────
-- Deleting a DM removed your membership row, so the next message was marked
-- sent and reached nobody. Who left is now written down. When a message
-- arrives the chat comes back, without anything from before you deleted it.
create table if not exists public.dm_departures (
  conversation_id  uuid not null references public.conversations(id) on delete cascade,
  user_id          uuid not null references public.profiles(id) on delete cascade,
  left_at          timestamptz not null default now(),
  request_accepted boolean not null default true,
  locked_at        timestamptz,
  hidden_at        timestamptz,
  primary key (conversation_id, user_id)
);
create index if not exists dm_departures_user_idx on public.dm_departures (user_id);
alter table public.dm_departures enable row level security;
revoke all on table public.dm_departures from anon, authenticated;

-- Everything up to here is gone, for this member only.
alter table public.conversation_members add column if not exists cleared_at timestamptz;

create or replace function public.leave_conversation(p_conversation_id uuid)
returns void
language plpgsql security definer set search_path = 'public' as $$
begin
  insert into public.dm_departures (conversation_id, user_id, left_at, request_accepted, locked_at, hidden_at)
  select cm.conversation_id, cm.user_id, clock_timestamp(), coalesce(cm.request_accepted, true), cm.locked_at, cm.hidden_at
    from public.conversation_members cm
    join public.conversations c on c.id = cm.conversation_id and c.type = 'dm'
   where cm.conversation_id = p_conversation_id
     and cm.user_id = auth.uid()
  on conflict (conversation_id, user_id) do update
    set left_at = excluded.left_at, request_accepted = excluded.request_accepted,
        locked_at = excluded.locked_at, hidden_at = excluded.hidden_at;

  delete from public.conversation_members
   where conversation_id = p_conversation_id
     and user_id = auth.uid();
end $$;

-- Puts someone back in a DM they deleted, from the moment they deleted it.
create or replace function public.return_to_dm(p_conversation_id uuid, p_user uuid)
returns void
language plpgsql security definer set search_path = 'public' as $$
begin
  with gone as (
    delete from public.dm_departures
     where conversation_id = p_conversation_id and user_id = p_user
    returning *
  )
  insert into public.conversation_members
    (conversation_id, user_id, request_accepted, read_at, cleared_at, locked_at, hidden_at)
  select conversation_id, user_id, request_accepted, left_at, left_at, locked_at, hidden_at from gone
  on conflict (conversation_id, user_id) do nothing;
end $$;
revoke all on function public.return_to_dm(uuid, uuid) from public, anon, authenticated;

create or replace function public.tg_messages_bring_back_dm()
returns trigger
language plpgsql security definer set search_path = 'public' as $$
declare v_gone uuid;
begin
  for v_gone in
    select d.user_id from public.dm_departures d
     where d.conversation_id = new.conversation_id and d.user_id <> new.sender_id
  loop
    if exists (select 1 from public.blocked_users b where b.blocker_id = v_gone and b.blocked_id = new.sender_id) then
      raise exception 'blocked';
    end if;
    perform public.return_to_dm(new.conversation_id, v_gone);
  end loop;
  return new;
end $$;
revoke all on function public.tg_messages_bring_back_dm() from public, anon, authenticated;
drop trigger if exists messages_bring_back_dm on public.messages;
create trigger messages_bring_back_dm before insert on public.messages
  for each row execute function public.tg_messages_bring_back_dm();

create or replace function public.can_read_message(p_conversation_id uuid, p_sent_at timestamptz)
returns boolean
language sql stable security definer set search_path = 'public' as $$
  select exists (
    select 1 from public.conversation_members
     where conversation_id = p_conversation_id
       and user_id = (select auth.uid())
       and (cleared_at is null or p_sent_at > cleared_at)
  );
$$;
revoke all on function public.can_read_message(uuid, timestamptz) from public;
grant execute on function public.can_read_message(uuid, timestamptz) to anon, authenticated;

drop policy if exists "messages: members read" on public.messages;
create policy "messages: members read" on public.messages for select
  using (public.can_read_message(conversation_id, created_at) and (removed_at is null or public.is_admin()));

-- DMs already down to one person: the one who left is whoever wrote there
-- and is no longer in it. What was sent before today stays deleted for them.
insert into public.dm_departures (conversation_id, user_id)
select distinct m.conversation_id, m.sender_id
  from public.messages m
  join public.conversations c on c.id = m.conversation_id and c.type = 'dm'
 where (select count(*) from public.conversation_members cm where cm.conversation_id = c.id) = 1
   and not exists (select 1 from public.conversation_members cm
                    where cm.conversation_id = c.id and cm.user_id = m.sender_id)
on conflict do nothing;

CREATE OR REPLACE FUNCTION public.get_or_create_dm(p_other uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_me uuid := auth.uid();
  v_conv uuid;
  v_accepted boolean;
  v_dm_privacy text;
begin
  if v_me is null then raise exception 'Not authenticated'; end if;
  if v_me = p_other then raise exception 'Cannot DM yourself'; end if;

  -- Either party blocking the other prevents a DM.
  if exists (select 1 from public.blocked_users
             where (blocker_id = p_other and blocked_id = v_me)
                or (blocker_id = v_me and blocked_id = p_other)) then
    raise exception 'blocked';
  end if;

  -- The chat the two of you already have, whoever has deleted it since.
  -- Only a DM: a group of two is not one.
  select c.id into v_conv
  from public.conversations c
  where c.type = 'dm'
    and (exists (select 1 from public.conversation_members m where m.conversation_id = c.id and m.user_id = v_me)
      or exists (select 1 from public.dm_departures d where d.conversation_id = c.id and d.user_id = v_me))
    and (exists (select 1 from public.conversation_members m where m.conversation_id = c.id and m.user_id = p_other)
      or exists (select 1 from public.dm_departures d where d.conversation_id = c.id and d.user_id = p_other))
  order by c.last_message_at desc
  limit 1;

  if v_conv is not null and exists (
    select 1 from public.conversation_members m where m.conversation_id = v_conv and m.user_id = p_other
  ) then
    perform public.return_to_dm(v_conv, v_me);
    return v_conv;
  end if;

  -- dm_privacy = 'following': only people the receiver follows may start a chat
  select dm_privacy into v_dm_privacy from public.profiles where id = p_other;
  if v_dm_privacy = 'following'
     and not exists (select 1 from public.follows where follower_id = p_other and following_id = v_me) then
    raise exception 'dm_restricted';
  end if;

  if v_conv is not null then
    -- They had deleted it. It comes back for both, without what each cleared.
    perform public.return_to_dm(v_conv, v_me);
    perform public.return_to_dm(v_conv, p_other);
    return v_conv;
  end if;

  insert into public.conversations default values returning id into v_conv;

  -- Receiver accepts automatically only if they already follow the sender.
  v_accepted := exists (select 1 from public.follows where follower_id = p_other and following_id = v_me);

  insert into public.conversation_members (conversation_id, user_id, request_accepted)
    values (v_conv, v_me, true), (v_conv, p_other, v_accepted);
  return v_conv;
end; $function$;

-- ── 2. Blocking ──────────────────────────────────────────────────────
-- A trigger, so every way of blocking someone does the same.
create or replace function public.tg_block_ends_follow()
returns trigger
language plpgsql security definer set search_path = 'public' as $$
begin
  delete from public.follows
   where (follower_id = new.blocker_id and following_id = new.blocked_id)
      or (follower_id = new.blocked_id and following_id = new.blocker_id);
  delete from public.follow_requests
   where (requester_id = new.blocker_id and target_id = new.blocked_id)
      or (requester_id = new.blocked_id and target_id = new.blocker_id);
  delete from public.close_friends
   where (user_id = new.blocker_id and friend_id = new.blocked_id)
      or (user_id = new.blocked_id and friend_id = new.blocker_id);
  return new;
end $$;
revoke all on function public.tg_block_ends_follow() from public, anon, authenticated;
drop trigger if exists block_ends_follow on public.blocked_users;
create trigger block_ends_follow after insert on public.blocked_users
  for each row execute function public.tg_block_ends_follow();

-- People blocked before today.
delete from public.follows f using public.blocked_users b
 where (f.follower_id = b.blocker_id and f.following_id = b.blocked_id)
    or (f.follower_id = b.blocked_id and f.following_id = b.blocker_id);
delete from public.follow_requests r using public.blocked_users b
 where (r.requester_id = b.blocker_id and r.target_id = b.blocked_id)
    or (r.requester_id = b.blocked_id and r.target_id = b.blocker_id);
delete from public.close_friends c using public.blocked_users b
 where (c.user_id = b.blocker_id and c.friend_id = b.blocked_id)
    or (c.user_id = b.blocked_id and c.friend_id = b.blocker_id);

-- Whose post, Shot, Show or comment this is.
create or replace function public.owner_of(p_kind text, p_id uuid)
returns uuid
language sql stable security definer set search_path = 'public' as $$
  select case p_kind
    when 'post'    then (select user_id from public.posts where id = p_id)
    when 'shot'    then (select user_id from public.shots where id = p_id)
    when 'show'    then (select user_id from public.shows where id = p_id)
    when 'comment' then (select user_id from public.comments where id = p_id)
  end;
$$;
revoke all on function public.owner_of(text, uuid) from public, anon, authenticated;

-- The checked functions run past row security, so commenting on or hyping
-- something you cannot see has to be refused here.
create or replace function public.tg_refuse_unseen()
returns trigger
language plpgsql security definer set search_path = 'public' as $$
declare
  v_me uuid := (select auth.uid());
  v_kind text;
  v_id uuid;
  v_owner uuid;
  v_audience text;
begin
  if v_me is null then return new; end if;
  if tg_table_name = 'comments' then
    v_kind := case when new.post_id is not null then 'post' else 'shot' end;
    v_id := coalesce(new.post_id, new.shot_id);
  else
    v_kind := new.target_type;
    v_id := new.target_id;
    if v_kind = 'comment' then
      -- Whoever wrote the comment, then the post it is on.
      if public.owner_of('comment', v_id) in (select public.blocked_either_way()) then
        raise exception 'Not available';
      end if;
      select case when c.post_id is not null then 'post' else 'shot' end, coalesce(c.post_id, c.shot_id)
        into v_kind, v_id from public.comments c where c.id = v_id;
    end if;
  end if;

  v_owner := public.owner_of(v_kind, v_id);
  if v_owner is null or v_owner = v_me then return new; end if;
  if v_owner in (select public.blocked_either_way()) then raise exception 'Not available'; end if;
  if v_kind = 'show' then
    if not public.can_see_show(v_id) then raise exception 'Not available'; end if;
    return new;
  end if;
  if not public.can_see_profile(v_owner) then raise exception 'Not available'; end if;
  if v_kind = 'shot' then
    select audience into v_audience from public.shots where id = v_id;
    if v_audience <> 'everyone' and not public.is_hyper_of(v_owner) then raise exception 'Not available'; end if;
  end if;
  return new;
end $$;
revoke all on function public.tg_refuse_unseen() from public, anon, authenticated;
drop trigger if exists comments_refuse_unseen on public.comments;
create trigger comments_refuse_unseen before insert on public.comments
  for each row execute function public.tg_refuse_unseen();
drop trigger if exists hypes_refuse_unseen on public.hypes;
create trigger hypes_refuse_unseen before insert on public.hypes
  for each row execute function public.tg_refuse_unseen();

CREATE OR REPLACE FUNCTION public.create_group(p_title text, p_member_ids uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_me uuid := auth.uid();
  v_conv uuid;
begin
  if v_me is null then raise exception 'Not authenticated'; end if;
  -- Nobody is put in a room with someone they blocked, or who blocked them.
  p_member_ids := array(
    select distinct x from unnest(p_member_ids) as x
     where x <> v_me and x not in (select public.blocked_either_way())
  );
  if coalesce(array_length(p_member_ids, 1), 0) < 1 then
    raise exception 'Add at least one member';
  end if;

  insert into public.conversations (type, title, created_by)
  values ('group', nullif(btrim(p_title), ''), v_me)
  returning id into v_conv;

  -- creator is admin
  insert into public.conversation_members (conversation_id, user_id, role)
  values (v_conv, v_me, 'admin');

  -- add selected members (deduped, never the creator)
  insert into public.conversation_members (conversation_id, user_id, role)
  select distinct v_conv, x, 'member'
  from unnest(p_member_ids) as x
  where x <> v_me
  on conflict (conversation_id, user_id) do nothing;

  return v_conv;
end;
$function$;

-- ── 3. Who can read a comment ────────────────────────────────────────
-- Asking posts and shots applies their own rules, so a private account, a
-- Hype buddies Shot and a removed post are all covered, now and later.
drop policy if exists "comments: anyone can read non-deleted" on public.comments;
create policy "comments: anyone can read non-deleted" on public.comments for select
  using (
    (deleted_at is null or user_id = (select auth.uid()))
    and (removed_at is null or user_id = (select auth.uid()) or public.is_admin())
    and (
      user_id = (select auth.uid())
      or public.is_admin()
      or exists (select 1 from public.posts p where p.id = post_id)
      or exists (select 1 from public.shots s where s.id = shot_id)
    )
  );

-- ── 4. Notifications go to the real owner ────────────────────────────
CREATE OR REPLACE FUNCTION public.toggle_hype(p_target_type text, p_target_id uuid, p_owner_id uuid DEFAULT NULL::uuid)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user    uuid := auth.uid();
  v_exists  uuid;
  v_hyped   boolean;
  v_count   int := 0;
  v_owner   uuid;
begin
  if v_user is null then raise exception 'Not authenticated'; end if;

  -- Looked up, never taken from the caller. p_owner_id is ignored, and stays
  -- only because both apps still send it.
  v_owner := public.owner_of(p_target_type, p_target_id);

  select id into v_exists
  from public.hypes
  where user_id = v_user and target_type = p_target_type and target_id = p_target_id;

  if v_exists is not null then
    delete from public.hypes where id = v_exists;
    v_hyped := false;
  else
    insert into public.hypes (user_id, target_type, target_id) values (v_user, p_target_type, p_target_id);
    v_hyped := true;

    if v_owner is not null and v_owner <> v_user then
      insert into public.notifications (user_id, actor_id, type, target_type, target_id, body)
      values (v_owner, v_user,
              case p_target_type
                when 'post' then 'hype_post'
                when 'comment' then 'hype_comment'
                when 'show' then 'hype_show'
                else 'hype_shot' end,
              p_target_type, p_target_id,
              case p_target_type
                when 'comment' then 'hyped your comment'
                when 'shot'    then 'hyped your Shot'
                when 'show'    then 'hyped your Show'
                else 'hyped your post' end)
      on conflict do nothing;
    end if;
  end if;

  select count(*) into v_count
  from public.hypes
  where target_type = p_target_type and target_id = p_target_id;

  if p_target_type = 'post' then
    update public.posts set hype_count = v_count where id = p_target_id;
  elsif p_target_type = 'shot' then
    update public.shots set hype_count = v_count where id = p_target_id;
  elsif p_target_type = 'show' then
    update public.shows set hype_count = v_count where id = p_target_id;
  elsif p_target_type = 'comment' then
    update public.comments set hype_count = v_count where id = p_target_id;
  end if;

  return json_build_object('hyped', v_hyped, 'hype_count', v_count);
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_comment(p_post_id uuid, p_body text, p_owner_id uuid DEFAULT NULL::uuid, p_parent_id uuid DEFAULT NULL::uuid, p_image_url text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user uuid := auth.uid();
  v_id   uuid;
  v_parent_author uuid;
  v_owner uuid := public.owner_of('post', p_post_id);
begin
  if v_user is null then raise exception 'Not authenticated'; end if;
  if coalesce(btrim(p_body), '') = '' and p_image_url is null then
    raise exception 'Nothing to post';
  end if;
  if p_image_url is not null and not public.is_comment_image(p_image_url) then
    raise exception 'That picture is not from here';
  end if;

  insert into public.comments (post_id, user_id, body, parent_id, image_url)
  values (p_post_id, v_user, coalesce(trim(p_body), ''), p_parent_id, p_image_url)
  returning id into v_id;

  update public.posts set comment_count = (
    select count(*) from public.comments where post_id = p_post_id and deleted_at is null
  ) where id = p_post_id;

  if p_parent_id is null then
    -- top-level comment → notify the post owner
    if v_owner is not null and v_owner <> v_user then
      insert into public.notifications (user_id, actor_id, type, target_type, target_id, body)
      values (v_owner, v_user, 'comment_post', 'post', p_post_id, 'commented on your post')
      on conflict do nothing;
    end if;
  else
    -- reply → notify the parent comment's author
    select user_id into v_parent_author from public.comments where id = p_parent_id;
    if v_parent_author is not null and v_parent_author <> v_user then
      insert into public.notifications (user_id, actor_id, type, target_type, target_id, body)
      values (v_parent_author, v_user, 'comment_reply', 'post', p_post_id, 'replied to your comment')
      on conflict do nothing;
    end if;
  end if;

  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_shot_comment(p_shot_id uuid, p_body text, p_owner_id uuid DEFAULT NULL::uuid, p_parent_id uuid DEFAULT NULL::uuid, p_image_url text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user uuid := auth.uid();
  v_id   uuid;
  v_parent_author uuid;
  v_owner uuid := public.owner_of('shot', p_shot_id);
begin
  if v_user is null then raise exception 'Not authenticated'; end if;
  if coalesce(btrim(p_body), '') = '' and p_image_url is null then
    raise exception 'Nothing to post';
  end if;
  if p_image_url is not null and not public.is_comment_image(p_image_url) then
    raise exception 'That picture is not from here';
  end if;

  insert into public.comments (shot_id, user_id, body, parent_id, image_url)
  values (p_shot_id, v_user, coalesce(trim(p_body), ''), p_parent_id, p_image_url)
  returning id into v_id;

  update public.shots set comment_count = (
    select count(*) from public.comments where shot_id = p_shot_id and deleted_at is null
  ) where id = p_shot_id;

  if p_parent_id is null then
    if v_owner is not null and v_owner <> v_user then
      insert into public.notifications (user_id, actor_id, type, target_type, target_id, body)
      values (v_owner, v_user, 'comment_shot', 'shot', p_shot_id, 'commented on your Shot')
      on conflict do nothing;
    end if;
  else
    select user_id into v_parent_author from public.comments where id = p_parent_id;
    if v_parent_author is not null and v_parent_author <> v_user then
      insert into public.notifications (user_id, actor_id, type, target_type, target_id, body)
      values (v_parent_author, v_user, 'comment_reply', 'shot', p_shot_id, 'replied to your comment')
      on conflict do nothing;
    end if;
  end if;

  return v_id;
end;
$function$;

-- ── 5. Saved sounds and scheduled posts ──────────────────────────────
-- Saving is an upsert, which needs update as well as insert.
grant update on public.saved_sounds to authenticated;
drop policy if exists "saved_sounds: own update" on public.saved_sounds;
create policy "saved_sounds: own update" on public.saved_sounds for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- The same limits a post has, so a bad one is refused when it is scheduled.
alter table public.scheduled_posts drop constraint if exists scheduled_posts_caption_len;
alter table public.scheduled_posts add constraint scheduled_posts_caption_len
  check (caption is null or char_length(caption) <= 2200);
alter table public.scheduled_posts drop constraint if exists scheduled_posts_hashtags_cardinality;
alter table public.scheduled_posts add constraint scheduled_posts_hashtags_cardinality
  check (cardinality(hashtags) <= 30);

-- One at a time: a post that is refused waits, and the rest go out.
create or replace function public.publish_due_scheduled_posts()
returns integer
language plpgsql security definer set search_path = 'public' as $$
declare r public.scheduled_posts%rowtype; v_count int := 0;
begin
  for r in select * from public.scheduled_posts where scheduled_at <= now()
            order by scheduled_at for update skip locked loop
    begin
      insert into public.posts (user_id, caption, body, image_url, image_urls, hashtags,
                                mentions, track, poll, aspect_ratio, media, comments_off, created_at)
      values (r.user_id, r.caption, r.body, r.image_url, r.image_urls, r.hashtags,
              r.mentions, r.track, r.poll, r.aspect_ratio, r.media, r.comments_off, now());
      delete from public.scheduled_posts where id = r.id;
      v_count := v_count + 1;
    exception when others then
      raise warning 'scheduled post % not published: %', r.id, sqlerrm;
    end;
  end loop;
  return v_count;
end $$;

create or replace function public.publish_due_scheduled_shots()
returns integer
language plpgsql security definer set search_path = 'public' as $$
declare r public.scheduled_shots%rowtype; v_count int := 0;
begin
  for r in select * from public.scheduled_shots where scheduled_at <= now()
            order by scheduled_at for update skip locked loop
    begin
      insert into public.shots (user_id, media_url, poster_url, caption, hashtags, mentions,
                                track, duration_secs, trim_start, trim_end, audience,
                                comments_off, layers, filter, clip_volume, song_volume,
                                hide_hype_count, hide_share_count, allow_rehype, created_at)
      values (r.user_id, r.media_url, r.poster_url, r.caption, r.hashtags, r.mentions,
              r.track, r.duration_secs, r.trim_start, r.trim_end, r.audience,
              r.comments_off, r.layers, r.filter, r.clip_volume, r.song_volume,
              r.hide_hype_count, r.hide_share_count, r.allow_rehype, now());
      delete from public.scheduled_shots where id = r.id;
      v_count := v_count + 1;
    exception when others then
      raise warning 'scheduled Shot % not published: %', r.id, sqlerrm;
    end;
  end loop;
  return v_count;
end $$;

commit;
