/**
 * How much of each mounted Shot the reel lets the browser fetch.
 *
 * Every byte of a Shot comes out of Supabase egress, which on the free tier
 * is 5 GB a month. On 1 Dec 2026 the storage logs showed one iPhone pulling
 * 95 MB of Shot video in a day, the same few clips again and again: every
 * time the reel mounted, Safari opened the active clip AND its neighbours,
 * each with an open-ended byte range, and it does not keep video in its HTTP
 * cache between visits. The reel then asked for:
 *
 *   - the active Shot and the one either side: preload="auto"
 *   - the next two out:                          preload="metadata"
 *
 * so a single visit could start five downloads for one Shot watched. For an
 * MP4 whose index sits at the end of the file, which is how phones write
 * them, "metadata" is not small either: the browser has to reach the end.
 *
 * Now only the Shot on screen loads fully, the one a swipe up lands on gets
 * its metadata so the swipe still opens on a real frame, and nothing else is
 * fetched until it becomes one of those two. The poster covers every other
 * slide, as it already did while a video was loading.
 *
 * The cost: swiping BACK, or two ahead, starts from the poster and buffers
 * instead of being instant. That is the trade, chosen on a metered backend.
 */
export type Preload = "auto" | "metadata" | "none";

/** Preload for the slide at `index` while `active` is on screen. */
export function reelPreload(index: number, active: number): Preload {
  if (index === active) return "auto";
  if (index === active + 1) return "metadata";
  return "none";
}
