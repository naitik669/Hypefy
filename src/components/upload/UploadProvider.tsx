"use client";

import { shrinkForUpload } from "@/lib/post-image";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { hashImageFile } from "@/lib/media-hash-client";
import { useToast } from "@/components/ui/ToastProvider";
import type { Track } from "@/lib/music";
import { capturePoster } from "@/lib/video-poster";
import { trimToStore, type Trim } from "@/lib/shot-trim";
import { uploadContentType } from "@/lib/video-mime";
import { postImageUpload } from "@/lib/post-compose";
import { uploadPostPhoto, thumbInCanvas } from "@/lib/post-photo-upload";
import {
  UploadCancelled,
  isCancelled,
  uploadFailureMessage,
  worthRetrying,
} from "@/lib/upload-error";
import { coverOf, imageUrlsOf, type PostSlot } from "@/lib/post-media";
import type { PostPick } from "@/lib/post-compose";
import type { ShowAudience } from "@/lib/show-audience";
import { shotAudienceRow } from "@/lib/shot-audience-row";
import { shotSettingsRow, type ShotSettings } from "@/lib/shot-settings";
import { tagsToStore } from "@/lib/caption-tags";
import { setCommentsOff } from "@/lib/post-controls";
import { clearPending, keepPending, readPending, type PendingPost } from "@/lib/pending-upload";
import { START_PCT, creepCeiling, inFlightPercent, storedPercent } from "@/lib/upload-progress";
import { progressBucket, type PutDeps, type XhrLike } from "@/lib/storage-put";
import { createUploadLine } from "@/lib/upload-line";
import { releaseMedia } from "@/lib/media-release-client";
import { RELEASE_BUCKETS, type StoredFile } from "@hypefy/core/media-release";
import { afterFailure, heldFiles, resumeFrom, type Landed } from "@/lib/post-resume";
import { clipVolumeToStore } from "@hypefy/core/shot-playback";
import type { ShowLayer } from "@/lib/show-layers";
import { shotLayers } from "@hypefy/core/shot-layers";
import type { Json } from "@/lib/supabase/database.types";

type PostUpload = {
  userId: string;
  files: PostPick[];
  caption: string | null;
  body: string | null;
  hashtags: string[];
  mentions: string[];
  track?: Track | null;
  poll?: { options: string[] } | null;
  /** width / height the post was composed at; null for text-only posts. The
   *  feed frames the gallery with it instead of forcing every post square. */
  aspectRatio?: number | null;
  /**
   * Comments closed from the moment it exists.
   *
   * Before 0215 the only route to this was PostActionsSheet, which
   * meant posting it open and then closing it — and between those two
   * taps the post is live and open, which for the one kind of post
   * somebody most wants closed is exactly the wrong window.
   */
  commentsOff?: boolean;
  /** ISO timestamp to publish later — routes the post to scheduled_posts. */
  scheduledAt?: string | null;
  /** The files already up from a try that failed, so Retry starts after them. */
  done?: Landed[];
};

type ShotUpload = {
  userId: string;
  file: File;
  caption: string | null;
  hashtags: string[];
  mentions: string[];
  track?: Track | null;
  /** Which frame becomes the poster, in seconds. Null takes the default. */
  coverTime: number | null;
  /** Everybody who could already see you, or your Hypers. See 0210. */
  audience: ShowAudience;
  /** ISO timestamp to publish later — routes it to scheduled_shots. */
  scheduledAt?: string | null;
  /** The clip's length and the window that plays. */
  duration: number;
  trim: Trim;
  /** Comments closed from the moment it exists. See 0215.  */
  commentsOff?: boolean;
  /** Words and emoji over the clip, in the Show layer shape. See 0228. */
  layers?: ShowLayer[];
  /** How loud the clip plays under its song, 0 to 1 (0228). Ignored without a song. */
  clipVolume?: number | null;
  /** More settings (0231): hidden counts, rehypes. Only changes are written. */
  settings?: Partial<ShotSettings> | null;
};

/**
 * What failed, and enough of it to try again.
 *
 * Carries the message as well as the payload. The banner used to print
 * "Couldn't share your post." from a literal of its own, so the specific
 * reason only ever appeared in the toast — which is gone in three seconds,
 * while the banner is the thing that stays on screen.
 *
 * canRetry comes from worthRetrying: a file over the bucket ceiling or of
 * a type the bucket will not take cannot succeed on a second attempt, and
 * a Retry button there is a taunt rather than a control.
 */
type Failed = { message: string; canRetry: boolean } & (
  | { kind: "post"; post: PostUpload }
  | { kind: "shot"; shot: ShotUpload }
);

type Ctx = {
  progress: number | null;
  /** What is in flight, so each surface only shows its own kind. */
  active: "post" | "shot" | null;
  /** The last upload that failed — kept so the user can retry it. */
  failed: Failed | null;
  /** Uploads waiting their turn behind the one in flight. */
  waiting: number;
  uploadPost: (a: PostUpload) => void;
  uploadShot: (a: ShotUpload) => void;
  retryUpload: () => void;
  dismissFailed: () => void;
  /** Stop the upload in progress. See UploadCancelled for what that means. */
  cancelUpload: () => void;
};
const UploadCtx = createContext<Ctx>({
  progress: null,
  active: null,
  failed: null,
  waiting: 0,
  uploadPost: () => {},
  uploadShot: () => {},
  retryUpload: () => {},
  dismissFailed: () => {},
  cancelUpload: () => {},
});
export const useUpload = () => useContext(UploadCtx);

/**
 * Keep the perceptual hash of what was just posted, against the thing it was
 * posted to, so a takedown can block it being posted again (0157).
 *
 * Never allowed to fail the upload. The post is already live by the time
 * this runs; a fingerprint that does not write means a weaker blocklist
 * later, which is not worth showing anybody an error over.
 */
async function recordFingerprints(
  supabase: ReturnType<typeof createClient>,
  targetType: "post" | "shot",
  targetId: string,
  urls: string[],
  hashes: (string | null)[],
): Promise<void> {
  await Promise.all(
    urls.map(async (url, i) => {
      const hash = hashes[i];
      if (!hash) return;
      try {
        await supabase.rpc("claim_media", {
          p_target_type: targetType,
          p_target_id: targetId,
          p_url: url,
          p_hash: hash,
        });
      } catch {
        /* a weaker blocklist, not a failed post */
      }
    }),
  );
}

/**
 * Throw away objects an upload managed to store before it failed.
 *
 * A post with four photos that died on the fourth left three in the bucket
 * for ever: nothing referenced them, so nothing would ever clean them up,
 * and a retry wrote three more. publishShow has done this since it was
 * written — it removes the object when the insert fails — and the post and
 * Shot paths never did.
 *
 * Best effort by definition. This runs inside a catch, so it is already
 * handling a failure and must not produce another one; an orphan left
 * behind is a wasted megabyte, while a throw here would replace the real
 * error with a confusing one.
 */
async function discardUploaded(
  // Unused now that the server does the removing; kept so every caller
  // reads the same as before.
  _supabase: ReturnType<typeof createClient>,
  stored: { bucket: string; path: string }[],
): Promise<void> {
  // Through the server: a browser remove in these buckets has silently
  // removed nothing since 23 Oct 2026, which is how 20 retried Shot videos
  // were stranded. The server removes only the caller's own files that
  // nothing uses, which a file that never got its row is.
  const files = stored.filter((f): f is StoredFile => (RELEASE_BUCKETS as readonly string[]).includes(f.bucket));
  if (files.length === 0) return;
  try {
    await releaseMedia({ files });
  } catch {
    /* an orphan is a wasted megabyte; a throw here loses the real error */
  }
}

export function UploadProvider({
  children,
  userId,
}: {
  children: React.ReactNode;
  /** Whose device this is. A pending upload belongs to one account. */
  userId: string;
}) {
  const supabase = createClient();
  const router = useRouter();
  const toast = useToast();
  const [progress, setProgress] = useState<number | null>(null);
  const [active, setActive] = useState<"post" | "shot" | null>(null);
  const [failed, setFailed] = useState<Failed | null>(null);
  const trickle = useRef<ReturnType<typeof setInterval> | null>(null);
  /*
   * Set by the Cancel button, read between slots.
   *
   * A ref, not state: the upload loop is a closure that started before the
   * button was pressed, and a state value it captured would still be false
   * however many times the component re-rendered.
   */
  const cancelled = useRef(false);
  /**
   * Stops the request in flight, which `cancelled` alone cannot: it is read
   * between files, and a Shot is one file. A fresh one per upload, since an
   * aborted controller stays aborted.
   */
  const abort = useRef<AbortController | null>(null);
  /**
   * Which upload is running, counted up as each one starts. The bar is
   * cleared 700ms after an upload finishes, and with a queue the next one
   * can start inside that gap: clearing it then would hide a live bar.
   */
  const job = useRef(0);
  const hideBarSoon = () => {
    const mine = job.current;
    setTimeout(() => {
      if (job.current === mine) setProgress(null);
    }, 700);
  };
  /** Read by the restore effect, which must not interrupt a live upload. */
  const progressRef = useRef<number | null>(null);

  const cancelUpload = useCallback(() => {
    cancelled.current = true;
    abort.current?.abort();
  }, []);

  /*
   * Uploads go through putObject rather than storage.upload(), for the two
   * things fetch cannot do: report bytes while the body is in flight, and
   * stop mid-file. Same request, same bucket rules. See lib/storage-put.
   */
  const putDeps: PutDeps = {
    baseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL!,
    apiKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    getToken: async () => (await supabase.auth.getSession()).data.session?.access_token ?? null,
    makeXhr: () => new XMLHttpRequest() as unknown as XhrLike,
  };
  /**
   * A bucket for one upload. With `meter`, the bar follows its real bytes:
   * `index` is the file in flight, `expected` its size, and the first byte
   * stops the creep that was filling in for the preparation before it.
   */
  const bucketFor = (name: string, meter?: { sizes: number[]; index: number; expected: number }) =>
    progressBucket(putDeps, name, (path) => supabase.storage.from(name).getPublicUrl(path).data.publicUrl, {
      signal: abort.current?.signal,
      onBytes: meter
        ? (sent) => {
            stopTrickle();
            const fraction = meter.expected > 0 ? sent / meter.expected : 0;
            setProgress(inFlightPercent(meter.sizes, meter.index, fraction));
          }
        : undefined,
    });

  /** Throw out of the upload if the person asked it to stop. */
  const bailIfCancelled = () => {
    if (cancelled.current) throw new UploadCancelled();
  };

  // Mirrors progress so the restore effect can read it without listing
  // it as a dependency and re-running on every tick of the bar. Written in
  // an effect rather than during render, which React forbids and which the
  // refs lint rule catches.
  useEffect(() => {
    progressRef.current = progress;
  }, [progress]);

  const stopTrickle = () => { if (trickle.current) { clearInterval(trickle.current); trickle.current = null; } };
  /**
   * Keep the bar alive between real milestones, up to a ceiling.
   *
   * storage.upload() reports nothing while a request body is in flight, so
   * something has to move or the bar looks wedged. What changed is the
   * ceiling: this used to creep to 90% whatever was happening, so a bar at
   * 88% might have had one byte left or eight megabytes. The caller now says
   * where the NEXT real milestone lands and the creep stops short of it, so
   * the distance it invents is bounded by the file in flight rather than by
   * a constant.
   */
  const startTrickle = (ceiling: number) => {
    stopTrickle();
    trickle.current = setInterval(() => {
      setProgress((p) =>
        p == null || p >= ceiling ? p : p + Math.max(0.3, (ceiling - p) * 0.06),
      );
    }, 220);
  };

  const runPost = useCallback(async (a: PostUpload): Promise<void> => {
    setActive("post");
    setProgress(START_PCT);
    cancelled.current = false;
    abort.current = new AbortController();
    job.current += 1;
    // What the bar is weighted by. Taken once, before anything is sent:
      // four photos of 200KB, 200KB, 200KB and 9MB used to report three
    // quarters done with nine tenths of the bytes still to go.
    const sizes = a.files.map((f) => f.file.size);
    startTrickle(creepCeiling(sizes, 0));
    /*
     * Written down before a byte goes, so closing the app mid-upload does
     * not lose the work. Not awaited: the upload should not wait on a
     * disk, and an upload that cannot be remembered is still an upload.
     */
    const pending: PendingPost = {
      kind: "post",
      userId: a.userId,
      files: a.files,
      caption: a.caption,
      body: a.body,
      hashtags: a.hashtags,
      mentions: a.mentions,
      track: a.track ?? null,
      poll: a.poll ?? null,
      aspectRatio: a.aspectRatio ?? null,
      scheduledAt: a.scheduledAt ?? null,
      commentsOff: !!a.commentsOff,
      done: a.done ?? [],
    };
    void keepPending({ ...pending });
    // The whole files that made it up, in order, so a failure worth retrying
    // can keep them and Retry can start after them. See post-resume.
    const landed: Landed[] = [];
    // What has actually landed in the bucket, so a failure part-way through
    // can take it back out again. Outside the try so the catch can see it.
    const stored: { bucket: string; path: string }[] = [];
    try {
      // A Retry carries on from the first file that did not finish.
      const resume = resumeFrom(a.files.length, a.done);
      stored.push(...resume.stored);
      landed.push(...(a.done ?? []).slice(0, resume.start));
      if (resume.start > 0) setProgress(storedPercent(sizes, resume.start));
      // Hashed before anything is uploaded, so a picture that has already
      // been taken down is refused in a second rather than after a minute on
      // a phone uplink. A file that will not decode hashes to null, which
      // means "we do not know" and must read as "let it through": refusing
      // an upload over a decoder quirk is a far worse outcome than a miss.
      //
      // Only the photos. A clip is fingerprinted by its poster, which does
      // not exist yet — it is captured in the loop below, and checked there.
      const hashes = await Promise.all(
        a.files.map((pick) => (pick.kind === "image" ? hashImageFile(pick.file) : null)),
      );
      for (const hash of hashes) {
        if (!hash) continue;
        const { data: blocked } = await supabase.rpc("check_media", { p_hash: hash });
        if (blocked) {
          stopTrickle();
          setProgress(null);
          // Deliberately not "this matches something we removed". Describing
          // the rule is how someone works out what to change.
          toast("That image can't be posted.", "error");
          return;
        }
      }

      // Slot by slot, in the order they were picked — the order is the
      // post, so [photo, clip, photo] has to survive the upload.
      const slots: PostSlot[] = [...resume.slots];
      for (let i = resume.start; i < a.files.length; i++) {
        // Between slots. A request in flight is stopped by the abort signal
        // its bucket carries; this catches a Cancel pressed while nothing
        // was being sent (hashing, a poster, shrinking a photo).
        bailIfCancelled();
        const pick = a.files[i];
        // Where this file's own objects start in `stored`.
        const before = stored.length;
        // Re-aimed at this file's own boundary, so a small file's creep
        // covers a little and a large one's covers a lot.
        startTrickle(creepCeiling(sizes, i));

        if (pick.kind === "video") {
          const localUrl = URL.createObjectURL(pick.file);
          let posterUrl: string | null = null;
          try {
            // The poster first, before the long upload, for the reason the
            // Shot path gives: a backgrounded WebView does not decode, and
            // putting the phone down during the upload is exactly what
            // people do.
            const poster = await capturePoster(localUrl, null);
            if (poster) {
              // Checked against the blocklist like any other image, since
              // the poster is a real frame and the thing people see.
              const ph = await hashImageFile(poster);
              if (ph) {
                const { data: blocked } = await supabase.rpc("check_media", { p_hash: ph });
                if (blocked) {
                  stopTrickle();
                  setProgress(null);
                  await discardUploaded(supabase, stored);
                  toast("That video can't be posted.", "error");
                  return;
                }
              }
              const pPath = `${a.userId}/${Date.now()}-${i}-poster.jpg`;
              const { error: pErr } = await bucketFor("post-videos")
                .upload(pPath, poster, { contentType: "image/jpeg", upsert: false });
              if (!pErr) {
                stored.push({ bucket: "post-videos", path: pPath });
                posterUrl = supabase.storage.from("post-videos").getPublicUrl(pPath).data.publicUrl;
              }
            }

            const ext = pick.file.name.split(".").pop() || "mp4";
            const vPath = `${a.userId}/${Date.now()}-${i}.${ext}`;
            const { error: vErr } = await bucketFor("post-videos", { sizes, index: i, expected: pick.file.size })
              .upload(vPath, pick.file, {
                contentType: uploadContentType(pick.file, "video/mp4"),
                upsert: false,
              });
            if (vErr) throw vErr;
            stored.push({ bucket: "post-videos", path: vPath });
            const slot: PostSlot = {
              kind: "video",
              url: supabase.storage.from("post-videos").getPublicUrl(vPath).data.publicUrl,
              poster: posterUrl,
              duration: pick.duration,
              alt: pick.alt,
            };
            slots.push(slot);
            landed.push({ slot, files: stored.slice(before) });
          } finally {
            URL.revokeObjectURL(localUrl);
          }
          setProgress(storedPercent(sizes, i + 1));
          continue;
        }

        // Named and served as what it is: a photo posted in Auto is sent
        // as picked, and may be a PNG or WebP rather than a JPEG.
        const kind = postImageUpload(pick.file);
        // Shrunk first. Auto mode hands over whatever the camera made, which
        // is routinely 3-6MB; fitting it inside UPLOAD_MAX_EDGE keeps the
        // whole frame and makes the usual upload about a megabyte. Shrunk
        // before the bucket is made so the bar is measured against the bytes
        // that actually go, not the picked file's.
        const shrunk = await shrinkForUpload(pick.file);
        const photo = await uploadPostPhoto({
          bucket: bucketFor("post-images", { sizes, index: i, expected: shrunk.size }),
          userId: a.userId,
          stamp: Date.now(),
          index: i,
          body: shrunk,
          ext: kind.ext,
          contentType: kind.contentType,
          // And a small copy beside it for grids and tiles, which are most
          // of the places a post photo is drawn. See @hypefy/core/post-thumbs.
          makeThumb: thumbInCanvas,
        });
        for (const path of photo.paths) stored.push({ bucket: "post-images", path });
        if (!photo.ok) throw photo.error;
        const slot: PostSlot = {
          kind: "image",
          url: photo.url,
          alt: pick.alt,
        };
        slots.push(slot);
        landed.push({ slot, files: stored.slice(before) });
        setProgress(storedPercent(sizes, i + 1));
      }

      // The photos, in order, for every reader that predates `media`.
      const urls = imageUrlsOf(slots);

      const record = {
        user_id: a.userId,
        caption: a.caption,
        body: a.body,
        // The cover, which for a video-first post is its poster. Not
        // simply urls[0]: a post that opens with a clip would otherwise
        // have no thumbnail anywhere a grid or a share card looks, and a
        // video-only post would be blank in all of them.
        image_url: coverOf(slots),
        // NOT NULL column with a [] default — sending null breaks text-only posts.
        // Photos only, so an old reader shows what it has always shown.
        image_urls: urls,
        // The truth about what this post carries, in order. Null for a
        // text-only post rather than an empty array: nothing to describe.
        media: slots.length ? slots : null,
        hashtags: tagsToStore(a.hashtags),
        mentions: a.mentions,
        track: a.track ?? null,
        poll: a.poll ?? null,
        aspect_ratio: a.aspectRatio ?? null,
      };

      // Last chance: past this the post exists, and cancelling would mean
      // deleting something already published rather than never making it.
      bailIfCancelled();

      // Scheduled → its own table (a pg_cron job publishes it when due); the
      // feed queries never see it, so nothing else changes.
      if (a.scheduledAt) {
        const { error: insErr } = await supabase
          .from("scheduled_posts")
          // Carried rather than applied: the row in posts does not exist
          // yet, so the choice has to survive until pg_cron makes it. See 0215.
          .insert({ ...record, scheduled_at: a.scheduledAt, comments_off: !!a.commentsOff });
        if (insErr) throw insErr;
        // No fingerprints for a scheduled post: it becomes a row in `posts`
        // with a different id when pg_cron publishes it, and there is nothing
        // to attach them to until then. The pre-check above still ran.
      } else {
        const { data: created, error: insErr } = await supabase
          .from("posts")
          .insert(record)
          .select("id")
          .single();
        if (insErr) throw insErr;
        // comments_off is SELECT-only for authenticated on purpose, so this
        // goes through the definer function rather than into the insert.
        // Only when it was asked for: the column already defaults to open.
        if (a.commentsOff) await setCommentsOff(supabase, "post", created.id, true);
        // Recorded after the post exists, so a takedown can find them. Not
        // awaited as a group with the insert: a fingerprint that fails to
        // write is a weaker blocklist later, not a post that failed now.
        await recordFingerprints(supabase, "post", created.id, urls, hashes);
      }

      // It exists now, so there is nothing left to come back to. This is
      // the window the header of pending-upload describes: the row is
      // written and this has not run yet. Milliseconds, against minutes.
      void clearPending();
      stopTrickle();
      setProgress(100);
      toast(a.scheduledAt ? "Post scheduled" : "Post shared", "success");
      router.refresh();
      hideBarSoon();
    } catch (err) {
      stopTrickle();
      setProgress(null);
      // Nothing references these: the row they were for was never written,
      // or was written and failed. Leaving them is a bucket that only grows.
      // Except the whole files that landed, when Retry can still use them:
      // those wait for Retry, and go when the banner is dismissed instead.
      const retryable = !isCancelled(err) && worthRetrying(err);
      const split = afterFailure(stored, landed, retryable);
      await discardUploaded(supabase, split.discard);
      // A cancelled upload is not a failed one. No banner, and nothing
      // offering to retry the thing somebody just stopped.
      if (isCancelled(err)) {
        // Cancelling means it is not coming back on the next launch either.
        void clearPending();
        toast("Upload cancelled", "success");
        return;
      }
      const again: PostUpload = { ...a, done: split.keep };
      // Written down too, so a banner that comes back after the app closed
      // can still finish the post with them, or take them out.
      if (split.keep.length) void keepPending({ ...pending, done: split.keep });
      // Stash the payload (Files still valid) so the user can one-tap retry.
      setFailed({
        kind: "post",
        post: again,
        message: uploadFailureMessage(err, "post"),
        canRetry: retryable,
      });
      toast(uploadFailureMessage(err, "post"), "error");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, router, toast]);

  /**
   * A Shot, uploaded after you have already left the composer.
   *
   * Publishing used to hold you on a spinner for the whole file — up to 50 MB
   * on a phone — with a failure that dropped the clip entirely. This returns
   * you to the feed at once and keeps the File, so a failure is a banner with
   * a Retry rather than lost work.
   */
  const runShot = useCallback(async (a: ShotUpload): Promise<void> => {
    setActive("shot");
    setProgress(START_PCT);
    cancelled.current = false;
    abort.current = new AbortController();
    job.current += 1;
    // One file, so one boundary: the clip itself. Its poster is a fraction
    // of its size and is uploaded after, inside the same span.
    const sizes = [a.file.size];
    startTrickle(creepCeiling(sizes, 0));
    void keepPending({
      kind: "shot",
      userId: a.userId,
      file: a.file,
      caption: a.caption,
      hashtags: a.hashtags,
      mentions: a.mentions,
      track: a.track ?? null,
      coverTime: a.coverTime,
      duration: a.duration,
      trim: a.trim,
      audience: a.audience,
      scheduledAt: a.scheduledAt ?? null,
      commentsOff: !!a.commentsOff,
      clipVolume: a.clipVolume ?? null,
      settings: a.settings ?? null,
    });
    // Its own object URL: the composer that made one has already unmounted
    // and revoked it by the time the poster is captured.
    const localUrl = URL.createObjectURL(a.file);
    const stored: { bucket: string; path: string }[] = [];
    try {
      // The poster comes FIRST, before the long upload. It is drawn by
      // decoding the clip in a hidden <video>, and a backgrounded WebView
      // does not decode: capturing afterwards meant that putting the phone
      // down during a 50 MB upload — which is exactly what people do — gave
      // a Shot with no thumbnail. Nothing is sent yet, so it costs only the
      // moment it takes.
      const poster = await capturePoster(localUrl, a.coverTime);

      /*
       * The blocklist check, which only the post path has ever run.
       *
       * check_media and claim_media (0157) take a perceptual hash of an
       * image, and recordFingerprints has accepted "post" | "shot" since it
       * was written — the Shot half was simply never called. So a picture
       * taken down for good reason could be posted again as a still, or as
       * the cover of a clip, and nothing looked.
       *
       * The poster is what gets hashed. It is a real frame of the video and
       * it is the image people actually see in a grid, so it is both the
       * honest thing to fingerprint and the thing a re-upload would reuse.
       * Hashing the whole clip is a different problem — video fingerprinting
       * is not frame hashing — and is not pretended at here.
       *
       * A clip with no poster is not blocked. A null hash means "we do not
       * know", and the post path already decided that reads as let it
       * through: refusing an upload over a decoder quirk is far worse than
       * a miss.
       */
      const posterHash = poster ? await hashImageFile(poster) : null;
      if (posterHash) {
        const { data: blocked } = await supabase.rpc("check_media", { p_hash: posterHash });
        if (blocked) {
          stopTrickle();
          setProgress(null);
          toast("That video can't be posted.", "error");
          return;
        }
      }

      bailIfCancelled();
      const ext = a.file.name.split(".").pop() || "webm";
      const path = `${a.userId}/${Date.now()}.${ext}`;
      const { error: upErr } = await bucketFor("shot-media", { sizes, index: 0, expected: a.file.size })
        .upload(path, a.file, { contentType: uploadContentType(a.file), upsert: false });
      if (upErr) throw upErr;
      stored.push({ bucket: "shot-media", path });
      setProgress(storedPercent(sizes, 1));
      const mediaUrl = supabase.storage.from("shot-media").getPublicUrl(path).data.publicUrl;

      // Best effort: a Shot with no poster still plays, so a failure here
      // must not cost the upload that has already succeeded.
      let posterUrl: string | null = null;
      if (poster) {
        const posterPath = `${a.userId}/${Date.now()}-poster.jpg`;
        const { error: pErr } = await bucketFor("shot-media")
          .upload(posterPath, poster, { contentType: "image/jpeg" });
        if (!pErr) {
          stored.push({ bucket: "shot-media", path: posterPath });
          posterUrl = supabase.storage.from("shot-media").getPublicUrl(posterPath).data.publicUrl;
        }
      }

      bailIfCancelled();

      /*
       * Scheduled goes to its own table, as a post's does (0017). The clip
       * and its poster are already uploaded and stay uploaded: a phone that
       * is off at the scheduled minute cannot send fifty megabytes, so
       * deferring the FILE would mean a scheduled Shot that silently never
       * happened. Only the row waits.
       *
       * No fingerprints, for the reason the post path gives: it becomes a
       * row in shots with a different id when pg_cron publishes it, and
       * there is nothing to attach them to until then. The blocklist check
       * above has already run.
       */
      if (a.scheduledAt) {
        const { error: schErr } = await supabase.from("scheduled_shots").insert({
          user_id: a.userId,
          media_url: mediaUrl,
          poster_url: posterUrl,
          caption: a.caption,
          hashtags: tagsToStore(a.hashtags),
          mentions: a.mentions,
          track: a.track ?? null,
          duration_secs: a.duration > 0 ? Number(a.duration.toFixed(3)) : null,
          audience: a.audience,
          scheduled_at: a.scheduledAt,
          comments_off: !!a.commentsOff,
          ...trimToStore(a.trim, a.duration),
          ...decorOf(a),
          ...mixOf(a),
          ...shotSettingsRow(a.settings),
        });
        if (schErr) throw schErr;
        void clearPending();
        stopTrickle();
        setProgress(100);
        toast("Shot scheduled", "success");
        router.refresh();
        hideBarSoon();
        return;
      }

      const { data: createdShot, error: insErr } = await supabase.from("shots").insert({
        user_id: a.userId,
        media_url: mediaUrl,
        caption: a.caption,
        poster_url: posterUrl,
        track: a.track ?? null,
        hashtags: tagsToStore(a.hashtags),
        mentions: a.mentions,
        duration_secs: a.duration > 0 ? Number(a.duration.toFixed(3)) : null,
        ...shotAudienceRow(a.audience),
        ...trimToStore(a.trim, a.duration),
        ...decorOf(a),
        ...mixOf(a),
        ...shotSettingsRow(a.settings),
      }).select("id").single();
      if (insErr) throw insErr;

      // Through the definer function: comments_off is SELECT-only for
      // authenticated, and only touched when it was actually asked for.
      if (a.commentsOff) await setCommentsOff(supabase, "shot", createdShot.id, true);

      // Recorded against the Shot now it exists, so a later takedown can
      // find it — the same arrangement the post path has had since 0157.
      if (createdShot && posterUrl) {
        await recordFingerprints(supabase, "shot", createdShot.id, [posterUrl], [posterHash]);
      }

      void clearPending();
      stopTrickle();
      setProgress(100);
      toast("Shot posted", "success");
      router.refresh();
      hideBarSoon();
    } catch (err) {
      stopTrickle();
      setProgress(null);
      // A clip that uploaded and then failed to insert is 50MB nothing
      // points at. The Show path has always removed its object on failure;
      // this one never did.
      await discardUploaded(supabase, stored);
      if (isCancelled(err)) {
        void clearPending();
        toast("Upload cancelled", "success");
        return;
      }
      setFailed({
        kind: "shot",
        shot: a,
        message: uploadFailureMessage(err, "Shot"),
        canRetry: worthRetrying(err),
      });
      toast(uploadFailureMessage(err, "Shot"), "error");
    } finally {
      URL.revokeObjectURL(localUrl);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, router, toast]);

  /*
   * One upload at a time, the rest in line.
   *
   * There was nothing stopping a second upload while one was running, and
   * the two shared one bar, one Cancel switch and one resume record: the
   * second reset the first's Cancel, whichever finished first hid the
   * other's bar, and the second's record replaced the first's. Running them
   * in turn keeps each one's state its own.
   *
   * Only the running upload is written down for resuming. One still waiting
   * when the app closes is not offered back: its record would replace the
   * running one's, which is the defect this fixes.
   */
  type Job = { kind: "post"; post: PostUpload } | { kind: "shot"; shot: ShotUpload };
  const [waiting, setWaiting] = useState(0);
  // Made once: it holds the uploads waiting, so it must outlive renders.
  // The effect points it at this render's runPost and runShot.
  const [line] = useState(() => createUploadLine<Job>(async () => {}, setWaiting));
  useEffect(() => {
    line.setRun((j) => (j.kind === "post" ? runPost(j.post) : runShot(j.shot)));
  });
  const enqueue = line.add;
  const uploadPost = useCallback((a: PostUpload) => enqueue({ kind: "post", post: a }), [enqueue]);
  const uploadShot = useCallback((a: ShotUpload) => enqueue({ kind: "shot", shot: a }), [enqueue]);

  const retryUpload = useCallback(() => {
    if (!failed) return;
    // Cleared here rather than when an upload starts: with a queue, the
    // next upload starting is no reason to hide a failure you haven't seen.
    setFailed(null);
    if (failed.kind === "post") uploadPost(failed.post);
    else uploadShot(failed.shot);
  }, [failed, uploadPost, uploadShot]);

  /*
   * An upload that was going when the app went away.
   *
   * Offered as the same banner a failure leaves, with the same Retry, and
   * NOT re-sent on its own. The row is written at the end of an upload and
   * the record cleared straight after, so there is a window of
   * milliseconds where the post exists and the record survives — auto
   * resuming would post it twice. A duplicate post is a worse outcome than
   * a question, so this asks.
   */
  useEffect(() => {
    let alive = true;
    void readPending(userId).then((p) => {
      if (!alive || !p) return;
      // Something started since this began: do not talk over it.
      if (progressRef.current !== null) return;
      if (p.kind === "post") {
        setFailed({
          kind: "post",
          post: { ...p, track: p.track, poll: p.poll },
          message: "An upload didn't finish. Try again?",
          canRetry: true,
        });
      } else {
        setFailed({
          kind: "shot",
          shot: p,
          message: "A Shot didn't finish uploading. Try again?",
          canRetry: true,
        });
      }
    });
    return () => {
      alive = false;
    };
  }, [userId]);

  const dismissFailed = useCallback(() => {
    // Dismissing is a decision, not a postponement: it must not come back
    // on the next launch. Unless another upload is running: the one record
    // is that upload's now, and clearing it would lose that one instead.
    if (!line.busy) void clearPending();
    // Files a failed post kept for Retry are nobody's once Retry is off.
    if (failed?.kind === "post") void discardUploaded(supabase, heldFiles(failed.post.done));
    setFailed(null);
  }, [line, failed, supabase]);

  return (
    <UploadCtx.Provider
      value={{ progress, active, failed, waiting, uploadPost, uploadShot, retryUpload, dismissFailed, cancelUpload }}
    >
      {children}
    </UploadCtx.Provider>
  );
}

/**
 * A Shot's words and emoji for its row, or nothing at all.
 *
 * Only written when there are some, so a Shot made without the Text tool
 * sends exactly the insert it always did. Read through shotLayers on the
 * way out too: the editor's list is what the database's shape check sees.
 */
function decorOf(a: { layers?: ShowLayer[] }): { layers?: Json } {
  const kept = shotLayers(a.layers ?? []);
  return kept.length ? { layers: kept as unknown as Json } : {};
}

/**
 * A Shot's sound mix for its row, or nothing at all.
 *
 * Only a Shot with a song has one (clipVolumeToStore), so a Shot without
 * sends exactly the insert it always did.
 */
function mixOf(a: { track?: Track | null; clipVolume?: number | null }): { clip_volume?: number } {
  const v = clipVolumeToStore(!!a.track, a.clipVolume);
  return v === null ? {} : { clip_volume: v };
}
