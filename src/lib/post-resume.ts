import type { PostSlot } from "@/lib/post-media";

/**
 * Retry carries on from where a post upload stopped.
 *
 * A post with ten photos that failed on the ninth used to throw the eight
 * that had landed back out of the bucket, and Retry sent all ten again: on
 * a phone uplink that is minutes of work and megabytes of a data plan for
 * nothing. Now a failure worth retrying keeps the photos that finished, in
 * order, and Retry starts at the first one that did not.
 *
 * What is kept is only ever a whole file: a clip whose poster went up but
 * whose video did not is half a file, and goes back out like before.
 * Cancelling, a failure no retry can fix, and dismissing the banner all
 * still take everything out, so nothing kept here is left behind on
 * purpose. The one gap is the app going away while the banner is showing:
 * the kept list is written beside the pending upload for that, so the
 * banner it comes back as can still either finish the post or clean up.
 */

export type StoredRef = { bucket: string; path: string };

/** One picked file that made it all the way up, and what it stored. */
export type Landed = { slot: PostSlot; files: StoredRef[] };

/**
 * Where an upload of `count` files starts, given what already landed.
 *
 * Trusts `done` only when it still fits the files: a list longer than the
 * post cannot be a prefix of it, so that is a fresh start rather than a
 * post stitched from somebody else's files.
 */
export function resumeFrom(
  count: number,
  done: readonly Landed[] | null | undefined,
): { start: number; slots: PostSlot[]; stored: StoredRef[] } {
  if (!done || done.length === 0 || done.length > count) return { start: 0, slots: [], stored: [] };
  return {
    start: done.length,
    slots: done.map((d) => d.slot),
    stored: done.flatMap((d) => d.files),
  };
}

/**
 * After a failure: which files to keep for Retry, and which to take out.
 *
 * `keep` false (cancelled, or a failure Retry cannot fix) takes out every
 * file stored, the landed ones included. `keep` true holds on to the whole
 * files that landed and takes out only the rest, which is the half-sent
 * file the failure interrupted.
 */
export function afterFailure(
  stored: readonly StoredRef[],
  landed: readonly Landed[],
  keep: boolean,
): { keep: Landed[]; discard: StoredRef[] } {
  if (!keep) return { keep: [], discard: [...stored] };
  const held = new Set(landed.flatMap((l) => l.files.map((f) => `${f.bucket}/${f.path}`)));
  return {
    keep: [...landed],
    discard: stored.filter((f) => !held.has(`${f.bucket}/${f.path}`)),
  };
}

/** Every file a kept list holds, for when it is given up on. */
export function heldFiles(done: readonly Landed[] | null | undefined): StoredRef[] {
  return (done ?? []).flatMap((d) => d.files);
}
