import { SUSPENDED_ERROR } from "@hypefy/core/suspension";

/**
 * When the database asks for a two-factor code the phone did not know about.
 *
 * The launch router reads the account's factors from the STORED session, which
 * can be up to an hour old. Turn two-factor on from the website in that hour
 * and the phone goes on as it was, while the database (migration 0241) refuses
 * every request it makes: screens full of errors, with no way forward. The web
 * does not need this, because its middleware asks for the factors afresh on
 * every page.
 *
 * So every answer passes through here, and that one refusal is reported.
 *
 * So is "Your account is suspended." (0057): a suspension that lands while the
 * app is open refuses every write, and the launch router knows the screen that
 * says why. The web asks again on every page.
 *
 * Without React or Supabase, so the tests drive it.
 */

/** One report a minute: a screen's requests are all refused together. */
export const QUIET_MS = 60_000;

type Fetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export function createOwedWatch(send: Fetch, now: () => number = Date.now) {
  let listener: (() => Promise<void>) | null = null;
  let last = -Infinity;

  async function report(): Promise<void> {
    if (!listener || now() - last < QUIET_MS) return;
    last = now();
    try {
      await listener();
    } catch {
      // Offline, most likely. The next refusal after the quiet minute retries.
    }
  }

  return {
    async fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
      const res = await send(input, init);
      // Only a 403 costs a read, and of a copy: the caller reads the original.
      if (res.status === 403) {
        const body = (await res.clone().json().catch(() => null)) as { details?: unknown; message?: unknown } | null;
        // Not awaited: the caller's own request must not wait on a refresh,
        // which goes through this same fetch.
        if (body?.details === "mfa_required" || body?.message === SUSPENDED_ERROR) void report();
      }
      return res;
    },
    listen(fn: () => Promise<void>): () => void {
      listener = fn;
      return () => {
        if (listener === fn) listener = null;
      };
    },
  };
}
