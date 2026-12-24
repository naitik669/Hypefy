import type { StoredFile } from "@hypefy/core/media-release";
import { extractHashtags, extractMentions } from "@hypefy/core/content-utils";
import { tagsToStore } from "@hypefy/core/caption-tags";
import { tolerate } from "@hypefy/core/query";
import { uploadContentType } from "@hypefy/core/video-mime";
import { pickProblem } from "@hypefy/core/pick-check";
import { POSTER_WIDTH, isBlankFrame, posterTimes } from "@hypefy/core/poster-frames";
import { MAX_SHOT_SECS, MIN_SHOT_SECS, fmtSecs, tooShort, trimToStore, type Trim } from "@hypefy/core/shot-trim";
import { shotAudienceRow } from "@hypefy/core/shot-audience-row";
import { readAudience, type ShowAudience } from "@hypefy/core/show-audience";
import { fitWithin } from "@hypefy/core/upload-size";
import { shotSettingsRow, type ShotSettings } from "@hypefy/core/shot-settings";
import { clipVolumeToStore } from "@hypefy/core/shot-playback";
import type { Track } from "@hypefy/core/track";
import { COMMENTS_STILL_ON } from "./post";
import { decodePng } from "./png";
import { hashOf, type PhotoBucket, type Render } from "./photo-prep";

/**
 * Posting a Shot from the phone, as the web's UploadProvider.runShot does it.
 *
 * Without React or native modules, so the tests drive it: the frame grab,
 * the rendering and the file upload are passed in (expo-video-thumbnails,
 * expo-image-manipulator and expo-file-system in the app).
 *
 * Forced differences, by platform:
 * - The clip goes up through a signed upload URL, streamed from disk by
 *   expo-file-system. The web hands supabase-js the File; on a phone that
 *   would mean reading up to 50 MB into JavaScript memory first, and
 *   supabase-js uploads zero bytes from a React Native file object.
 * - The poster frame is grabbed by expo-video-thumbnails rather than a
 *   hidden <video> and a canvas. The same frames are tried in the same
 *   order (posterTimes), and a black one is judged by the same isBlankFrame,
 *   read from a small PNG of it (png.ts).
 *
 * Comments closed from the start and the More settings are written as the
 * web writes them (15 Dec 2026): the settings in the row, only where they
 * differ from the default (shotSettingsRow), and comments through
 * set_comments_off once the row exists, because comments_off is SELECT-only
 * for authenticated.
 *
 * A song goes in the row beside the clip, as the web stores it, with the
 * clip's level under it only when there is a song (clipVolumeToStore, the
 * web's mixOf), so a Shot without one sends the insert it always did.
 *
 * Not ported yet: words and emoji over the clip, scheduling, and removing the files of a Shot that failed
 * half-way (the web's release endpoint takes a browser cookie, not a
 * phone's token).
 */

/** The web's mixOf: a clip level only beside a song, otherwise nothing. */
function mixOf(a: { track?: Track | null; clipVolume?: number | null }): { clip_volume?: number } {
  const v = clipVolumeToStore(!!a.track, a.clipVolume);
  return v === null ? {} : { clip_volume: v };
}

/** The bucket the web writes Shots to. */
export const SHOT_BUCKET = "shot-media";

/** The web's words for a poster that matches a picture taken down. */
export const SHOT_BLOCKED_MESSAGE = "That video can't be posted.";

/** What the picker handed over. Duration in seconds. */
export type PickedVideo = {
  uri: string;
  mime: string | null;
  size: number | null;
  duration: number;
};

/**
 * Why this clip cannot be a Shot, or null when it can: the web's pickProblem,
 * asked the moment it is chosen, then the editor's length floor.
 */
export function shotProblem(video: PickedVideo): string | null {
  // A missing type is read from the extension; a missing size is left to
  // the bucket, whose refusal is reported.
  const picked = pickProblem({ type: video.mime ?? "", name: video.uri, size: video.size ?? 0 }, "shot");
  if (picked) return picked;
  if (tooShort(video.duration)) return `Shots need to be at least ${MIN_SHOT_SECS}s.`;
  return null;
}

/** The web editor's refusal of a window longer than a Shot may play. */
export function trimProblem(trim: Trim, maxSecs = MAX_SHOT_SECS): string | null {
  const selected = trim.end - trim.start;
  if (selected > maxSecs + 0.001) {
    return `That is ${fmtSecs(selected)}. Trim it to ${fmtSecs(maxSecs)} or less.`;
  }
  return null;
}

/** The extension the stored file gets, from its type. */
export function extensionOf(contentType: string): string {
  if (contentType === "video/quicktime") return "mov";
  if (contentType === "video/webm") return "webm";
  return "mp4";
}

/** A still of the clip at `secs`, or null when there is none there. */
export type GrabFrame = (uri: string, secs: number) => Promise<{ uri: string; width: number; height: number } | null>;

export type Poster = { bytes: ArrayBuffer; hash: string | null };

/** The side of the small picture a frame is judged black from. */
const BLANK_PROBE = 32;

/**
 * The poster, as the web's capturePoster chooses it: the chosen cover
 * first, then further in; the first frame with something in it wins, and a
 * black one is kept only when nothing better turns up. Null on any failure:
 * a Shot with no poster still plays.
 */
export async function preparePoster(
  video: { uri: string; duration: number },
  coverTime: number | null,
  grab: GrabFrame,
  render: Render,
): Promise<Poster | null> {
  let fallback: { uri: string; width: number; height: number } | null = null;
  let chosen: { uri: string; width: number; height: number } | null = null;
  for (const t of posterTimes(video.duration, coverTime)) {
    let frame: { uri: string; width: number; height: number } | null = null;
    try {
      frame = await grab(video.uri, t);
    } catch {
      frame = null;
    }
    if (!frame || !frame.width || !frame.height) continue;
    let blank = false;
    try {
      const probe = fitWithin(frame.width, frame.height, BLANK_PROBE);
      const png = decodePng(new Uint8Array(await render(frame.uri, probe, "png", 1)));
      blank = png ? isBlankFrame({ data: new Uint8ClampedArray(png.rgba.buffer, png.rgba.byteOffset, png.rgba.byteLength), width: png.width, height: png.height }) : false;
    } catch {
      blank = false;
    }
    if (!blank) {
      chosen = frame;
      break;
    }
    fallback = fallback ?? frame;
  }
  const frame = chosen ?? fallback;
  if (!frame) return null;
  try {
    const width = Math.min(POSTER_WIDTH, frame.width);
    const height = Math.round((frame.height * width) / frame.width);
    const bytes = await render(frame.uri, { width, height }, "jpeg", 0.82);
    return { bytes, hash: await hashOf(frame.uri, render) };
  } catch {
    return null;
  }
}

/** Streams the clip at `uri` to a signed upload URL. */
export type UploadVideo = (
  signedUrl: string,
  uri: string,
  contentType: string,
) => Promise<{ ok: true } | { ok: false; error: string }>;

export type ShotClient = {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
  storage: {
    from(bucket: string): PhotoBucket & {
      createSignedUploadUrl(path: string): PromiseLike<{
        data: { signedUrl: string } | null;
        error: { message: string } | null;
      }>;
    };
  };
  from(table: "shots"): {
    insert(row: Record<string, unknown>): {
      select(columns: "id"): { single(): PromiseLike<{ data: { id: string } | null; error: unknown }> };
    };
  };
};

function messageOf(error: unknown, fallback: string): string {
  if (error && typeof error === "object" && "message" in error) {
    return String((error as { message: unknown }).message);
  }
  return fallback;
}

/**
 * A Shot, start to finish:
 *
 * 1. the clip is refused here if the bucket would refuse it;
 * 2. the poster's hash is checked against pictures taken down, before
 *    anything uploads (a null hash is "we do not know" and passes);
 * 3. the clip goes up, then the poster, best effort;
 * 4. the row is written only after the clip landed;
 * 5. comments are closed, when asked, through set_comments_off; a refusal
 *    is a notice on a Shot that is already live, not a failure;
 * 6. the poster's hash is claimed against the new Shot, never failing it.
 */
export async function publishShot(
  supabase: ShotClient,
  args: {
    userId: string;
    video: PickedVideo;
    poster: Poster | null;
    caption: string;
    trim: Trim;
    audience: ShowAudience;
    upload: UploadVideo;
    /** Comments closed from the moment it exists, as the web's switch. */
    commentsOff?: boolean;
    /** More settings; null when the database has no columns for them yet. */
    settings?: Partial<ShotSettings> | null;
    /** The song chosen in the editor, and the clip's level under it. */
    track?: Track | null;
    clipVolume?: number | null;
    /**
     * Hands back what went up when the row is refused, for /api/media/release,
     * as the web's discardUploaded does: otherwise a clip nothing points at.
     */
    release?: (files: StoredFile[]) => void;
    now?: () => number;
  },
): Promise<{ ok: true; id: string; notice?: string } | { error: string }> {
  const problem = shotProblem(args.video) ?? trimProblem(args.trim);
  if (problem) return { error: problem };

  const hash = args.poster?.hash ?? null;
  if (hash) {
    // Passes on an error, as the web's check does, but not silently.
    const blocked = tolerate(await supabase.rpc("check_media", { p_hash: hash }), "check_media");
    if (blocked) return { error: SHOT_BLOCKED_MESSAGE };
  }

  const now = args.now ?? Date.now;
  const bucket = supabase.storage.from(SHOT_BUCKET);
  const contentType = uploadContentType({ type: args.video.mime ?? "", name: args.video.uri }, "video/mp4");
  const path = `${args.userId}/${now()}.${extensionOf(contentType)}`;
  const signed = await bucket.createSignedUploadUrl(path);
  if (signed.error || !signed.data) return { error: messageOf(signed.error, "Could not upload that clip.") };
  const sent = await args.upload(signed.data.signedUrl, args.video.uri, contentType);
  if (!sent.ok) return { error: sent.error || "Could not upload that clip." };
  const mediaUrl = bucket.getPublicUrl(path).data.publicUrl;
  const stored: StoredFile[] = [{ bucket: SHOT_BUCKET, path }];

  // Best effort: a Shot with no poster still plays, so a failure here must
  // not cost the upload that has already succeeded.
  let posterUrl: string | null = null;
  if (args.poster) {
    const posterPath = `${args.userId}/${now()}-poster.jpg`;
    const up = await bucket.upload(posterPath, args.poster.bytes, { contentType: "image/jpeg", upsert: false });
    if (!up.error) {
      posterUrl = bucket.getPublicUrl(posterPath).data.publicUrl;
      stored.push({ bucket: SHOT_BUCKET, path: posterPath });
    }
  }

  const caption = args.caption.trim();
  const duration = args.video.duration;
  const { data, error } = await supabase
    .from("shots")
    .insert({
      user_id: args.userId,
      media_url: mediaUrl,
      caption: caption || null,
      poster_url: posterUrl,
      track: args.track ?? null,
      hashtags: tagsToStore(extractHashtags(caption)),
      mentions: extractMentions(caption),
      duration_secs: duration > 0 ? Number(duration.toFixed(3)) : null,
      ...shotAudienceRow(readAudience(args.audience)),
      ...trimToStore(args.trim, duration),
      ...shotSettingsRow(args.settings),
      ...mixOf(args),
    })
    .select("id")
    .single();
  if (error || !data) {
    args.release?.(stored);
    return { error: messageOf(error, "Could not post that Shot.") };
  }

  let notice: string | undefined;
  if (args.commentsOff) {
    try {
      const off = await supabase.rpc("set_comments_off", { p_kind: "shot", p_id: data.id, p_off: true });
      if (off.error) notice = COMMENTS_STILL_ON;
    } catch {
      notice = COMMENTS_STILL_ON;
    }
  }

  if (posterUrl && hash) {
    try {
      await supabase.rpc("claim_media", { p_target_type: "shot", p_target_id: data.id, p_url: posterUrl, p_hash: hash });
    } catch {
      /* a weaker blocklist, not a failed Shot */
    }
  }
  return notice ? { ok: true, id: data.id, notice } : { ok: true, id: data.id };
}
