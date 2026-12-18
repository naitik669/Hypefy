import { findTag, type TagPage } from "@hypefy/core/tag-lookup";
import { row } from "@hypefy/core/query";

/**
 * One hashtag's page: the web's /tag/[tag] (src/app/(app)/tag/[tag]/page.tsx).
 *
 * What is under the tag comes from core's findTag, the web's own lookup,
 * unchanged. Added here: whether you follow it (hashtag_follows), and the
 * follow switch through toggle_hashtag_follow, which answers with where the
 * follow ended up (the web's TagActions).
 */

type Answer = { data: unknown; error: unknown };
type Builder = PromiseLike<Answer> & {
  select(columns: string): Builder;
  eq(column: string, value: unknown): Builder;
  maybeSingle(): PromiseLike<Answer>;
};
export type TagClient = {
  from(table: string): Builder;
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<Answer>;
};

export type TagView = { page: TagPage; following: boolean };

/** Null when the link is not a tag at all (the web's notFound). */
export async function loadTagPage(
  db: TagClient,
  viewerId: string,
  raw: string,
  find: (db: never, raw: string) => Promise<TagPage | null> = findTag as never,
): Promise<TagView | null> {
  const page = await find(db as never, raw);
  if (!page) return null;
  const follow = row(
    await db.from("hashtag_follows").select("tag").eq("user_id", viewerId).eq("tag", page.tag).maybeSingle(),
    "hashtag_follows",
  );
  return { page, following: !!follow };
}

/** Flips the follow; the answer is where it ended up, or null when it was refused. */
export async function toggleTagFollow(db: TagClient, tag: string): Promise<boolean | null> {
  const { data, error } = await db.rpc("toggle_hashtag_follow", { p_tag: tag });
  if (error) return null;
  return data === true;
}

/** The web's toast words after a follow switch. */
export function followNotice(tag: string, now: boolean): string {
  return now ? `Following #${tag}. More of it in your feed.` : `Unfollowed #${tag}`;
}
