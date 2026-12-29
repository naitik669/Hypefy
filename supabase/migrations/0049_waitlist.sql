-- Pre-launch waitlist, written by the hypefy.chat landing page.
--
-- Run on the live database on 1 Sep 2026 and never kept in this folder; added
-- on 29 Dec 2026, word for word, because 0234 builds on it.
--
-- Deliberately does NOT use the service-role key: handing the marketing
-- site a key that bypasses RLS on every table would give a page whose only
-- job is storing emails full read/write over profiles, messages and the
-- rest. Instead anon gets exactly one capability, INSERT on this table.
--
-- There is no SELECT policy, so the list cannot be read back with the anon
-- key even though it can be written to. Reading it is a dashboard or
-- service-role job.
--
-- This does not reopen what 0027_lock_down_anon_rpcs closed: that revoked
-- anon EXECUTE on SECURITY DEFINER functions, which bypass RLS entirely.
-- A policy-governed table insert is a different mechanism.

create table if not exists public.waitlist (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  source text,
  user_agent text,
  created_at timestamptz not null default now(),
  -- Shape enforced in the database as well as the API route, so a direct
  -- anon insert cannot fill the table with junk.
  constraint waitlist_email_shape check (
    email = lower(email)
    and length(email) between 5 and 254
    and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]{2,}$'
  ),
  constraint waitlist_source_len check (source is null or length(source) <= 40),
  constraint waitlist_ua_len check (user_agent is null or length(user_agent) <= 400)
);

-- One row per person, however many times they hit the button.
create unique index if not exists waitlist_email_key on public.waitlist (email);

create index if not exists waitlist_created_at_idx on public.waitlist (created_at desc);

alter table public.waitlist enable row level security;

drop policy if exists "waitlist: anon insert" on public.waitlist;
create policy "waitlist: anon insert" on public.waitlist
  for insert to anon with check (true);

-- Table-level grants still apply on top of RLS, so be explicit: insert and
-- nothing else. No select, no update, no delete, for anyone but the
-- service role.
revoke all on public.waitlist from anon, authenticated;
grant insert on public.waitlist to anon;
