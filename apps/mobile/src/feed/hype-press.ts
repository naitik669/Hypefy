import type { HypeState } from "@hypefy/core/hype";

/**
 * What a press of a hype star does, without React: the web's toggleHype
 * (FeedCard, ShotFeedCard, PostPeek). feed/useHypePress.ts gives it a phone.
 */

export type HypeAnswer = {
  play: (kind: "up" | "down") => void;
  /** Success when you hype, a light tap when you take it back. */
  buzz: (kind: "up" | "down") => void;
  toggle: () => void;
};

/** `busy`: the last press is still being written, or it is not known yet whether you hyped it. */
export function pressHype(now: { state: HypeState; busy: boolean }, answer: HypeAnswer): void {
  if (now.busy) return;
  const kind = now.state.hyped ? "down" : "up";
  answer.play(kind);
  answer.buzz(kind);
  answer.toggle();
}

const TAP_MS = 300;
const TAP_PX = 40;

/** Says which tap is the second of a pair: close in time, and on the same spot. */
export function pairOfTaps(): (x: number, y: number, now: number) => boolean {
  let last = { at: 0, x: 0, y: 0 };
  return (x, y, now) => {
    const pair = now - last.at < TAP_MS && Math.hypot(x - last.x, y - last.y) < TAP_PX;
    last = pair ? { at: 0, x: 0, y: 0 } : { at: now, x, y };
    return pair;
  };
}
