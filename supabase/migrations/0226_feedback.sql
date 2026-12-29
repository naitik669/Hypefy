-- Feedback: the private suggestion inbox (spec signed off 1 Dec 2026).
--
-- Feedback is kept apart from reports on purpose. A report is about another
-- person's content, runs against the timeframes published on /grievance,
-- and can end in a removal or a suspension. Feedback is about the app, has
-- no deadline and acts on nobody. Sharing a table would put an idea next to
-- a harassment report and blur both.
--
-- Naitik's decisions: the inbox is PRIVATE (no public board, no voting, not
-- planned for later), and only admins read it. Moderators do not: feedback
-- carries device details and free text people may put personal data in.
--
-- The table has RLS on and no policies, and no grants to anon or
-- authenticated, so nothing reaches it except the three functions below.
-- A user can send feedback but cannot read anyone's back, including their
-- own (no screen shows it, so no read path exists). Suspended accounts can
-- still send it: it is a channel to us, not a post.

create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('idea', 'bug')),
  body text not null check (char_length(body) between 1 and 2000),
  build text check (char_length(build) <= 64),
  platform text check (platform in ('web', 'android')),
  user_agent text check (char_length(user_agent) <= 512),
  from_path text check (char_length(from_path) <= 512),
  status text not null default 'new' check (status in ('new', 'read', 'done', 'wont_do')),
  staff_note text check (char_length(staff_note) <= 1000),
  handled_by uuid references public.profiles(id) on delete set null,
  handled_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists feedback_inbox_idx on public.feedback (status, created_at desc);
create index if not exists feedback_user_idx on public.feedback (user_id);

alter table public.feedback enable row level security;
revoke all on public.feedback from anon, authenticated;

-- Send feedback. Text past 2000 characters is cut, not refused, the same
-- rule reports use for their details. Five a day per person.
create or replace function public.submit_feedback(
  p_kind text,
  p_body text,
  p_build text default null,
  p_platform text default null,
  p_user_agent text default null,
  p_from_path text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := (select auth.uid());
  v_body text := left(btrim(coalesce(p_body, '')), 2000);
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'Sign in to send feedback.' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('idea', 'bug') then
    raise exception 'Pick idea or bug.' using errcode = '22023';
  end if;
  if v_body = '' then
    raise exception 'Write something first.' using errcode = '22023';
  end if;

  perform public.rate_limit('feedback', 5, interval '1 day');

  insert into public.feedback (user_id, kind, body, build, platform, user_agent, from_path)
  values (
    v_uid, p_kind, v_body,
    nullif(left(btrim(coalesce(p_build, '')), 64), ''),
    case when p_platform in ('web', 'android') then p_platform end,
    nullif(left(btrim(coalesce(p_user_agent, '')), 512), ''),
    nullif(left(btrim(coalesce(p_from_path, '')), 512), '')
  )
  returning id into v_id;
  return v_id;
end $$;

-- The inbox, newest first. Admin only, refused for everyone else.
create or replace function public.admin_list_feedback(
  p_status text default null,
  p_kind text default null,
  p_limit int default 100
) returns table (
  id uuid,
  kind text,
  body text,
  build text,
  platform text,
  user_agent text,
  from_path text,
  status text,
  staff_note text,
  handled_at timestamptz,
  created_at timestamptz,
  user_id uuid,
  username text,
  display_name text,
  avatar_url text,
  handled_by_username text
)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Not authorised' using errcode = '42501';
  end if;
  return query
    select f.id, f.kind, f.body, f.build, f.platform, f.user_agent, f.from_path,
           f.status, f.staff_note, f.handled_at, f.created_at,
           f.user_id, p.username, p.display_name, p.avatar_url, h.username
      from public.feedback f
      left join public.profiles p on p.id = f.user_id
      left join public.profiles h on h.id = f.handled_by
     where (p_status is null or f.status = p_status)
       and (p_kind is null or f.kind = p_kind)
     order by f.created_at desc
     limit greatest(1, least(coalesce(p_limit, 100), 500));
end $$;

-- Mark one read, done or won't do, with an optional private note. A null
-- note leaves the existing one alone; an empty one clears it. Feedback is
-- not a moderation event, so this writes handled_by/handled_at rather than
-- a moderation_actions row.
create or replace function public.admin_triage_feedback(
  p_id uuid,
  p_status text,
  p_note text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare v_me uuid := (select auth.uid());
begin
  if not public.is_admin() then
    raise exception 'Not authorised' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('new', 'read', 'done', 'wont_do') then
    raise exception 'Unknown status %', p_status using errcode = '22023';
  end if;

  update public.feedback
     set status = p_status,
         staff_note = case when p_note is null then staff_note
                           else nullif(left(btrim(p_note), 1000), '') end,
         handled_by = v_me,
         handled_at = now()
   where id = p_id;

  if not found then
    raise exception 'No such feedback' using errcode = 'P0002';
  end if;
end $$;

revoke all on function public.submit_feedback(text, text, text, text, text, text) from public, anon;
revoke all on function public.admin_list_feedback(text, text, int) from public, anon;
revoke all on function public.admin_triage_feedback(uuid, text, text) from public, anon;
grant execute on function public.submit_feedback(text, text, text, text, text, text) to authenticated;
grant execute on function public.admin_list_feedback(text, text, int) to authenticated;
grant execute on function public.admin_triage_feedback(uuid, text, text) to authenticated;
