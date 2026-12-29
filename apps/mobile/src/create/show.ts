import type { StoredFile } from "@hypefy/core/media-release";
import { extractMentions } from "@hypefy/core/content-utils";
import { tolerate } from "@hypefy/core/query";
import { pickProblem } from "@hypefy/core/pick-check";
import { readAudience, readLifetime, type ShowAudience, type ShowLifetime } from "@hypefy/core/show-audience";
import { uploadContentType } from "@hypefy/core/video-mime";
import { trimToStore, type Trim } from "@hypefy/core/shot-trim";
import { layerMentions, type AddYoursPayload, type ShowLayer } from "@hypefy/core/show-layers";
import type { PhotoBucket } from "./photo-prep";
import { extensionOf, type PickedVideo, type Poster, type UploadVideo } from "./shot";

/**
 * Putting one Show up from the phone, as the web's publishShow
 * (src/lib/show-publish.ts) does: checked against pictures taken down
 * before anything uploads, the file, the poster for a video, the row, and
 * then the claim that lets a takedown block it coming back.
 *
 * Without React or native modules, so the tests drive it.
 *
 * Forced differences, by platform:
 * - A video Show streams from disk to a signed upload URL, as a phone
 *   Shot does (create/shot.ts says why).
 * - A photo Show is always written as a JPEG fitted inside the web's
 *   2048px box (photo-prep.ts says why).
 *
 * Adding to a shared Show (answering an Add yours) is here since 16 Dec
 * 2026: the collab id goes on the row and the carried sticker in its
 * layers, as the web's publishShow does. An Add yours of your own (29 Dec
 * 2026) gets its shared Show made here, as the web makes it.
 *
 * Not ported yet: placing words and stickers of your own on the picture, a
 * song, Hide from, and an album of several. Nor removing the files of a
 * Show that failed half-way: the web's release endpoint takes a browser
 * cookie.
 */

export const SHOW_BUCKET = "show-media";

/** Why a Show did not go up: the reasons this path can give. */
export type ShowFailure = "upload" | "insert" | "blocked" | "prompt";

/**
 * What the web's publishFailureMessage says for each. Copied rather than
 * shared because the web keeps them beside the code that fails, where its
 * tests read them; tests/mobile-create-show.test.ts fails if they drift.
 */
export function showFailureMessage(reason: ShowFailure): string {
  if (reason === "blocked") return "That can't be posted.";
  if (reason === "upload") return "Upload failed. Check your connection and try again.";
  if (reason === "prompt") return "Couldn't set up the Add yours prompt. Nothing was posted.";
  return "Couldn't publish that. Try again.";
}

/** What the picker handed over, photo or video. */
export type PickedShow = { uri: string; mime: string | null; size: number | null; isVideo: boolean };

/** The web's words for a pick that cannot be a Show, or null when it can. */
export function showProblem(pick: PickedShow): string | null {
  // A missing size is not refused here: the bucket still refuses it, and
  // that failure is reported.
  const type = pick.mime ?? (pick.isVideo ? "" : "image/jpeg");
  return pickProblem({ type, name: pick.uri, size: pick.size ?? 0 }, "show");
}

export type ShowMedia =
  | { kind: "photo"; bytes: ArrayBuffer; hash: string | null }
  | { kind: "video"; video: PickedVideo; poster: Poster | null };

export type ShowClient = {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
  storage: {
    from(bucket: string): PhotoBucket & {
      createSignedUploadUrl(path: string): PromiseLike<{
        data: { signedUrl: string } | null;
        error: { message: string } | null;
      }>;
    };
  };
  from(table: "shows"): {
    insert(row: Record<string, unknown>): {
      select(columns: "id"): { single(): PromiseLike<{ data: { id: string } | null; error: unknown }> };
    };
  };
};

export async function publishPhoneShow(
  supabase: ShowClient,
  args: {
    userId: string;
    media: ShowMedia;
    caption: string;
    audience: ShowAudience;
    lifetimeHours: ShowLifetime;
    upload: UploadVideo;
    /**
     * Which 30 seconds of a video Show play, and the clip's length. Absent
     * for a photo, and stored as null for a whole clip, as the web's
     * publishShow does (trimToStore), so the viewer plays from the start.
     */
    trim?: Trim | null;
    duration?: number;
    /** Answering an Add yours: the shared Show this one goes into (web `collabId`). */
    collabId?: string | null;
    /** What is on the picture: the Add yours sticker carried from the Show answered. */
    layers?: ShowLayer[];
    /** Hands back what went up when the row is refused, for /api/media/release. */
    release?: (files: StoredFile[]) => void;
    now?: () => number;
  },
): Promise<{ ok: true; id: string } | { ok: false; reason: ShowFailure }> {
  const now = args.now ?? Date.now;
  const media = args.media;
  const hash = media.kind === "photo" ? media.hash : (media.poster?.hash ?? null);
  if (hash) {
    // Passes on an error, as the web's check does, but not silently.
    const blocked = tolerate(await supabase.rpc("check_media", { p_hash: hash }), "check_media");
    if (blocked) return { ok: false, reason: "blocked" };
  }

  const bucket = supabase.storage.from(SHOW_BUCKET);
  let path: string;
  if (media.kind === "photo") {
    path = `${args.userId}/${now()}.jpg`;
    const up = await bucket.upload(path, media.bytes, { contentType: "image/jpeg", upsert: false });
    if (up.error) return { ok: false, reason: "upload" };
  } else {
    const contentType = uploadContentType({ type: media.video.mime ?? "", name: media.video.uri }, "video/mp4");
    path = `${args.userId}/${now()}.${extensionOf(contentType)}`;
    const signed = await bucket.createSignedUploadUrl(path);
    if (signed.error || !signed.data) return { ok: false, reason: "upload" };
    const sent = await args.upload(signed.data.signedUrl, media.video.uri, contentType);
    if (!sent.ok) return { ok: false, reason: "upload" };
  }
  const mediaUrl = bucket.getPublicUrl(path).data.publicUrl;
  const stored: StoredFile[] = [{ bucket: SHOW_BUCKET, path }];

  // The poster, best effort: a Show with none still plays and still draws.
  let posterUrl: string | null = null;
  if (media.kind === "video" && media.poster) {
    const posterPath = `${args.userId}/${now()}-poster.jpg`;
    const up = await bucket.upload(posterPath, media.poster.bytes, { contentType: "image/jpeg", upsert: false });
    if (!up.error) {
      posterUrl = bucket.getPublicUrl(posterPath).data.publicUrl;
      stored.push({ bucket: SHOW_BUCKET, path: posterPath });
    }
  }

  const text = args.caption.trim();

  // An Add yours prompt needs somewhere for the answers to go: a shared Show
  // of the author's, named after the prompt, made now rather than when the
  // sticker was placed so a Show that is never posted leaves none behind.
  const made: string[] = [];
  const layers: ShowLayer[] = [];
  for (const layer of args.layers ?? []) {
    if (layer.type !== "addyours" || (layer.payload as AddYoursPayload).collabId) {
      layers.push(layer);
      continue;
    }
    const prompt = (layer.payload as AddYoursPayload).prompt;
    const { data: collabId, error } = await supabase.rpc("create_show_collab", { p_title: prompt });
    if (error || !collabId) {
      console.error("shared Show for an Add yours failed", error);
      args.release?.(stored);
      await undoCollabs(supabase, made);
      return { ok: false, reason: "prompt" };
    }
    made.push(collabId as string);
    layers.push({ ...layer, payload: { prompt, collabId: collabId as string } });
  }

  const { data: row, error } = await supabase
    .from("shows")
    .insert({
      user_id: args.userId,
      media_url: mediaUrl,
      poster_url: posterUrl,
      caption: text || null,
      track: null,
      // A name typed into the caption and one placed on the picture both
      // reach their owner, as on the web.
      mentions: [...new Set([...extractMentions(text), ...layerMentions(layers)])],
      layers,
      audience: readAudience(args.audience),
      // Hours, not a timestamp: the trigger computes expires_at.
      lifetime_hours: readLifetime(args.lifetimeHours),
      ...(media.kind === "video" && args.trim && args.duration ? trimToStore(args.trim, args.duration) : {}),
      collab_id: args.collabId ?? null,
    })
    .select("id")
    .single();
  if (error || !row) {
    console.error("show insert failed", error);
    args.release?.(stored);
    await undoCollabs(supabase, made);
    return { ok: false, reason: "insert" };
  }

  if (hash) {
    try {
      await supabase.rpc("claim_media", {
        p_target_type: "show",
        p_target_id: row.id,
        p_url: posterUrl ?? mediaUrl,
        p_hash: hash,
      });
    } catch {
      /* a weaker blocklist, not a failed post */
    }
  }
  return { ok: true, id: row.id };
}

/** Shared Shows made for prompts on a Show that then did not go up: closed again. */
async function undoCollabs(supabase: ShowClient, ids: string[]) {
  for (const id of ids) {
    try {
      await supabase.rpc("leave_show_collab", { p_collab: id });
    } catch {
      /* an empty shared Show left open; the reason the Show failed matters more */
    }
  }
}
