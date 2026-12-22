/**
 * The size and shape of a post or Shot shared into a chat: the web's
 * SharedPostCard and SharedShotCard rules, moved here so the phone's cards
 * are the same width and keep the same shapes.
 */

/** The whole card, frame included. Wider than a shared Shot: posts are usually square or landscape. */
export const POST_CARD_W = 200;
/** Tallest a photo gets in a chat: the feed's own 4:5. */
const TALLEST = 4 / 5;
/** Widest: 16:9. Past that a panorama becomes a strip. */
const WIDEST = 16 / 9;

/**
 * The photo's shape, as width over height.
 *
 * Posts store their composed shape (posts.aspect_ratio), so this is right on
 * the first frame; a post from before that column existed falls back to its
 * picture's own size once it loads, and to a square until then. Exported for
 * tests.
 */
export function postCardRatio(ratio: number | null | undefined): number {
  if (typeof ratio !== "number" || !(ratio > 0)) return 1;
  return Math.min(Math.max(ratio, TALLEST), WIDEST);
}

/**
 * Which photo the card shows: the one that was shared, when the message says,
 * and there is such a photo; otherwise the first. Exported for tests.
 */
export function sharedSlide(urls: string[] | null | undefined, slide: number | null | undefined): number {
  const n = urls?.length ?? 0;
  if (n === 0 || typeof slide !== "number" || !Number.isFinite(slide)) return 0;
  return Math.min(Math.max(Math.trunc(slide), 0), n - 1);
}

/** Every shared Shot is this wide, so a thread of them lines up. */
export const SHOT_CARD_W = 148;
/** The tallest a card gets: a phone Shot, 9:16. */
export const SHOT_CARD_TALLEST = 9 / 16;
/** The shortest: 4:3. Wider clips are cropped to it rather than shrinking to a sliver. */
const SHOT_SHORTEST = 4 / 3;

/**
 * The card's shape, as width over height, from the clip's own size.
 *
 * Shots do not store their shape, so it is read off the poster (or the video,
 * when there is no poster) once it loads. Until then, and for anything that
 * cannot be measured, a phone Shot's 9:16 — which is what nearly all of them
 * are. Exported for tests.
 */
export function shotCardRatio(width: number, height: number): number {
  if (!(width > 0) || !(height > 0)) return SHOT_CARD_TALLEST;
  return Math.min(Math.max(width / height, SHOT_CARD_TALLEST), SHOT_SHORTEST);
}

