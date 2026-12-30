/**
 * One finger on a button that also answers a hold: a tap, or hold, slide to
 * something and let go. The web's NavHoldMenu and useSaveMenus pointer
 * handlers. Without React, so the tests drive it with their own clock.
 */

/** Let go within this of where it landed, it did not slide anywhere. */
const STILL_PX = 24;

export type PressAnswers = {
  /** The finger landed: whatever the menu needs can start loading. */
  arm: () => void;
  tap: () => void;
  /** The hold landed. False when there is nothing to raise, and the press stays a tap. */
  open: () => boolean;
  slide: (x: number, y: number) => void;
  /** Let go. `still` when the finger never slid. */
  drop: (still: boolean) => void;
  /** The touch was taken away with the menu up. */
  cancel: () => void;
};

/**
 * Where the button stands, which is measured as the finger lands and can come
 * back after a quick tap has ended. A menu opened before then had nowhere to
 * be drawn, yet the page under it was already told to hold still, and stayed
 * so. The tap waits for the answer instead.
 */
export function standing<T>() {
  let at: T | null = null;
  let waiting: ((at: T) => void) | null = null;
  return {
    at: () => at,
    stands(next: T) {
      at = next;
      const run = waiting;
      waiting = null;
      run?.(next);
    },
    whenKnown(run: (at: T) => void) {
      if (at !== null) run(at);
      else waiting = run;
    },
    away() {
      waiting = null;
    },
  };
}

export function holdPress(ms: number, slop: number, first: PressAnswers) {
  let on = first;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let from = { x: 0, y: 0 };
  let held = false;
  let moved = false;
  const stop = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const far = (x: number, y: number) => Math.hypot(x - from.x, y - from.y);
  return {
    answer(next: PressAnswers) {
      on = next;
    },
    /** The menu is up and following the finger, which must not be taken from it. */
    holding: () => held,
    down(x: number, y: number) {
      stop();
      from = { x, y };
      held = false;
      moved = false;
      on.arm();
      timer = setTimeout(() => {
        timer = null;
        held = on.open();
      }, ms);
    },
    move(x: number, y: number) {
      if (held) on.slide(x, y);
      else if (far(x, y) > slop) {
        moved = true;
        stop();
      }
    },
    up(x: number, y: number) {
      stop();
      if (held) {
        held = false;
        on.drop(far(x, y) < STILL_PX);
      } else if (!moved) on.tap();
    },
    gone() {
      stop();
      if (!held) return;
      held = false;
      on.cancel();
    },
  };
}
