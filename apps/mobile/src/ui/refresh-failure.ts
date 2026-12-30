/**
 * What a screen does when a load fails.
 *
 * With nothing on screen the failure is the page: the reason, and Try again.
 * With something on screen it stays, and a toast says so. Every failure used
 * to take the page over, so one lost request while pulling to refresh threw
 * away a list you were in the middle of reading.
 */

import { rpcErrorText } from "@hypefy/core/rpc-error-text";

/** The toast. It never repeats the reason given: that can be a server's own text. */
export const REFRESH_FAILED = "Couldn't refresh. This is what loaded before.";

export type LoadFailure = { show: "page"; message: string } | { show: "toast"; text: string };

/**
 * The page's reason when nothing we wrote came back. The audit found a failed
 * Home printing "TypeError: Failed to fetch" and a Postgres refusal word for
 * word, so a message that reads as machine text is replaced with this.
 */
export const LOAD_FAILED = "Check your connection and try again.";

export function failedLoad({ hasData, message }: { hasData: boolean; message: string }): LoadFailure {
  return hasData ? { show: "toast", text: REFRESH_FAILED } : { show: "page", message: rpcErrorText(message, LOAD_FAILED) };
}

/**
 * Whether what is on screen may stay for whoever asked this time. Only a
 * different person rules it out: with no signal the phone cannot always say
 * who is signed in, and that is when the list most needs to stay.
 */
export function stillTheirs(shownFor: string | null, askedFor: string | null): boolean {
  return shownFor === null || askedFor === null || shownFor === askedFor;
}
