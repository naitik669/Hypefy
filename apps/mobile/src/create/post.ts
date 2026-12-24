import type { StoredFile } from "@hypefy/core/media-release";
import { extractHashtags, extractMentions } from "@hypefy/core/content-utils";
import { coverOf, imageUrlsOf, MAX_POST_SLOTS, type PostSlot } from "@hypefy/core/post-media";
import { tagsToStore } from "@hypefy/core/caption-tags";
import { tolerate } from "@hypefy/core/query";
import { uploadPreparedPhoto, type PhotoBucket, type Prepared } from "./photo-prep";

/**
 * Posting a photo from the phone.
 *
 * The row this writes has to be readable by every client, including ones
 * that predate the `media` column — so the shape comes from
 * @hypefy/core/post-media rather than being assembled here:
 *
 *  - `image_urls` is the photos in order, for readers older than `media`.
 *  - `image_url` is the COVER, which `coverOf` decides. Not simply
 *    `urls[0]`: a post opening with a clip would otherwise have no
 *    thumbnail anywhere a grid or a share card looks.
 *  - `media` is the truth about what the post carries, and is null rather
 *    than `[]` for a text-only post — nothing to describe.
 *  - `image_urls` is a NOT NULL column with a `[]` default, so sending
 *    null breaks a text-only post.
 *
 * Hashtags and mentions are extracted by core's own functions, so a
 * caption typed on a phone is indexed exactly as one typed on the web.
 *
 * Written from the web's composer (src/components/post/PostComposer.tsx
 * handlePost and UploadProvider runPost): caption and body, each photo's
 * description, a poll, the frame's shape, and comments closed from the start.
 *
 * **What the web's uploader does and this does not:**
 *
 *  - **Video, songs, scheduling and drafts.**
 *  - **Removing the files of a post that failed half-way.**
 *  - **The background upload queue**, which is the thing a WebView could
 *    never do and a native app can — but it is its own piece of work.
 *
 * Shrinking before upload, which this used to lack, is done now: every
 * photo is fitted and re-encoded by photo-prep.ts before it goes up.
 */

/** The bucket the web writes photos to. */
export const PHOTO_BUCKET = "post-images";

export type NewPost = {
  user_id: string;
  caption: string | null;
  body: string | null;
  image_url: string | null;
  image_urls: string[];
  media: PostSlot[] | null;
  hashtags: string[];
  mentions: string[];
  poll: { options: string[] } | null;
  aspect_ratio: number | null;
};

/**
 * The row, built from the words and whatever was uploaded.
 *
 * Pure, and exported, so a test can check the shape without a network —
 * the shape is the part another client depends on, and it is the part
 * that is silently wrong if `media` is `[]` or `image_urls` is null.
 *
 * As the web writes it: an empty caption or body is null, not "";
 * hashtags and mentions come from both together, as they are stored
 * together; the poll arrives already cleaned (core cleanPoll); and the
 * frame's shape is kept only when there are photos to frame.
 */
export function newPost(args: {
  userId: string;
  caption: string;
  body?: string;
  urls: string[];
  /** Each photo's description, by position. Missing or blank is null. */
  alts?: (string | null)[];
  poll?: { options: string[] } | null;
  aspectRatio?: number | null;
}): NewPost {
  const slots: PostSlot[] = args.urls.map((url, i) => ({
    kind: "image",
    url,
    alt: args.alts?.[i]?.trim() || null,
  }));
  const caption = args.caption.trim();
  const body = (args.body ?? "").trim();
  const words = caption + " " + body;
  return {
    user_id: args.userId,
    caption: caption || null,
    body: body || null,
    image_url: coverOf(slots),
    image_urls: imageUrlsOf(slots),
    media: slots.length ? slots : null,
    // At most six, distinct and lower-cased, as the web writes them; the
    // caption box refuses a 7th tag as it is typed (acceptCaptionEdit).
    hashtags: tagsToStore(extractHashtags(words)),
    mentions: extractMentions(words),
    poll: args.poll ?? null,
    // Only meaningful with photos; a text-only post has no frame to keep.
    aspect_ratio: slots.length ? args.aspectRatio ?? null : null,
  };
}

function messageOf(error: unknown, fallback: string): string {
  if (error && typeof error === "object" && "message" in error) {
    return String((error as { message: unknown }).message);
  }
  return fallback;
}

/** At most ten photos in a post, as the web's composer. */
export const MAX_PHOTOS = MAX_POST_SLOTS;

/** What the web says when a photo matches one taken down. Not why: describing the rule is how someone works out what to change. */
export const BLOCKED_MESSAGE = "That image can't be posted.";

export type PublishClient = {
  storage: { from(bucket: string): PhotoBucket };
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
  from(table: "posts"): {
    insert(row: NewPost): {
      select(columns: "id"): { single(): PromiseLike<{ data: { id: string } | null; error: unknown }> };
    };
  };
};

/** Said when there is nothing to post; the web greys Post out instead. */
export const EMPTY_MESSAGE = "Add a photo or write something first.";

/** Said after the post is live, when closing its comments did not take. */
export const COMMENTS_STILL_ON = "Posted, but comments could not be turned off.";

/**
 * A post, start to finish, as the web's UploadProvider does it:
 *
 * 1. every photo's hash is checked against photos taken down (check_media),
 *    before anything is uploaded; a hash of null is "we do not know" and
 *    passes, and so does a check that errors (logged), as the web reads only `data`;
 * 2. the photos go up in the order picked, which is the post's order;
 * 3. the post is written only after every photo landed;
 * 4. comments are closed, when asked, through set_comments_off: the
 *    column is SELECT-only for authenticated, so it cannot ride the insert.
 *    The post is live by then, so a refusal is reported, not a failure;
 * 5. each photo's hash is claimed against the new post (claim_media), so a
 *    takedown can block it being posted again. Never allowed to fail the
 *    post, which is live by then.
 *
 * A post can be words alone, as on the web; nothing at all is not a post.
 * A post that fails half-way hands every file that went up to `release`
 * (the site's /api/media/release), as the web's upload path does.
 */
export async function publishPost(
  supabase: PublishClient,
  args: {
    userId: string;
    caption: string;
    body?: string;
    photos: Prepared[];
    alts?: (string | null)[];
    poll?: { options: string[] } | null;
    aspectRatio?: number | null;
    commentsOff?: boolean;
    /** Hands back what went up when the post fails half-way, for /api/media/release. */
    release?: (files: StoredFile[]) => void;
    now?: () => number;
  },
): Promise<{ ok: true; id: string; notice?: string } | { error: string }> {
  if (!args.photos.length && !args.caption.trim() && !(args.body ?? "").trim()) {
    return { error: EMPTY_MESSAGE };
  }
  if (args.photos.length > MAX_PHOTOS) return { error: `Up to ${MAX_PHOTOS} photos in a post.` };

  for (const photo of args.photos) {
    if (!photo.hash) continue;
    // Passes on an error, as the web's check does, but not silently.
    const blocked = tolerate(await supabase.rpc("check_media", { p_hash: photo.hash }), "check_media");
    if (blocked) return { error: BLOCKED_MESSAGE };
  }

  const now = args.now ?? Date.now;
  const urls: string[] = [];
  const stored: StoredFile[] = [];
  const giveBack = () => {
    if (stored.length > 0) args.release?.(stored);
  };
  for (let i = 0; i < args.photos.length; i++) {
    const up = await uploadPreparedPhoto({
      bucket: supabase.storage.from(PHOTO_BUCKET),
      userId: args.userId,
      stamp: now(),
      index: i,
      photo: args.photos[i],
    });
    for (const path of up.paths) stored.push({ bucket: PHOTO_BUCKET, path });
    if (!up.ok) {
      giveBack();
      return { error: up.error || "Could not upload that photo." };
    }
    urls.push(up.url);
  }

  const { data, error } = await supabase
    .from("posts")
    .insert(
      newPost({
        userId: args.userId,
        caption: args.caption,
        body: args.body,
        urls,
        alts: args.alts,
        poll: args.poll,
        aspectRatio: args.aspectRatio,
      }),
    )
    .select("id")
    .single();
  if (error || !data) {
    giveBack();
    return { error: messageOf(error, "Could not post that.") };
  }

  let notice: string | undefined;
  if (args.commentsOff) {
    try {
      const off = await supabase.rpc("set_comments_off", { p_kind: "post", p_id: data.id, p_off: true });
      if (off.error) notice = COMMENTS_STILL_ON;
    } catch {
      notice = COMMENTS_STILL_ON;
    }
  }

  await Promise.all(
    urls.map(async (url, i) => {
      const hash = args.photos[i].hash;
      if (!hash) return;
      try {
        await supabase.rpc("claim_media", { p_target_type: "post", p_target_id: data.id, p_url: url, p_hash: hash });
      } catch {
        /* a weaker blocklist, not a failed post */
      }
    }),
  );
  return notice ? { ok: true, id: data.id, notice } : { ok: true, id: data.id };
}
