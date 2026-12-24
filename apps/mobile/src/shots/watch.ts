import { WATCH_MS, recordWatch } from "@hypefy/core/watched";
import { advanceWatch, completionOf, startWatch, worthRecording } from "@hypefy/core/watch-session";
import { sendAndForget } from "@hypefy/core/send-and-forget";

/**
 * Watching a Shot on the phone's reel, recorded the way the web's ReelCard
 * records it: two writes, for two questions.
 *
 *  - **Was it watched?** `recordWatch` (core watched): one shot_views row,
 *    once the Shot has been on screen and playing for WATCH_MS. That row
 *    is what the reel's WATCHED_PENALTY reads and what Insights counts as
 *    a view. Before this the phone wrote nothing, so a Shot watched on a
 *    phone was never seen as far as either was concerned.
 *  - **How much of it?** `record_shot_watch`: one call when the Shot
 *    stops being the one on screen, or the app goes to the background,
 *    with the watched time, completion and replays folded from playhead
 *    readings (core watch-session), measured against the trimmed window.
 *
 * Platform difference, kept here: the web folds readings from the video's
 * timeupdate event and flushes on visibilitychange/pagehide. expo-video
 * has no timeupdate the reel subscribes to, so the reel's existing 250ms
 * progress poll feeds `advance`, and the screen flushes on AppState
 * leaving "active", the phone's equivalent of the page being hidden.
 */

export { WATCH_MS };

type Db = {
  from(table: string): { insert(row: Record<string, unknown>): PromiseLike<unknown> };
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<unknown>;
};

export type WatchTracker = {
  /** One playhead reading, in seconds from the start of the trim, and the trim's length. */
  advance(sec: number, windowSec: number): void;
  /** Send what was watched (if worth a round trip) and start again. */
  flush(): void;
};

/** No viewer argument: record_shot_watch reads auth.uid() itself, and refuses your own Shot. */
export function watchTracker(db: Db, shotId: string): WatchTracker {
  let session = startWatch();
  let windowSec = 0;
  return {
    advance(sec, win) {
      // As the web: only a window with a length is a reading worth keeping.
      if (!(win > 0)) return;
      windowSec = win;
      session = advanceWatch(session, sec);
    },
    flush() {
      const s = session;
      const dur = windowSec;
      session = startWatch();
      if (!worthRecording(s)) return;
      sendAndForget(
        db.rpc("record_shot_watch", {
          p_shot_id: shotId,
          p_watched_ms: Math.round(s.watchedMs),
          p_duration_ms: Math.round(dur * 1000),
          p_completion: Math.round(completionOf(s, dur) * 100),
          p_replays: s.replays,
        }),
      );
    },
  };
}

/** The shot_views row, after WATCH_MS on screen and playing. Returns the cancel. */
export function countAsWatched(db: Db, shotId: string, viewerId: string): () => void {
  const t = setTimeout(() => void recordWatch(db as never, shotId, viewerId), WATCH_MS);
  return () => clearTimeout(t);
}
