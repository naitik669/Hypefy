/**
 * Who a share can go to, and what a share carries: the parts of the web's
 * ShareSheet that the phone's sheet uses too. Moved here from
 * src/components/feed/ShareSheet.tsx, which re-exports them.
 */

/**
 * Someone or somewhere to send to: a person, or a group chat you are in.
 * `key` is unique across both, since a person's id and a chat's id are
 * different kinds of thing that could in principle collide.
 */
export type Target = {
  key: string;
  kind: "person" | "group";
  /** A person's user id, or a group's conversation id. */
  id: string;
  name: string;
  username: string | null;
  avatar_hue: number | null;
  avatar_url: string | null;
  /** People in a group, you included. */
  members?: number | null;
  /** Shown because you follow each other, not because you interact. */
  filler?: boolean;
};

/**
 * Below this many suggestions, people you follow are added after them, so a
 * new account still has somewhere to send things. They come after a divider
 * and never above anyone you actually interact with.
 */
const THIN = 6;

/**
 * Where a share goes in the chat: a post with several photos is sent with
 * the one that was on screen, so the chat shows that photo and not the first.
 * Exported for tests.
 */
export function shareMetadata(
  targetType: "post" | "shot",
  imageCount: number,
  slide: number,
): { slide: number } | undefined {
  if (targetType !== "post" || imageCount < 2) return undefined;
  return { slide: Math.min(Math.max(Math.trunc(slide) || 0, 0), imageCount - 1) };
}

/**
 * The suggestions, then (only while they are thin) people you follow who are
 * not already in them. Exported for tests.
 */
export function withFiller(suggested: Target[], follows: Target[]): Target[] {
  if (suggested.length >= THIN) return suggested;
  const have = new Set(suggested.map((t) => t.key));
  return [...suggested, ...follows.filter((f) => !have.has(f.key)).map((f) => ({ ...f, filler: true }))];
}
