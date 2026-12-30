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

/** The thumbnail the photo becomes, and the corner it sits in. */
export const STAGE_THUMB = 92;
export const STAGE_THUMB_X = 16;
export const STAGE_THUMB_Y = 68;
/** The band inside the sheet that the thumbnail sits on. */
export const STAGE_BAND = 128;

/** Where the photo stands while the sheet rests. */
export const STAGE_PHOTO_X = 16;
export const STAGE_PHOTO_Y = 66;
/** The gap it keeps from the resting sheet, which is what sets its height. */
export const STAGE_PHOTO_GAP = 16;

/** The radius it has standing, and the one it has as a thumbnail. */
export const STAGE_RADIUS = 28;
export const STAGE_THUMB_RADIUS = 18;

/**
 * How far through the pull the handover happens: the big name has gone by
 * 60%, and the name beside the thumbnail arrives after it.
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
): { restTop: number; tallTop: number; standing: StageFrame; thumbnail: StageFrame } {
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
    thumbnail: {
      left: STAGE_THUMB_X,
      top: tallTop + STAGE_THUMB_Y,
      width: STAGE_THUMB,
      height: STAGE_THUMB,
      radius: STAGE_THUMB_RADIUS,
    },
  };
}
