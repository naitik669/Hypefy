"use client";

import { createPortal } from "react-dom";
import { Avatar } from "@/components/ui/Avatar";
import {
  STAGE_CARD,
  STAGE_CARD_PAD,
  STAGE_CARD_PHOTO,
  STAGE_CARD_PHOTO_RADIUS,
  STAGE_CARD_RADIUS,
  STAGE_HANDOVER,
  STAGE_PHOTO_GAP,
  STAGE_PHOTO_X,
  STAGE_PHOTO_Y,
  STAGE_RADIUS,
} from "@hypefy/core/comment-stage";

/**
 * The post, above the comments it opened.
 *
 * His notes 3 and 7: opening comments used to cover the post with a sheet,
 * so the thing being talked about was gone the moment you went to read what
 * was said about it. The sheet rests lower, the post stands in the room
 * above it, and pulling the sheet up does not lose the post — it hands over
 * to a card at the top of the sheet's own content.
 *
 * 31 Dec: that card used to float over the sheet, reserving no room, so at
 * full height it sat on the title and on the first comment. Naitik saw that
 * on his phone. Two parts now, with one rule between them:
 *
 *   StandingPost  this layer, over the room above the sheet, which cannot
 *                 overlap anything because the sheet is below it. It fades
 *                 out as the sheet rises.
 *   StageCard     a real element inside the sheet, which takes the space it
 *                 occupies, so the thread is laid out beneath it. It grows
 *                 and fades in as the sheet rises.
 *
 * Both are one calc() against two custom properties the sheet writes as it
 * moves (BottomSheet's reportTop and reportProgress):
 *
 *   --comments-top  where the sheet's top edge is now, in pixels.
 *   --comments-p    1 while it rests, 0 when it is all the way up.
 *
 * There is deliberately no React in the loop. The sheet is dragged by a
 * finger at 60 frames a second; a state write per frame is the one thing
 * BottomSheet exists to avoid, and a post that re-rendered on every frame of
 * the drag would stutter exactly where the movement has to be smooth.
 */

/** Where the sheet's top edge is, as BottomSheet reports it. */
export const TOP_VAR = "--comments-top";
/** How far through the pull it is: 1 resting, 0 at the top. */
export const P_VAR = "--comments-p";

/** The post a thread is about, as much of it as is shown above the sheet. */
export type StagePost = {
  /** The photo on screen when the comments were opened; null for words only. */
  thumb: string | null;
  name: string;
  username: string | null;
  caption: string | null;
  avatarHue: number | null;
  avatarSrc: string | null;
};

/**
 * `1 - p` fades a thing in as the sheet rises; `p` fades it out. Both ramp
 * over their last stretch rather than the whole travel, so the two never
 * overlap in the middle (his note 3: the standing post has gone by about
 * 60%, and the card arrives after it).
 */
const FADE_IN = `clamp(0, (${STAGE_HANDOVER} - var(${P_VAR}, 1)) / ${STAGE_HANDOVER}, 1)`;
const FADE_OUT = `clamp(0, (var(${P_VAR}, 1) - ${STAGE_HANDOVER}) / ${STAGE_HANDOVER}, 1)`;

/**
 * An opacity that is worked out from the drag.
 *
 * Through a custom property rather than straight into `opacity`, because a
 * property with a `<number>` syntax is the one place a browser will keep an
 * expression for a plain number — and it is also the only form a stylesheet
 * parser will hand back unchanged, which is what lets the test read these
 * numbers at both ends of the travel.
 */
function fade(expression: string): React.CSSProperties {
  return { ["--fade" as string]: expression, opacity: "var(--fade)" } as React.CSSProperties;
}

/** The post standing in the room above the resting sheet. */
export function CommentStage({ post }: { post: StagePost }) {
  if (typeof document === "undefined") return null;

  const p = `var(${P_VAR}, 1)`;
  /*
   * It keeps its place and its size and simply fades: it used to travel and
   * shrink into the sheet, which is what put it on top of the sheet's own
   * contents. The card below takes over instead.
   */
  const photo = {
    left: STAGE_PHOTO_X,
    right: STAGE_PHOTO_X,
    top: STAGE_PHOTO_Y,
    height: `calc(var(${TOP_VAR}, 50vh) - ${STAGE_PHOTO_Y}px - ${STAGE_PHOTO_GAP}px)`,
    borderRadius: STAGE_RADIUS,
    ...fade(FADE_OUT),
  } as const;

  return createPortal(
    <div data-comment-stage className="pointer-events-none fixed inset-0 z-[209]">
      {/* The name over the post while the sheet rests. */}
      <div
        data-stage-name
        className="absolute flex items-center gap-2.5"
        style={{ left: 16, top: 14, ...fade(FADE_OUT) }}
      >
        <Avatar name={post.name} hue={post.avatarHue ?? 280} src={post.avatarSrc ?? undefined} size={34} />
        <span className="text-sm font-bold text-white drop-shadow">{post.name}</span>
      </div>

      {/* The post itself: its photo, or its words when it has none. */}
      {post.thumb ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          data-stage-photo
          src={post.thumb}
          alt=""
          className="absolute object-cover shadow-[0_18px_44px_rgba(0,0,0,0.5)]"
          style={photo}
        />
      ) : (
        <p
          data-stage-words
          className="absolute max-h-[40vh] overflow-hidden text-[17px] leading-relaxed text-white/90"
          style={{ left: 16, right: 16, top: STAGE_PHOTO_Y, ...fade(FADE_OUT) }}
        >
          {post.caption}
        </p>
      )}
    </div>,
    document.body,
  );
}

/**
 * The same post as a card at the top of the sheet, which the sheet lays out.
 *
 * Its height is what makes the room for it, so it grows with the pull rather
 * than appearing over what is already there.
 */
export function StageCard({ post }: { post: StagePost }) {
  const grown = `(1 - var(${P_VAR}, 1))`;
  return (
    <div
      data-stage-card
      className="overflow-hidden px-3"
      style={{ height: `calc(${STAGE_CARD}px * ${grown})`, ...fade(FADE_IN) }}
    >
      <div
        className="flex gap-3 bg-surface"
        style={{ height: STAGE_CARD - 8, borderRadius: STAGE_CARD_RADIUS, padding: STAGE_CARD_PAD }}
      >
        {post.thumb ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            data-stage-card-photo
            src={post.thumb}
            alt=""
            className="shrink-0 object-cover"
            style={{ width: STAGE_CARD_PHOTO, height: STAGE_CARD_PHOTO, borderRadius: STAGE_CARD_PHOTO_RADIUS }}
          />
        ) : (
          <Avatar name={post.name} hue={post.avatarHue ?? 280} src={post.avatarSrc ?? undefined} size={44} />
        )}
        <div className="min-w-0 flex-1 pt-0.5">
          <span className="block truncate text-[15px] font-bold">{post.name}</span>
          {post.caption && <span className="mt-1 line-clamp-2 text-[13px] text-muted">{post.caption}</span>}
        </div>
      </div>
    </div>
  );
}
