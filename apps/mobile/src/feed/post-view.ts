import { feedRatio } from "@hypefy/core/aspect";
import { postSlots, type PostSlot } from "@hypefy/core/post-media";
import { APP_ORIGIN } from "@hypefy/core/profile-card";
import { beginRead, noteSet } from "./marks";

/**
 * What a feed card draws and does, outside React: the gallery's pictures,
 * the shape they sit in, the link a share sends, and saving.
 *
 * Every rule here is the web's FeedCard / ShareSheet, read through core.
 */

type WithMedia = { media?: unknown; image_urls: string[] | null; image_url: string | null; aspect_ratio?: number | null };

/** The post's slots, as the web's slotsFor: `media` first, then the photo columns. */
export function slotsOf(post: WithMedia): PostSlot[] {
  return postSlots({ media: post.media, image_urls: post.image_urls, image_url: post.image_url });
}

/**
 * The picture a slot draws in the feed. A photo is itself; a video is its
 * poster frame (null if capture failed, drawn as an empty tile).
 */
export function stillOf(slot: PostSlot): string | null {
  return slot.kind === "image" ? slot.url : slot.poster;
}

/**
 * The gallery's height at a width: the post's own shape, clamped as the
 * web clamps it (feedRatio). It used to be a square, which cropped a 4:5
 * or 16:9 post a second time after the composer had already framed it.
 */
export function galleryHeight(width: number, aspectRatio: number | null | undefined): number {
  return Math.round(width / feedRatio(aspectRatio));
}

/** The link a share sends: the web's /p/<id>, open past the invite wall. */
export function postLink(postId: string): string {
  return `${APP_ORIGIN}/p/${postId}`;
}

type Answer = { data?: unknown; error: { message: string } | null };
type Builder = PromiseLike<Answer> & {
  select(columns: string): Builder;
  eq(column: string, value: unknown): Builder;
  in(column: string, values: string[]): Builder;
  delete(): Builder;
};
export type FeedClient = {
  from(table: string): Builder & { insert(row: Record<string, unknown>): PromiseLike<Answer> };
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<Answer>;
};

/** Which of these posts the viewer has saved, so the bookmark arrives filled. */
export async function loadSaved(client: FeedClient, userId: string, postIds: string[]): Promise<Set<string>> {
  if (postIds.length === 0) return new Set();
  const read = beginRead(userId);
  const { data, error } = await client.from("saved_posts").select("post_id").eq("user_id", userId).in("post_id", postIds);
  if (error) throw new Error(`saved_posts: ${error.message}`);
  const saved = new Set(((data ?? []) as { post_id: string }[]).map((r) => r.post_id));
  noteSet(read, "post", "saved", postIds, saved);
  return saved;
}

/** Which of these you have rehyped, so the mark arrives lit (the web's initialRehyped). */
export async function loadRehyped(client: FeedClient, userId: string, postIds: string[]): Promise<Set<string>> {
  if (postIds.length === 0) return new Set();
  const read = beginRead(userId);
  const { data, error } = await client.from("reposts").select("post_id").eq("user_id", userId).in("post_id", postIds);
  if (error) throw new Error(`reposts: ${error.message}`);
  const rehyped = new Set(((data ?? []) as { post_id: string }[]).map((r) => r.post_id));
  noteSet(read, "post", "rehyped", postIds, rehyped);
  return rehyped;
}

/**
 * Save or unsave, as the web's persistSave: a row in saved_posts or none.
 * Already saved is what a save wanted, so a duplicate counts as done.
 * Answers whether it worked; the card puts the bookmark back if not.
 */
export async function setSaved(client: FeedClient, userId: string, postId: string, next: boolean): Promise<boolean> {
  const { error } = next
    ? await client.from("saved_posts").insert({ user_id: userId, post_id: postId })
    : await client.from("saved_posts").delete().eq("user_id", userId).eq("post_id", postId);
  return !error || (next && /duplicate|unique/i.test(error.message));
}

/**
 * Note where a share went (record_share), as the web's noteShare. Fire and
 * forget: the share has happened, and failing to record it must not make
 * it look like it failed.
 */
export function noteShare(client: FeedClient, postId: string): Promise<void> {
  return Promise.resolve(
    client.rpc("record_share", { p_target_type: "post", p_target_id: postId, p_destination: "native" }),
  ).then(
    () => undefined,
    () => undefined,
  );
}

/**
 * Whether there is anything of a post to draw, so the list can skip a row
 * with nothing in it. Its words count wherever they are: the composer lets a
 * post be a body alone, and those were left out of the feed.
 */
export function isRenderable(post: WithMedia & { caption: string | null; body?: string | null }): boolean {
  return slotsOf(post).length > 0 || Boolean(post.caption?.trim()) || Boolean(post.body?.trim());
}
