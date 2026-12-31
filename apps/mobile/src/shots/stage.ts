import { clampPinch } from "@hypefy/core/pinch";

/**
 * Where a Shot's picture sits while its comments are up, and what two
 * fingers do to it: the web's shotStage and pinch (ReelsFeed.tsx). Without
 * React, so the tests drive it.
 */

/** The comments rest at half the screen, and the picture keeps the other half. */
export const TALK = 0.5;
/** Pulled up, they cover the picture: 0.94 of the screen (BottomSheet). */
export const TALK_TALL = 0.94;

/**
 * The picture at rest above the comments: as tall as the half it is given,
 * 9:16, centred across. As a scale and a shift of the full-screen page about
 * its middle, because those are what can follow the sheet every frame. The
 * clip sits at the top of a taller page, so its middle is above the page's
 * and it is brought down by the difference.
 */
export function aboveComments(width: number, height: number, clip = height): { scale: number; shift: number } {
  const room = height * TALK;
  const scale = Math.min(1, (room * 9) / 16 / Math.max(1, width));
  return { scale, shift: room / 2 - height / 2 + ((height - clip) / 2) * scale };
}

type Finger = { pageX: number; pageY: number };
const gap = (t: readonly Finger[]) => Math.hypot(t[0].pageX - t[1].pageX, t[0].pageY - t[1].pageY);

/** One pinch: it begins at two fingers, follows them, and ends when either lifts. */
export function pinch(show: { start: () => void; scale: (to: number) => void; end: () => void }) {
  let from: number | null = null;
  return {
    wants: (touches: readonly Finger[]) => touches.length === 2,
    move(touches: readonly Finger[]) {
      if (touches.length !== 2) {
        this.stop();
        return;
      }
      if (from === null) {
        from = gap(touches);
        show.start();
        return;
      }
      show.scale(clampPinch(1, from, gap(touches)));
    },
    stop() {
      if (from === null) return;
      from = null;
      show.end();
    },
  };
}
