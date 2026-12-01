-- Deleting your own Shot, discarding a failed upload, replacing a Show:
-- none of it has ever removed a file from these five buckets.
--
-- shot-media, post-images, show-media, page-media and comment-images have
-- an own-folder DELETE policy and no SELECT policy. storage-api deletes as
-- the signed-in user with a DELETE that names the rows by bucket and path,
-- and Postgres applies SELECT policies to the rows a DELETE has to read. With
-- no select policy every row is invisible to its own owner, the DELETE
-- matches nothing, and storage answers success. Nothing logs it.
--
-- Measured 1 Dec 2026: 24 Shot videos (189 MB) and 26 posters in shot-media
-- that no row in any table points at, 192 MB of the 293 MB stored, several
-- of them retries of the same clip seconds apart. Reproduced on Postgres 16
-- with the live policies copied verbatim: the owner's delete returned no
-- rows and the object stayed; with the policy below it was removed.
--
-- 0196 fixed the same gap for avatars and banners, for upsert. This is the
-- same predicate as every other policy on these buckets: the caller's own
-- folder and nothing else. No new exposure: all five buckets are public, so
-- every object in them is already readable by anyone over the CDN.
--
-- Additive only. Existing files are not touched: clearing the ones already
-- stranded is a separate decision.

create policy "shot-media: own select"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'shot-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "post-images: own select"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'post-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "show-media: own select"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'show-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "page-media: own select"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'page-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "comment-images: own select"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'comment-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
