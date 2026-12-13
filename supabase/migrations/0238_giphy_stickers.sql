-- 0238: keep a GIPHY sticker, so it can be a favourite or go in a pack.
--
-- 13 Dec 2026. The drawer's GIPHY shelf (PR 209) sends GIPHY stickers into
-- a chat, but a pack and a favourite hold rows of public.stickers, and a
-- GIPHY sticker had none. This gives it one, made the first time anybody
-- keeps it:
--
--   * NO OWNER, and the path "giphy/<giphy id>/<file>", e.g.
--     giphy/3o7TKSjRrfIPjeiVyM/200w.webp. The file is GIPHY's, on GIPHY's
--     CDN (https://media.giphy.com/media/<id>/<file>); nothing is copied
--     into our storage, so it costs no storage and no Supabase egress.
--   * Nobody owns it, so nobody can delete it: every stickers_own_* policy
--     matches owner_id = auth.uid(), never true for a null owner.
--   * Only keep_giphy_sticker() makes one, after checking the id and file
--     name, and the same GIPHY sticker is one row however many keep it.
--   * Anyone signed in may use one (can_see_sticker below), as anyone can
--     find it on GIPHY.

alter table public.stickers alter column owner_id drop not null;

alter table public.stickers drop constraint if exists stickers_path_check;
alter table public.stickers add constraint stickers_path_check check (
  path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|webp)$'
  or path ~ '^giphy/[A-Za-z0-9]{1,64}/[a-z0-9_]{1,32}\.(webp|gif)$'
);

-- An owned sticker's file is in its owner's folder, as before. A GIPHY
-- sticker has no owner and a GIPHY path. Neither can wear the other's
-- shape: a user's own insert sets owner_id to themselves, and a GIPHY path
-- then fails here.
alter table public.stickers drop constraint if exists stickers_path_is_owners;
alter table public.stickers add constraint stickers_path_is_owners check (
  (owner_id is not null and split_part(path, '/', 1) = owner_id::text)
  or (owner_id is null and path ~ '^giphy/')
);

create or replace function public.keep_giphy_sticker(p_giphy_id text, p_file text, p_width int, p_height int)
returns json
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := (select auth.uid());
  v_path text;
  v_row public.stickers%rowtype;
begin
  if v_me is null then raise exception 'Not authenticated'; end if;
  if coalesce(p_giphy_id, '') !~ '^[A-Za-z0-9]{1,64}$' or coalesce(p_file, '') !~ '^[a-z0-9_]{1,32}\.(webp|gif)$' then
    raise exception 'Not a GIPHY sticker';
  end if;
  v_path := 'giphy/' || p_giphy_id || '/' || p_file;
  select * into v_row from public.stickers where path = v_path;
  if v_row.id is null then
    if coalesce(p_width, 0) not between 1 and 1024 or coalesce(p_height, 0) not between 1 and 1024 then
      raise exception 'Not a GIPHY sticker';
    end if;
    -- Only making a new row is counted: keeping one that exists costs nothing.
    perform public.rate_limit('giphy_keep', 60, interval '1 hour');
    insert into public.stickers (owner_id, path, edge, width, height)
      values (null, v_path, 'clean', p_width, p_height)
      on conflict (path) do nothing;
    select * into v_row from public.stickers where path = v_path;
  end if;
  if v_row.deleted_at is not null then raise exception 'No such sticker'; end if;
  return json_build_object('id', v_row.id, 'path', v_row.path, 'edge', v_row.edge, 'width', v_row.width, 'height', v_row.height);
end $$;

revoke all on function public.keep_giphy_sticker(text, text, int, int) from public, anon;
grant execute on function public.keep_giphy_sticker(text, text, int, int) to authenticated;

-- Who may use a sticker: everything 0224 said, plus every ownerless
-- (GIPHY) sticker, for anyone signed in. This is what lets one go into
-- your own pack and be a favourite.
create or replace function public.can_see_sticker(p_sticker_id uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.stickers s
     where s.id = p_sticker_id
       and s.deleted_at is null
       and (
         s.owner_id is null
         or s.owner_id = (select auth.uid())
         or exists (
           select 1 from public.sticker_favourites f
            where f.user_id = (select auth.uid()) and f.sticker_id = s.id
         )
         or exists (
           select 1 from public.messages m
             join public.conversation_members cm
               on cm.conversation_id = m.conversation_id
              and cm.user_id = (select auth.uid())
            where m.kind = 'sticker'
              and (m.metadata->>'sticker_id') = s.id::text
              and m.is_unsent = false
              and m.removed_at is null
         )
         or exists (
           select 1 from public.sticker_pack_items i
             join public.sticker_packs p on p.id = i.pack_id and p.deleted_at is null
            where i.sticker_id = s.id
              and (
                p.owner_id = (select auth.uid())
                or exists (
                  select 1 from public.sticker_pack_saves v
                   where v.pack_id = p.id and v.user_id = (select auth.uid())
                )
              )
         )
       )
  );
$$;

revoke all on function public.can_see_sticker(uuid) from public, anon;
grant execute on function public.can_see_sticker(uuid) to authenticated;
