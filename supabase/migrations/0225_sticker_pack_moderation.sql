-- 0225: the moderation side of Report pack.
--
-- 0224 let anyone report a sticker pack (reports.target_type 'sticker_pack'),
-- but the pack tables are granted to nobody, so the admin queue could see a
-- report and nothing about what it was about: no code to open it by, no
-- maker to suspend, no way to take it down. A report you cannot act on is a
-- report that was never filed.
--
-- Two functions, both is_admin() only, the same shape as 0055's takedown:
--   admin_sticker_packs   which pack each reported id is: code, name, maker,
--                         and whether it is already down.
--   admin_remove_sticker_pack
--                         takes it out of everyone's rail (deleted_at, the
--                         same soft delete the maker's own Delete uses),
--                         logs it, tells the maker, resolves the report.
-- The stickers themselves are untouched: a pack is a list, and taking the
-- list down is what the report asked for.

create or replace function public.admin_sticker_packs(p_ids uuid[])
returns table (id uuid, code text, name text, owner_id uuid, deleted_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Not authorised' using errcode = '42501';
  end if;
  return query
    select p.id, p.code, p.name, p.owner_id, p.deleted_at
      from public.sticker_packs p
     where p.id = any(coalesce(p_ids, '{}'::uuid[]))
     limit 200;
end $$;

revoke all on function public.admin_sticker_packs(uuid[]) from public, anon;
grant execute on function public.admin_sticker_packs(uuid[]) to authenticated;

create or replace function public.admin_remove_sticker_pack(
  p_pack_id uuid,
  p_reason text default null,
  p_report_id uuid default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := (select auth.uid());
  v_owner uuid;
begin
  if not public.is_admin() then
    raise exception 'Not authorised' using errcode = '42501';
  end if;

  update public.sticker_packs
     set deleted_at = now(), updated_at = now()
   where id = p_pack_id and deleted_at is null
  returning owner_id into v_owner;

  if v_owner is null then
    raise exception 'Not found, or already removed';
  end if;

  insert into public.moderation_actions
    (actor_id, action, target_type, target_id, target_user_id, reason, report_id)
  values (v_me, 'remove', 'sticker_pack', p_pack_id, v_owner, p_reason, p_report_id);

  insert into public.notifications (user_id, actor_id, type, target_type, target_id, body)
  values (v_owner, v_me, 'content_removed', 'sticker_pack', p_pack_id,
          coalesce(p_reason, 'removed for breaking the community guidelines'));

  if p_report_id is not null then
    update public.reports set status = 'resolved' where id = p_report_id;
  end if;
end $$;

revoke all on function public.admin_remove_sticker_pack(uuid, text, uuid) from public, anon;
grant execute on function public.admin_remove_sticker_pack(uuid, text, uuid) to authenticated;
