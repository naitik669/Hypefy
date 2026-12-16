/**
 * Published updates reaching an installed app without closing and reopening
 * it twice (Naitik, 16 Dec 2026).
 *
 * expo-updates on its own checks once at a cold start and applies what it
 * downloads at the NEXT cold start, hence "reopen twice". This asks again
 * whenever the app wakes (launch, or back from the background), downloads
 * what is new, and applies it:
 *
 * - at once, when the download finished within QUICK_MS of waking: the
 *   person has only just come back, so a reload is a brief flash before
 *   they have started doing anything;
 * - otherwise on the way out, the next time the app goes to the background,
 *   so a reload never lands in the middle of what they are doing. They come
 *   back to the new version.
 *
 * Only JavaScript and assets travel this way. A change to native code still
 * needs a new build, and the runtime (1.3.0) must match for an update to be
 * offered at all.
 *
 * Without React or the native module, so the tests drive it.
 */

/** How soon after waking a finished download may reload straight away. */
export const QUICK_MS = 5000;

export type UpdatesApi = {
  isEnabled: boolean;
  checkForUpdateAsync(): Promise<{ isAvailable: boolean }>;
  fetchUpdateAsync(): Promise<{ isNew: boolean }>;
  reloadAsync(): Promise<void>;
};

export function createLiveUpdates(api: UpdatesApi, now: () => number = Date.now) {
  let wokeAt = 0;
  let busy = false;
  let pending = false;

  async function reload(): Promise<void> {
    try {
      await api.reloadAsync();
    } catch {
      // Refused (rare): the downloaded update still applies at the next
      // cold start, as it would have without any of this.
    }
  }

  /** The app came to the foreground (or launched). */
  async function onWake(): Promise<void> {
    wokeAt = now();
    if (!api.isEnabled || busy) return;
    if (pending) {
      // Downloaded earlier and still waiting: now is a quiet moment.
      pending = false;
      await reload();
      return;
    }
    busy = true;
    try {
      const check = await api.checkForUpdateAsync();
      if (!check.isAvailable) return;
      const fetched = await api.fetchUpdateAsync();
      if (!fetched.isNew) return;
      if (now() - wokeAt <= QUICK_MS) await reload();
      else pending = true;
    } catch {
      // Offline, or the update server unreachable: the app carries on as
      // it is, and the next wake asks again.
    } finally {
      busy = false;
    }
  }

  /** The app went to the background. */
  async function onSleep(): Promise<void> {
    if (!pending) return;
    pending = false;
    await reload();
  }

  return { onWake, onSleep };
}
