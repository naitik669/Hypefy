"use client";

import { createPortal } from "react-dom";
import { Avatar } from "@/components/ui/Avatar";
import {
  STAGE_BAND,
  STAGE_HANDOVER,
  STAGE_PHOTO_GAP,
  STAGE_PHOTO_X,
  STAGE_PHOTO_Y,
  STAGE_RADIUS,
  STAGE_THUMB,
  STAGE_THUMB_RADIUS,
  STAGE_THUMB_X,
  STAGE_THUMB_Y,
} from "@hypefy/core/comment-stage";

/**
 * The post, above the comments it opened.
 *
 * His notes 3 and 7: opening comments used to cover the post with a sheet,
 * so the thing being talked about was gone the moment you went to read what
 * was said about it. Now the sheet rests lower, the post stands in the room
 * above it, and pulling the sheet up does not hide the post — it shrinks it
 * into the sheet's own header, where it stays as a thumbnail with the name
 * and caption beside it.
 *
 * Every step of that is one calc() against two custom properties the sheet
 * writes as it moves (BottomSheet's reportTop and reportProgress):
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

/** Every number here is shared with the phone: @hypefy/core/comment-stage. */
const THUMB = STAGE_THUMB;
const THUMB_X = STAGE_THUMB_X;
const THUMB_Y = STAGE_THUMB_Y;
const BAND_H = STAGE_BAND;
const PHOTO_Y = STAGE_PHOTO_Y;
const PHOTO_X = STAGE_PHOTO_X;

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
 * overlap in the middle (his note 3: the big name has gone by about 60%,
 * and the small one arrives after it).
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

export function CommentStage({ post }: { post: StagePost }) {
  if (typeof document === "undefined") return null;

  /** The photo's own place, from standing above the sheet to sitting in it. */
  const p = `var(${P_VAR}, 1)`;
  const size = `calc(${THUMB}px + (100vw - ${PHOTO_X * 2}px - ${THUMB}px) * ${p})`;
  const photo = {
    left: `calc(${THUMB_X}px + ${PHOTO_X - THUMB_X}px * ${p})`,
    top: `calc((var(${TOP_VAR}, 50vh) + ${THUMB_Y}px) * (1 - ${p}) + ${PHOTO_Y}px * ${p})`,
    width: size,
    // 330 tall where the design has it, which is exactly the room between the
    // photo and the resting sheet: stated as that gap, so it holds at any
    // screen height rather than only at the one it was drawn on.
    height: `calc(${THUMB}px + (var(${TOP_VAR}, 50vh) - ${PHOTO_Y}px - ${STAGE_PHOTO_GAP}px - ${THUMB}px) * ${p})`,
    borderRadius: `calc(${STAGE_THUMB_RADIUS}px + ${STAGE_RADIUS - STAGE_THUMB_RADIUS}px * ${p})`,
  } as const;

  return createPortal(
    <div data-comment-stage className="pointer-events-none fixed inset-0 z-[209]">
      {/* The band the post ends up on: a dark wash of the photo itself, so
          the header belongs to the post rather than being a grey strip. */}
      <div
        data-stage-band
        className="absolute inset-x-0 overflow-hidden"
        style={{ top: `var(${TOP_VAR}, 50vh)`, height: BAND_H, ...fade(FADE_IN) }}
      >
        {post.thumb && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={post.thumb} alt="" className="h-full w-full scale-150 object-cover blur-2xl" />
        )}
        <span className="absolute inset-0 bg-black/70" />
      </div>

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
          style={{ left: 16, right: 16, top: PHOTO_Y, ...fade(FADE_OUT) }}
        >
          {post.caption}
        </p>
      )}

      {/* Who said it and what they said, beside the thumbnail, once the sheet
          is most of the way up and the big version has gone. */}
      <div
        data-stage-line
        className="absolute flex flex-col justify-center"
        style={{
          left: THUMB_X + THUMB + 12,
          right: 16,
          top: `calc(var(${TOP_VAR}, 50vh) + ${THUMB_Y}px)`,
          height: THUMB,
          ...fade(FADE_IN),
        }}
      >
        <span className="truncate text-sm font-bold">{post.name}</span>
        {post.caption && <span className="line-clamp-2 text-[13px] text-muted">{post.caption}</span>}
      </div>
    </div>,
    document.body,
  );
}
