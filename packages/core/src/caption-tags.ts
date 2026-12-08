import { extractHashtags } from "./content-utils";

/**
 * At most six hashtags in a caption (asked for 8 Dec).
 *
 * One rule for every caption box (Shots, posts, Shows) so they cannot
 * drift. Tags are counted the way they are stored: distinct, ignoring case,
 * so "#Art #art" is one tag.
 *
 * Shots and posts already posted with more than six are left exactly as
 * they are. Nothing here trims what is already stored.
 */
export const MAX_CAPTION_TAGS = 6;

/** How many distinct hashtags the text carries. */
export function captionTagCount(text: string): number {
  return extractHashtags(text).length;
}

/** Whether the text is within the limit. */
export function captionTagsOk(text: string): boolean {
  return captionTagCount(text) <= MAX_CAPTION_TAGS;
}

/**
 * An edit to a caption, accepted or refused.
 *
 * Refused only when it takes the caption over the limit AND adds a tag:
 * typing or pasting a 7th tag is refused, so is picking a 7th topic, but
 * deleting words from a caption that is somehow already over (a draft
 * from before the limit) is never blocked.
 *
 * Refusing keeps what was there. The caller tells the author why, at the
 * moment it happens, not later on Post.
 */
export function acceptCaptionEdit(
  prev: string,
  next: string,
): { text: string; refused: boolean } {
  const after = captionTagCount(next);
  if (after > MAX_CAPTION_TAGS && after > captionTagCount(prev)) {
    return { text: prev, refused: true };
  }
  return { text: next, refused: false };
}

/**
 * The hashtags to write to a row: distinct, lowercase, at most six.
 *
 * The caption boxes already refuse a 7th tag. This is the same limit
 * applied where the row is written, so anything that gets past a box
 * (an upload saved before the limit and retried now, or a caller that
 * forgot the check) still cannot store more than six.
 */
export function tagsToStore(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of tags) {
    const k = t.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(k);
    if (out.length === MAX_CAPTION_TAGS) break;
  }
  return out;
}

/** The counter shown under a caption box, e.g. "6/6 tags". */
export function tagCounter(text: string): string {
  return `${captionTagCount(text)}/${MAX_CAPTION_TAGS} tags`;
}

/** What the author is told when a 7th tag is refused. */
export const TAG_LIMIT_MESSAGE = `Up to ${MAX_CAPTION_TAGS} hashtags per caption.`;
