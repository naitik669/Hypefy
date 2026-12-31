/**
 * The post above its comments, in numbers (his notes 3 and 7, 30 Dec 2026).
 *
 * Shared, because the two clients draw the same stage by different means —
 * the website interpolates it in CSS against the sheet's own drag, the phone
 * animates between two heights — and a difference in these numbers would be
 * a difference in where the post sits.
 *
 * As drawn on a 412 x 892 screen: the sheet's top edge at 412 for a post
 * with a photo, 250 for one with only words, and 44 when it is pulled all
 * the way up.
 */

/** Where the sheet rests under a post with a photo, as a fraction of the screen. */
export const STAGE_REST_PHOTO = 0.538;
/** And under one with only words, which needs less room above. */
export const STAGE_REST_WORDS = 0.72;

/**
 * The card the post becomes inside the sheet (layout B, 31 Dec 2026).
 *
 * The first build floated the post over the sheet and reserved no room for
 * it, so pulled all the way up it landed on the sheet's title and on the
 * first comment. Naitik saw that on his phone. The post is now a real card
 * at the top of the sheet's own content: it takes the space it occupies, so
 * nothing can be underneath it.
 */
export const STAGE_CARD = 108;
/** The photo inside that card, and the padding around it. */
export const STAGE_CARD_PHOTO = 88;
export const STAGE_CARD_PAD = 10;
export const STAGE_CARD_RADIUS = 20;
export const STAGE_CARD_PHOTO_RADIUS = 14;

/** Where the photo stands while the sheet rests. */
export const STAGE_PHOTO_X = 16;
export const STAGE_PHOTO_Y = 66;
/** The gap it keeps from the resting sheet, which is what sets its height. */
export const STAGE_PHOTO_GAP = 16;

/** The radius it has standing above the sheet. */
export const STAGE_RADIUS = 28;

/**
 * How far through the pull the handover happens: the standing post has gone
 * by 60%, and the card inside the sheet arrives after it.
 */
export const STAGE_HANDOVER = 0.4;

/** Pulled all the way up, the sheet covers this much of the screen. */
export const STAGE_FULL = 0.94;

/** A rectangle the post occupies, in screen pixels. */
export type StageFrame = { left: number; top: number; width: number; height: number; radius: number };

/**
 * Where the post stands, and what it becomes.
 *
 * The website interpolates between these two rectangles in CSS, against the
 * sheet's own drag; the phone animates between them. Worked out here so that
 * the numbers can be driven by a test rather than read out of a stylesheet,
 * and so that neither client can drift from the other.
 */
export function stageFrames(
  width: number,
  height: number,
  hasPhoto: boolean,
): { restTop: number; tallTop: number; standing: StageFrame; card: { height: number; photo: number } } {
  const restTop = height * (1 - (hasPhoto ? STAGE_REST_PHOTO : STAGE_REST_WORDS));
  const tallTop = height * (1 - STAGE_FULL);
  return {
    restTop,
    tallTop,
    standing: {
      left: STAGE_PHOTO_X,
      top: STAGE_PHOTO_Y,
      width: width - STAGE_PHOTO_X * 2,
      height: restTop - STAGE_PHOTO_Y - STAGE_PHOTO_GAP,
      radius: STAGE_RADIUS,
    },
    // Not a frame on the screen: the card is laid out by the sheet, so all
    // either client needs is how tall it is and how big its photo is.
    card: { height: STAGE_CARD, photo: STAGE_CARD_PHOTO },
  };
}
