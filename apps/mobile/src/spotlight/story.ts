import { STORY_MS } from "@hypefy/core/spotlight";
import { fillSize } from "@hypefy/core/diary-page";

/**
 * The full-screen view's rules (web DiaryStories), with no React Native so
 * the tests drive them.
 */

export { STORY_MS };

/** The words full screen: a third larger than on a card, longest word still across (~330px). */
export function screenSize(text: string): number {
  const scale = 1.3;
  return Math.min(150, Math.round(fillSize(text, 330 / scale) * scale));
}

export type StoryMove = "close" | "next" | "back" | "none";

/**
 * What a press on the page meant, from how far and how long it moved: a
 * swipe down leaves, a sideways swipe moves (left for next), a short still
 * tap moves by where it landed (the left third goes back), and anything
 * else was a hold to read. The web's onPointerUp, number for number.
 */
export function storyMove(p: { dx: number; dy: number; ms: number; x: number; width: number }): StoryMove {
  const { dx, dy, ms, x, width } = p;
  if (dy > 90 && Math.abs(dy) > Math.abs(dx)) return "close";
  if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) return dx < 0 ? "next" : "back";
  if (ms < 250 && Math.abs(dx) < 10 && Math.abs(dy) < 10) return x < width / 3 ? "back" : "next";
  return "none";
}

/** How full a page's progress segment is, 0 to 1. */
export function segmentFill(i: number, index: number, elapsed: number): number {
  if (i < index) return 1;
  if (i > index) return 0;
  return Math.min(1, elapsed / STORY_MS);
}
