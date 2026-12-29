-- 0229 Showcase colour and emoji.
--
-- Naitik, 3 Dec 2026: a Showcase gets free styling, a colour and an emoji
-- chosen in the Edit cover sheet. The colour is drawn as the ring round the
-- profile cover, the emoji on its corner.
--
-- Additive and safe to run twice. Nothing reads these until the app ships
-- the pickers; until then both stay null and every board looks as it does.
--
-- The colour is stored as a palette KEY ('orange', 'sky'...), not a hex
-- value, so the palette can be retuned in code without rewriting rows and
-- nobody can store an arbitrary colour. The app ignores a key it does not
-- know.

alter table public.showcases add column if not exists color text;
alter table public.showcases add column if not exists emoji text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'showcases_color_key') then
    alter table public.showcases
      add constraint showcases_color_key check (color is null or color ~ '^[a-z]{2,16}$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'showcases_emoji_len') then
    -- One emoji can be several code points (skin tones, flags, ZWJ
    -- sequences), so this bounds the bytes, not a character count.
    alter table public.showcases
      add constraint showcases_emoji_len check (emoji is null or octet_length(emoji) between 1 and 32);
  end if;
end $$;

-- Column grants follow the table today (authenticated holds UPDATE on every
-- column), but naming them keeps this working if showcases is ever moved to
-- per-column grants the way shows was in 0150.
grant select (color, emoji) on public.showcases to anon, authenticated;
grant insert (color, emoji), update (color, emoji) on public.showcases to authenticated;
