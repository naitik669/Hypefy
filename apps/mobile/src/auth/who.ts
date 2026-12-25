/**
 * Who is signed in, telling "nobody" apart from "could not ask".
 *
 * getUser() answers from the server, so with no signal it returns an error
 * and no user. Every tab read that as signed out and sent the person to the
 * launch screen, which read the session stored on the phone, found it, and
 * sent them straight back: a loop with a spinner in it, and never a word
 * about the connection.
 *
 * Imports nothing, so the tests drive it.
 */

/** What a screen says when Hypefy could not be reached (settings/account's words). */
export const OFFLINE = "Couldn't reach Hypefy. Check your connection and try again.";

type AuthError = { name?: string; status?: number; message?: string };

/**
 * The answers that mean the session has gone: no session on the phone, or
 * the server read the token and refused it. A rate limit, a server fault and
 * a request that never arrived say nothing about the session.
 */
const REFUSED = [400, 401, 403, 404];

export function sessionGone(error: unknown): boolean {
  const e = (error ?? {}) as AuthError;
  if (e.name === "AuthSessionMissingError") return true;
  return typeof e.status === "number" && REFUSED.includes(e.status);
}

/**
 * The signed-in user, or null when there is none. Throws when the question
 * could not be asked, with words fit to show, so the screen's own "didn't
 * load" state and its Try again take over instead of the launch screen.
 */
export function signedIn<U>(res: { data: { user: U | null }; error: unknown }): U | null {
  if (res.data?.user && !res.error) return res.data.user;
  if (!res.error || sessionGone(res.error)) return null;
  throw new Error(OFFLINE);
}
