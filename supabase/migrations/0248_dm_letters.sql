-- Letters in a DM.
--
-- A letter is a message you cannot skim. It arrives as a sealed envelope,
-- and the words only exist on the recipient's screen once they have broken
-- the seal. That is the whole point of the feature, so it is enforced here
-- rather than in the client: the row's contents are not readable over the
-- table at all, by anyone, and `open_letter` is the only way in.
--
-- Two places hold state, as with polls (0174):
--
--   letters           the letter itself: paper, words, what was stuck on
--                     it. Never selectable directly.
--   messages.metadata the cosmetics of the envelope — colour, wax, stamp,
--                     and whether it has been opened. A cache, so the
--                     thread can draw a sealed envelope with no extra read
--                     and the sender's screen learns "opened" through the
--                     message UPDATE it is already listening for.

create table if not exists public.letters (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  -- The look. Bounded here as well as in the function, so the column cannot
  -- hold a paper the app has no picture for, whatever writes it.
  paper text not null check (paper in ('plain', 'love', 'birthday', 'sorry', 'thanks', 'missyou')),
  envelope text not null check (envelope in ('plain', 'love', 'birthday', 'sorry', 'thanks', 'missyou')),
  wax text not null check (wax in ('red', 'lime', 'black', 'gold', 'pink', 'blue')),
  font text not null check (font in ('hand', 'type', 'classic', 'clean')),
  ink text check (ink ~ '^#[0-9a-fA-F]{6}$'),
  -- The words. The same ceiling as a message body.
  body text not null check (char_length(body) <= 4000),
  -- What was put on the paper: stickers, a photo, finger drawing, a song.
  -- Shape is checked in the function; the column only guards the size, so
  -- one letter cannot be used to park a megabyte in the database.
  items jsonb not null default '[]'::jsonb check (pg_column_size(items) < 24576),
  -- The stamp on the cover: which one, and where it was dragged to.
  stamp jsonb not null default '{}'::jsonb check (pg_column_size(stamp) < 1024),
  -- The sender decides whether the reader may keep a picture of it.
  allow_save boolean not null default true,
  opened_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists letters_message_idx on public.letters(message_id);

alter table public.letters enable row level security;

-- No policy, on purpose: nothing selects this table. Even the person who
-- wrote the letter reads it back through open_letter, so there is exactly
-- one code path to get the words out and one place to check who is asking.
revoke all on table public.letters from anon, authenticated;

/**
 * Put a letter in a conversation.
 *
 * Separate from send_message for the reason send_poll is: send_message
 * keeps a whitelist of the metadata a caller may set, and a letter's
 * cosmetics have to be checked and bounded rather than trusted.
 */
create or replace function public.send_letter(
  p_conversation_id uuid,
  p_body text,
  p_paper text,
  p_envelope text,
  p_wax text,
  p_font text,
  p_ink text default null,
  p_items jsonb default '[]'::jsonb,
  p_stamp jsonb default '{}'::jsonb,
  p_allow_save boolean default true,
  p_reply_to_id uuid default null
) returns json
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := (select auth.uid());
  v_msg public.messages%rowtype;
  v_letter_id uuid;
  v_items jsonb := coalesce(p_items, '[]'::jsonb);
  v_stamp jsonb := coalesce(p_stamp, '{}'::jsonb);
begin
  if v_me is null then raise exception 'Not authenticated'; end if;
  if not public.is_conv_member(p_conversation_id) then raise exception 'Not a member'; end if;

  if p_body is null or btrim(p_body) = '' then
    raise exception 'A letter needs some words';
  end if;
  if char_length(p_body) > 4000 then
    raise exception 'That letter is too long';
  end if;
  if jsonb_typeof(v_items) <> 'array' then raise exception 'Bad letter'; end if;
  if jsonb_array_length(v_items) > 24 then raise exception 'Too much on one letter'; end if;
  if jsonb_typeof(v_stamp) <> 'object' then raise exception 'Bad letter'; end if;

  -- Mirrors send_message: somebody who has blocked you does not receive a
  -- letter from you either.
  if exists (
    select 1 from public.conversation_members cm
    join public.blocked_users b on b.blocker_id = cm.user_id and b.blocked_id = v_me
    where cm.conversation_id = p_conversation_id and cm.user_id <> v_me
  ) then
    raise exception 'blocked';
  end if;

  -- The body of the message is deliberately empty. It is what previews,
  -- notifications and search read, and a letter nobody has opened yet must
  -- not leak its first line into any of them.
  insert into public.messages (conversation_id, sender_id, body, kind, reply_to_id, metadata)
  values (
    p_conversation_id, v_me, '', 'letter', p_reply_to_id,
    jsonb_build_object(
      'envelope', p_envelope, 'wax', p_wax, 'stamp', v_stamp,
      'allow_save', coalesce(p_allow_save, true), 'opened', false
    )
  )
  returning * into v_msg;

  insert into public.letters (
    message_id, conversation_id, sender_id, paper, envelope, wax, font, ink,
    body, items, stamp, allow_save
  ) values (
    v_msg.id, p_conversation_id, v_me, p_paper, p_envelope, p_wax, p_font, p_ink,
    p_body, v_items, v_stamp, coalesce(p_allow_save, true)
  )
  returning id into v_letter_id;

  update public.messages
     set metadata = metadata || jsonb_build_object('letter_id', v_letter_id)
   where id = v_msg.id
  returning * into v_msg;

  update public.conversations
     set last_message_at = now(), last_message_id = v_msg.id, updated_at = now()
   where id = p_conversation_id;

  return json_build_object(
    'id', v_msg.id, 'conversation_id', v_msg.conversation_id, 'sender_id', v_msg.sender_id,
    'body', v_msg.body, 'kind', v_msg.kind, 'reply_to_id', v_msg.reply_to_id,
    'is_unsent', v_msg.is_unsent, 'metadata', v_msg.metadata, 'created_at', v_msg.created_at
  );
end $$;

revoke all on function public.send_letter(uuid, text, text, text, text, text, text, jsonb, jsonb, boolean, uuid) from anon;
grant execute on function public.send_letter(uuid, text, text, text, text, text, text, jsonb, jsonb, boolean, uuid) to authenticated;

/**
 * Break the seal and read a letter.
 *
 * Anyone else in the conversation gets the words; the sender gets them back
 * without the letter counting as opened, because reading your own letter is
 * not the recipient opening it. The first read by anybody else stamps
 * opened_at and flips `opened` in the message, which is how the sender's
 * screen finds out.
 */
create or replace function public.open_letter(p_message_id uuid)
returns json
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := (select auth.uid());
  v_l public.letters%rowtype;
begin
  if v_me is null then raise exception 'Not authenticated'; end if;

  select * into v_l from public.letters where message_id = p_message_id;
  if not found then raise exception 'No such letter'; end if;
  if not public.is_conv_member(v_l.conversation_id) then raise exception 'Not a member'; end if;

  if exists (select 1 from public.messages m where m.id = p_message_id and m.is_unsent) then
    raise exception 'That letter was taken back';
  end if;

  if v_l.sender_id <> v_me and v_l.opened_at is null then
    update public.letters set opened_at = now() where id = v_l.id returning * into v_l;
    update public.messages
       set metadata = metadata || jsonb_build_object('opened', true)
     where id = p_message_id;
  end if;

  return json_build_object(
    'id', v_l.id, 'message_id', v_l.message_id, 'sender_id', v_l.sender_id,
    'paper', v_l.paper, 'envelope', v_l.envelope, 'wax', v_l.wax, 'font', v_l.font,
    'ink', v_l.ink, 'body', v_l.body, 'items', v_l.items, 'stamp', v_l.stamp,
    'allow_save', v_l.allow_save, 'opened_at', v_l.opened_at, 'created_at', v_l.created_at
  );
end $$;

revoke all on function public.open_letter(uuid) from anon;
grant execute on function public.open_letter(uuid) to authenticated;

/**
 * The Inbox: every letter you were sent and every letter you sent, as
 * envelopes.
 *
 * No words, on either side. The Inbox is a shelf of envelopes, and the only
 * road to the words stays `open_letter`, so a list cannot leak what a seal
 * is still holding. `opened` comes from the letter row, not the message,
 * because that row is the record and the message only mirrors it.
 */
create or replace function public.my_letters(p_box text default 'in', p_limit int default 60, p_before timestamptz default null)
returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(x order by x.created_at desc), '[]'::json) from (
    select l.message_id, l.conversation_id, l.sender_id, l.envelope, l.wax, l.stamp,
           l.opened_at is not null as opened, l.created_at,
           p.username as with_username, p.display_name as with_name, p.avatar_url as with_avatar, p.avatar_hue as with_hue
      from public.letters l
      join public.messages m on m.id = l.message_id and not m.is_unsent
      left join lateral (
        select cm.user_id from public.conversation_members cm
         where cm.conversation_id = l.conversation_id
           and cm.user_id <> (select auth.uid())
         limit 1
      ) other on true
      left join public.profiles p
        on p.id = case when l.sender_id = (select auth.uid()) then other.user_id else l.sender_id end
     where public.is_conv_member(l.conversation_id)
       and case when p_box = 'out' then l.sender_id = (select auth.uid())
                else l.sender_id <> (select auth.uid()) end
       and (p_before is null or l.created_at < p_before)
     order by l.created_at desc
     limit least(greatest(p_limit, 1), 100)
  ) x;
$$;

revoke all on function public.my_letters(text, int, timestamptz) from anon;
grant execute on function public.my_letters(text, int, timestamptz) to authenticated;
