import { useSyncExternalStore } from "react";

/**
 * Whether Shots is in its desktop shape: a window at least 1024px wide with
 * a mouse (the same test globals.css uses to turn sheets into panels).
 *
 * Read in JS rather than CSS for one thing only: what opening the comments
 * does. On a phone the video shrinks into the space above the comment sheet,
 * and that geometry is written inline every frame of a drag, where no media
 * query can reach it. On the desktop the clip keeps its place and the
 * comments open beside it (3 Dec: "the comments should be at more right so
 * that we can still see the shot"). Everything else about the desktop shape
 * is plain responsive CSS. Web only; the Expo app is always the phone shape.
 */
export const WIDE_SHOTS_QUERY = "(min-width: 1024px) and (pointer: fine)";

function subscribe(cb: () => void) {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const mq = window.matchMedia(WIDE_SHOTS_QUERY);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

export function useWideShots(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => typeof window !== "undefined" && !!window.matchMedia?.(WIDE_SHOTS_QUERY).matches,
    () => false,
  );
}
