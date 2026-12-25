/**
 * What the reel's hands do, with no React in it so the tests drive it: one
 * tap or two on the clip, and the line at its foot (the web's ReelCard).
 */

/** Two taps this close are one double tap. */
export const DOUBLE_MS = 300;
/** One tap waits this long for a second before it pauses. */
export const SINGLE_MS = 280;

/** The web's handleTap: one tap plays or pauses after a beat, a second within it hypes. */
export function reelTaps(now: () => number = Date.now) {
  let on = { single: () => {}, double: () => {} };
  let last = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const clear = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  return {
    /** What one tap and two do now, given again after every render so the second of a pair sees what the first one changed. */
    answer(next: { single: () => void; double: () => void }) {
      on = next;
    },
    tap() {
      const at = now();
      clear();
      if (at - last < DOUBLE_MS) {
        last = 0;
        on.double();
        return;
      }
      last = at;
      timer = setTimeout(() => {
        timer = null;
        on.single();
      }, SINGLE_MS);
    },
    /** The Shot is going away: a waiting pause must not land on the next one. */
    cancel() {
      clear();
      last = 0;
    },
  };
}

/** Where a finger at `x` across a strip `width` wide puts the Shot, in seconds and 0 to 1. Kept just short of the end, which would replay it. */
export function seekAt(x: number, width: number, start: number, end: number): { p: number; time: number } | null {
  if (!(end > start)) return null;
  const p = Math.min(1, Math.max(0, x / Math.max(1, width)));
  return { p, time: Math.max(start, Math.min(start + p * (end - start), end - 0.05)) };
}

/** "0:07 / 0:15", for the only place a Shot's length is written down. */
export function clockLine(p: number, span: number): string {
  const clock = (sec: number) => {
    const t = Math.max(0, Math.floor(sec));
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
  };
  return `${clock(p * span)} / ${clock(span)}`;
}

/** Where the line should be `ms` from now while the Shot runs, so it glides between the reads instead of stepping. */
export function lineAhead(p: number, ms: number, start: number, end: number): number {
  if (!(end > start)) return 0;
  return Math.min(1, p + ms / 1000 / (end - start));
}
