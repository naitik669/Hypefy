/**
 * One page per push of a mouse wheel or trackpad.
 *
 * A wheel notch is one event of about 100px. A trackpad flick is dozens of
 * small ones that keep arriving for up to a second after the fingers lift, so
 * a page turns on the first push and the rest of that run is ignored until it
 * goes quiet.
 */
const PUSH = 40;
const QUIET_MS = 160;
/** Notches closer together than QUIET_MS are one long spin: a page each this often. */
const REPEAT_MS = 600;

export type WheelPager = (e: { deltaY: number; deltaMode?: number }, now: number) => 1 | -1 | 0;

export function createWheelPager(): WheelPager {
  let sum = 0;
  let last = -Infinity;
  let turned = -Infinity;
  let resting = false;
  return ({ deltaY, deltaMode = 0 }, now) => {
    if (now - last > QUIET_MS) {
      sum = 0;
      resting = false;
    }
    last = now;
    // Firefox reports lines, not pixels.
    const dy = deltaMode === 0 ? deltaY : deltaY * 40;
    if (resting) {
      // A wheel held spinning keeps full-size notches; a trackpad's tail shrinks.
      if (now - turned < REPEAT_MS || Math.abs(dy) < PUSH * 2) return 0;
      sum = 0;
    }
    if (Math.sign(dy) !== Math.sign(sum)) sum = 0;
    sum += dy;
    if (Math.abs(sum) < PUSH) return 0;
    const way = sum > 0 ? 1 : -1;
    sum = 0;
    turned = now;
    resting = true;
    return way;
  };
}
