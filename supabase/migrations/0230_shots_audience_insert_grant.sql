-- 0230: let a signed-in person choose who sees their Shot when posting it.
--
-- 0150 replaced the table-wide INSERT on public.shots with a column list.
-- 0210 then added shots.audience saying "shots grants at table level, so
-- there is no column grant to add", which 0150 had already made untrue. The
-- uploader sent `audience` on every Shot, Postgres refused the whole row
-- ("permission denied for table shots"), and no Shot posted from 20 Nov.
--
-- The app now leaves audience out for Everyone (the column default), so
-- those Shots post without this. This grant is what lets a Hype-buddies
-- Shot post. The value is still bounded by the shots_audience_known check
-- ('everyone' | 'hypers'), and RLS on insert still requires user_id to be
-- the caller. Idempotent: granting twice is a no-op.

grant insert (audience) on public.shots to authenticated;
