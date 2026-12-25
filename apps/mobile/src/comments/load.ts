import { tolerate } from "@hypefy/core/query";
import { threadOf, type ThreadNode } from "@hypefy/core/comments";
import { rows, row, count } from "../query";

/**
 * A post's comments, fetched and threaded.
 *
 * The threading itself is `threadOf` from @hypefy/core/comments, shared
 * with the web's sheet — it decides whether a reply is ever seen, and two
 * clients disagreeing about that would show different conversations for
 * the same post.
 *
 * Since 15 Dec this carries what the web's sheet does with a thread:
 * paging by keyset ("Load more comments"), which comments the reader has
 * hyped, the total for the title, comments off, hyping, replying (a parent
 * id on create), editing, pinning, deleting, and photos and GIFs.
 *
 * **What the web's sheet does and this does not, yet**, listed because a
 * thread that quietly does less than the website's is the kind of
 * difference nobody can point at:
 *
 *  - **Forwarding** a comment: it opens the share-to-DM sheet, which the
 *    phone does not have.
 *  - **Mentions and hashtags** are plain text here; the web links them,
 *    and its composer offers an @/# dropdown.
 *  - **Landing on one comment** from a notification (?comment=).
 */

/**
 * The web's page size, so "there are more" means the same thing.
 *
 * 100, not 30 — I wrote 30 first and a test against the web's own
 * constant caught it. It matters twice over: a smaller page means the
 * phone claims a thread is truncated when the website shows all of it,
 * and the truncation note would have named the wrong number.
 */
export const PAGE = 100;

export type CommentProfile = {
  display_name: string | null;
  username: string | null;
  avatar_hue: number | null;
  avatar_url: string | null;
  is_verified: boolean | null;
  /** For the frame over the avatar (cosmetics/AvatarFrame). */
  is_premium: boolean | null;
  avatar_decoration: string | null;
};

export type Comment = ThreadNode & {
  id: string;
  user_id: string;
  body: string;
  image_url: string | null;
  created_at: string;
  updated_at: string | null;
  pinned_at: string | null;
  parent_id: string | null;
  hype_count: number | null;
  profiles: CommentProfile | null;
  /** Whether the person reading has hyped it: read with the page, as on the web. */
  hyped?: boolean;
  /** Set once this reader has reported it, for the row's "Reported" mark. */
  reported?: boolean;
};

/**
 * The columns the phone's rows actually read.
 *
 * Narrower than the web's select, which also pulls the four cosmetic
 * columns — is_premium, name_font, name_glow, avatar_decoration. The
 * phone's comment rows do not wear them yet, and on a phone every column
 * crosses a mobile connection.
 */
export const COMMENT_COLUMNS =
  "id, user_id, body, image_url, created_at, updated_at, pinned_at, parent_id, hype_count, " +
  "profiles(display_name, username, avatar_hue, avatar_url, is_verified, is_premium, avatar_decoration)";

type Rows = { data: unknown[] | null; error: unknown };

type Builder = PromiseLike<Rows> & {
  select(columns: string, options?: { count: "exact"; head: true }): Builder;
  eq(column: string, value: string): Builder;
  is(column: string, value: null): Builder;
  gt(column: string, value: string): Builder;
  in(column: string, values: string[]): Builder;
  order(column: string, options: { ascending: boolean }): Builder;
  limit(count: number): Builder;
  maybeSingle(): PromiseLike<{ data: unknown; error: unknown }>;
};

type Queryable = {
  from(table: string): Builder;
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
};

/** Supabase returns an embedded row as an object or a one-element array. */
export function normaliseComment(raw: Record<string, unknown>): Comment {
  const profiles = Array.isArray(raw.profiles) ? raw.profiles[0] : raw.profiles;
  return {
    ...(raw as unknown as Comment),
    profiles: (profiles as CommentProfile) ?? null,
  };
}

/**
 * Oldest first, which is the order a conversation is read in.
 *
 * `deleted_at is null` because deleting a comment is a soft delete — the
 * row stays so replies keep their parent. Without the filter a deleted
 * comment reappears here while the website has stopped showing it.
 */
export async function loadComments(
  supabase: Queryable,
  postId: string,
  /** A Shot's comments are keyed by shot_id, a post's by post_id (the web's CommentsSheet). */
  kind: "post" | "shot" = "post",
  /**
   * `after`: the created_at of the newest comment already loaded — the web's
   * keyset cursor for "Load more comments". `viewerId`: whose hypes to mark.
   */
  opts: { after?: string | null; viewerId?: string | null } = {},
): Promise<{ comments: Comment[]; more: boolean }> {
  let q = supabase
    .from("comments")
    .select(COMMENT_COLUMNS)
    .eq(kind === "shot" ? "shot_id" : "post_id", postId)
    .is("deleted_at", null)
    .order("created_at", { ascending: true })
    .limit(PAGE);
  if (opts.after) q = q.gt("created_at", opts.after);
  const result = await q;

  const page = rows<Record<string, unknown>>(result, "comments").map(normaliseComment);

  /*
   * Which of these the reader has hyped, in one read, as the web asks it. A
   * failed read marks none as hyped: the star then offers to hype, which is
   * the safe wrong answer (toggle_hype would otherwise UN-hype on the tap).
   */
  let hyped = new Set<string>();
  if (opts.viewerId && page.length > 0) {
    const mine = await supabase
      .from("hypes")
      .select("target_id")
      .eq("user_id", opts.viewerId)
      .eq("target_type", "comment")
      .in(
        "target_id",
        page.map((c) => c.id),
      );
    hyped = new Set(((tolerate(mine, "comment hypes") ?? []) as { target_id: string }[]).map((h) => h.target_id));
  }

  return {
    comments: page.map((c) => ({ ...c, hyped: hyped.has(c.id), reported: false })),
    more: page.length === PAGE,
  };
}

/** How many comments there are in all, for the title: "Comments · N". Null when it cannot be read. */
export async function countComments(supabase: Queryable, postId: string, kind: "post" | "shot" = "post"): Promise<number | null> {
  const res = (await supabase
    .from("comments")
    .select("id", { count: "exact", head: true })
    .eq(kind === "shot" ? "shot_id" : "post_id", postId)
    .is("deleted_at", null)) as Rows & { count?: number | null };
  if (res.error) return null;
  return typeof res.count === "number" ? res.count : null;
}

/** Whether the author shut comments on this post or Shot, as the web's sheet reads it. */
export async function commentsOff(supabase: Queryable, postId: string, kind: "post" | "shot" = "post"): Promise<boolean> {
  const res = await supabase
    .from(kind === "shot" ? "shots" : "posts")
    .select("comments_off")
    .eq("id", postId)
    .maybeSingle();
  const row = tolerate(res, "comments off") as { comments_off?: boolean } | null;
  return !!row?.comments_off;
}

/**
 * Whose post or Shot these comments are on, for a screen opened without
 * being told: a tapped notification names the post and not its author. It
 * decides who may pin and delete; null when it could not be read, and then
 * only your own comments are yours to change.
 */
export async function ownerOf(supabase: Queryable, postId: string, kind: "post" | "shot" = "post"): Promise<string | null> {
  const res = await supabase
    .from(kind === "shot" ? "shots" : "posts")
    .select("user_id")
    .eq("id", postId)
    .maybeSingle();
  const row = tolerate(res, "whose post this is") as { user_id?: string } | null;
  return row?.user_id ?? null;
}

/** Hype or un-hype a comment: the web's toggle_hype call, word for word. */
export async function hypeComment(supabase: Queryable, id: string): Promise<{ ok: true } | { error: string }> {
  const { error } = await supabase.rpc("toggle_hype", {
    p_target_type: "comment",
    p_target_id: id,
    p_owner_id: undefined,
  });
  if (!error) return { ok: true };
  const message =
    typeof error === "object" && error && "message" in error ? String((error as { message: unknown }).message) : "";
  return { error: message || "Couldn't hype that comment." };
}

/** Soft-delete through the web's delete_comment; true only when it says it did. */
export async function deleteComment(supabase: Queryable, id: string): Promise<boolean> {
  const { data, error } = await supabase.rpc("delete_comment", { p_id: id });
  return !error && data === true;
}

/** Rewrite your own comment: the web's edit_comment. */
export async function editComment(supabase: Queryable, id: string, body: string): Promise<boolean> {
  const { error } = await supabase.rpc("edit_comment", { p_id: id, p_body: body });
  return !error;
}

/** Pin or unpin on your own post or Shot: the web's set_comment_pinned. */
export async function pinComment(supabase: Queryable, id: string, pinned: boolean): Promise<boolean> {
  const { error } = await supabase.rpc("set_comment_pinned", { p_id: id, p_pinned: pinned });
  return !error;
}

/** One comment, as just written, to add to the thread without reloading it. */
export async function fetchComment(supabase: Queryable, id: string): Promise<Comment | null> {
  const res = await supabase.from("comments").select(COMMENT_COLUMNS).eq("id", id).maybeSingle();
  const row = tolerate(res, "new comment") as Record<string, unknown> | null;
  return row ? { ...normaliseComment(row), hyped: false, reported: false } : null;
}

/**
 * After a pin, the pinned one carries the time and every other loses its
 * pin — there is one pinned comment per post, as the web keeps it.
 */
export function withPin(comments: readonly Comment[], id: string, pinned: boolean, now = new Date().toISOString()): Comment[] {
  return comments.map((n) =>
    n.id === id ? { ...n, pinned_at: pinned ? now : null } : n.pinned_at ? { ...n, pinned_at: null } : n,
  );
}

/** A comment and its replies leave together, as the web takes them off. */
export function without(comments: readonly Comment[], id: string): Comment[] {
  return comments.filter((n) => n.id !== id && n.parent_id !== id);
}

/** The star flipped, count and all. */
export function flipHype(c: Comment): Comment {
  return { ...c, hyped: !c.hyped, hype_count: (c.hype_count ?? 0) + (c.hyped ? -1 : 1) };
}

/** Roots with their replies, from core. */
export function thread(comments: readonly Comment[]) {
  return threadOf(comments);
}

/**
 * Writes a comment and returns its id.
 *
 * The same `create_comment` RPC the web calls, with the same arguments —
 * it is the function that enforces the rate limit and writes the
 * notification, so posting with an insert instead would skip both.
 *
 * `p_owner_id` is the POST's author, not the commenter: it is who gets
 * told. Passing the wrong one sends the notification to the wrong person,
 * which is silent and wrong rather than broken.
 */
export async function createComment(
  supabase: Queryable,
  args: {
    postId: string;
    /** Whose post it is, when known. The server looks it up and notifies them itself (0245). */
    ownerId?: string | null;
    body: string;
    kind?: "post" | "shot";
    /** The thread's root, when this is a reply. */
    parentId?: string | null;
    /** A photo already uploaded to comment-images. */
    imageUrl?: string | null;
  },
): Promise<{ id: string } | { error: string }> {
  // A Shot's go through create_shot_comment, as the web's sheet sends them.
  const { data, error } =
    args.kind === "shot"
      ? await supabase.rpc("create_shot_comment", {
          p_shot_id: args.postId,
          p_body: args.body,
          p_owner_id: args.ownerId ?? undefined,
          p_parent_id: args.parentId ?? undefined,
          p_image_url: args.imageUrl ?? undefined,
        })
      : await supabase.rpc("create_comment", {
          p_post_id: args.postId,
          p_body: args.body,
          p_owner_id: args.ownerId,
          p_parent_id: args.parentId ?? undefined,
          p_image_url: args.imageUrl ?? undefined,
        });
  if (error || !data) {
    /*
     * Postgres already names the cause, and the web's own note says why
     * that matters: a rate limit reads very differently from a dead
     * session, and one catch-all sentence made every failure look the
     * same and none of them diagnosable.
     */
    const message =
      error && typeof error === "object" && "message" in error
        ? String((error as { message: unknown }).message)
        : "Could not post that.";
    return { error: message };
  }
  return { id: String(data) };
}
