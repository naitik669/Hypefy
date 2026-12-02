/**
 * Uploads run one at a time; the rest wait in line.
 *
 * Nothing used to stop a second upload starting while one was running, and
 * the two shared one progress bar, one Cancel switch and one resume record.
 * The second reset the first's Cancel, whichever finished first hid the
 * other's bar, and the second's record replaced the first's. Running them in
 * turn keeps each upload's state its own.
 *
 * Takes the work as an argument so the tests drive it. `setRun` replaces it
 * later: the React provider makes the line once (it must outlive renders,
 * since it holds the uploads waiting) and points it at each render's own
 * upload functions from an effect.
 */
export function createUploadLine<J>(
  run: (job: J) => Promise<void>,
  /** Told how many are waiting (not counting the one running) on every change. */
  onWaiting: (n: number) => void,
) {
  const line: J[] = [];
  let busy = false;
  let work = run;

  const pump = () => {
    if (busy) return;
    const next = line.shift();
    onWaiting(line.length);
    if (next === undefined) return;
    busy = true;
    // A failed upload reports its own failure; it must not stop the line.
    void work(next)
      .catch(() => {})
      .finally(() => {
        busy = false;
        pump();
      });
  };

  return {
    setRun(next: (job: J) => Promise<void>) {
      work = next;
    },
    add(job: J) {
      line.push(job);
      onWaiting(line.length);
      pump();
    },
    /** Whether an upload is running now. */
    get busy() {
      return busy;
    },
  };
}
