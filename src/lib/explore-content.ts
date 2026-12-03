import { withoutExcludedPeople } from "@/lib/people-excluded";

/**
 * What the public /explore page features, from what it read.
 *
 * Kept out of the page so a test can drive it: this is the first page a
 * stranger sees, and it featured the three impersonation accounts and two
 * test accounts, by name and with their posts, while /people hid them.
 */

type ExplorePost = {
  user_id: string | null;
  image_urls?: string[] | null;
  image_url?: string | null;
};

export function firstImage(p: { image_urls?: string[] | null; image_url?: string | null }): string | null {
  return p.image_urls?.[0] ?? p.image_url ?? null;
}

/**
 * Posts with a picture, by people not on the hide list, newest first as
 * given. A tile with no picture is a grey square, and a grid of those says
 * less about Hypefy than fewer tiles would.
 */
export function pickExplorePosts<T extends ExplorePost>(rows: readonly T[], limit: number): T[] {
  return withoutExcludedPeople(rows, (p) => p.user_id)
    .filter((p) => firstImage(p))
    .slice(0, limit);
}

/** People to list, without anyone on the hide list. */
export function pickExplorePeople<T extends { id: string }>(rows: readonly T[], limit: number): T[] {
  return withoutExcludedPeople(rows, (p) => p.id).slice(0, limit);
}
