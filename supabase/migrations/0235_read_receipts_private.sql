-- 0235 — "Hide read receipts" enforced by the database (8 Dec 2026 audit;
-- Naitik picked "Enforce it in the database").
--
-- Until now the setting only changed what the app drew. Every member of a
-- chat could select everyone's conversation_members.last_read_at, so anyone
-- calling the API directly saw exactly when a person who had hidden their
-- receipts read a message. Hiding a tick is not access control.
--
-- The true read position moves to read_at, which no client can select. The
-- column members can read, last_read_at, becomes what others are allowed to
-- see: read_at, or null while the reader hides receipts. A trigger keeps the
-- two in step, and a second one re-derives every row when someone switches
-- the setting either way.
--
-- Why this shape rather than revoking last_read_at: the app already reads
-- last_read_at in both directions, and this migration is run by hand at a
-- time nobody can predict. With this shape, every version of the app before
-- and after it keeps working; only a hider's own unread counts need read_at,
-- and the functions below that count unread switch to it here. The app
-- reads its own position through my_read_marks.
--
-- The rule is one-way, as the app has always drawn it: hiding yours does not
-- hide anyone else's from you.
--
-- Idempotent. Safe to run twice.

begin;

alter table public.conversation_members add column if not exists read_at timestamptz;

-- No client may read or write the true position directly. (Members select
-- through column grants on this table, and read_at is never granted.)
revoke select (read_at), update (read_at) on public.conversation_members from anon, authenticated;

create or replace function public.tg_members_read_receipt()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- A row made with a read position (none of today's functions do) keeps it.
  if tg_op = 'INSERT' and new.read_at is null then
    new.read_at := new.last_read_at;
  end if;
  new.last_read_at := case
    when coalesce((select p.hide_read_receipts from public.profiles p where p.id = new.user_id), false)
      then null
    else new.read_at
  end;
  return new;
end;
$$;
revoke all on function public.tg_members_read_receipt() from public, anon, authenticated;

drop trigger if exists members_read_receipt on public.conversation_members;
create trigger members_read_receipt
  before insert or update of read_at, last_read_at on public.conversation_members
  for each row execute function public.tg_members_read_receipt();

create or replace function public.tg_profiles_read_receipts()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Touching read_at re-runs the trigger above, which reads the new setting.
  update public.conversation_members set read_at = read_at where user_id = new.id;
  return null;
end;
$$;
revoke all on function public.tg_profiles_read_receipts() from public, anon, authenticated;

drop trigger if exists profiles_read_receipts on public.profiles;
create trigger profiles_read_receipts
  after update of hide_read_receipts on public.profiles
  for each row
  when (old.hide_read_receipts is distinct from new.hide_read_receipts)
  execute function public.tg_profiles_read_receipts();

-- Backfill, once: the true position is whatever last_read_at held, and only
-- while read_at is still empty, so a second run cannot copy a masked null
-- over a real position. The trigger then masks the hiders.
update public.conversation_members
   set read_at = last_read_at
 where read_at is null and last_read_at is not null;

-- Opening a chat moves the true position; the trigger derives the rest.
create or replace function public.mark_conversation_read(p_conversation_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null then return; end if;
  update public.conversation_members
     set read_at = now()
   where conversation_id = p_conversation_id and user_id = v_me;
end;
$$;

-- Your own read positions, true even while you hide receipts.
create or replace function public.my_read_marks(p_conversation_ids uuid[])
returns table (conversation_id uuid, read_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select m.conversation_id, m.read_at
    from public.conversation_members m
   where m.user_id = (select auth.uid())
     and m.conversation_id = any(p_conversation_ids);
$$;
revoke all on function public.my_read_marks(uuid[]) from public, anon;
grant execute on function public.my_read_marks(uuid[]) to authenticated;

-- The three unread counters, as live on 8 Dec 2026, with last_read_at
-- changed to read_at and nothing else.
create or replace function public.unread_dm_count()
returns integer
language sql
stable security definer
set search_path to 'public'
as $function$
  select count(*)::int
  from public.conversation_members cm
  join lateral (
    select m.sender_id, m.created_at
    from public.messages m
    where m.conversation_id = cm.conversation_id
    order by m.created_at desc
    limit 1
  ) last on true
  where cm.user_id = (select auth.uid())
    and cm.blocked_at is null
    and cm.muted_at is null
    and cm.locked_at is null
    and last.sender_id <> cm.user_id
    and (cm.read_at is null or last.created_at > cm.read_at);
$function$;

create or replace function public.vault_overview()
returns table(locked integer, hidden integer, unread boolean, has_pin boolean)
language sql
stable security definer
set search_path to 'public'
as $function$
  with mine as (
    select cm.conversation_id, cm.locked_at, cm.hidden_at, cm.read_at, cm.muted_at
      from public.conversation_members cm
     where cm.user_id = (select auth.uid())
       and cm.locked_at is not null
       and cm.blocked_at is null
  )
  select
    (select count(*)::int from mine where hidden_at is null),
    (select count(*)::int from mine where hidden_at is not null),
    exists (
      select 1 from mine
        join lateral (
          select m.sender_id, m.created_at from public.messages m
           where m.conversation_id = mine.conversation_id
           order by m.created_at desc limit 1
        ) last on true
       where mine.muted_at is null
         and last.sender_id <> (select auth.uid())
         and (mine.read_at is null or last.created_at > mine.read_at)
    ),
    coalesce(public.has_lock_pin('chat'), false);
$function$;

create or replace function public.get_inbox_summary(p_conversation_ids uuid[])
returns table(conversation_id uuid, last_body text, last_kind text, last_created_at timestamp with time zone, last_sender_id uuid, unread_count integer)
language sql
stable security definer
set search_path to 'public'
as $function$
  with mine as (
    select cm.conversation_id, cm.read_at, cm.locked_at
    from public.conversation_members cm
    where cm.user_id = (select auth.uid())
      and cm.conversation_id = any(p_conversation_ids)
  )
  select mine.conversation_id,
         case when mine.locked_at is not null then null else lm.body end,
         case when mine.locked_at is not null then 'locked' else lm.kind end,
         lm.created_at,
         lm.sender_id,
         coalesce(u.n, 0)
  from mine
  left join lateral (
    select m.body, m.kind, m.created_at, m.sender_id
    from public.messages m
    where m.conversation_id = mine.conversation_id
    order by m.created_at desc
    limit 1
  ) lm on true
  left join lateral (
    select count(*)::int as n
    from (
      select 1
      from public.messages m
      where m.conversation_id = mine.conversation_id
        and m.sender_id <> (select auth.uid())
        and (mine.read_at is null or m.created_at > mine.read_at)
      limit 100
    ) capped
  ) u on true;
$function$;

commit;
