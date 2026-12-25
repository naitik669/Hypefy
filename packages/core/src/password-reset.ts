import { askAgainWords, justSentWait } from "./step-up";

/**
 * "Forgot password", the same from both clients.
 *
 * The link has to open anywhere: asked for in the phone app or on one
 * browser, and opened wherever the email is read. The ordinary clients here
 * use PKCE, which leaves half of the key behind where the link was asked for,
 * so every link opened somewhere else was refused, and one asked for in the
 * phone app could never work at all (it opens the website).
 *
 * So the link is asked for by a client with no PKCE (each client's
 * createSideClient), and Supabase puts the session after the # of the address
 * it opens. A browser never sends that part to a server; the reset page reads
 * it and wipes it from the address bar.
 */

/**
 * Where the email's link ends. It stays the callback, not /reset-password
 * itself, because this is the address Supabase already allows; the callback
 * passes it on, and the browser carries the # along.
 */
export const RESET_RETURN = "/auth/callback?next=/reset-password";

type AuthError = { message?: string } | null;

/** The one call this needs. Pass the side client's `auth`, never the signed-in one. */
export type ResetAuth = {
  resetPasswordForEmail(email: string, options: { redirectTo: string }): Promise<{ error: AuthError }>;
};

/** Email the link. The words to show, or null when it went. */
export async function sendResetLink(auth: ResetAuth, site: string, address: string): Promise<string | null> {
  try {
    const { error } = await auth.resetPasswordForEmail(address, { redirectTo: `${site}${RESET_RETURN}` });
    if (!error) return null;
    const wait = justSentWait(error);
    if (wait !== null) return askAgainWords(wait);
    return error.message || "Couldn't send the link. Try again in a minute.";
  } catch {
    return "Couldn't reach Hypefy. Check your connection and try again.";
  }
}

export type RecoveryLink =
  | { kind: "tokens"; access_token: string; refresh_token: string }
  /** Supabase refused the link: too old, or already used. */
  | { kind: "refused" }
  | { kind: "none" };

/** What a reset link left after the #. Only a recovery link counts, not any session. */
export function readRecoveryLink(hash: string): RecoveryLink {
  const said = new URLSearchParams(hash.replace(/^#/, ""));
  if (said.get("error") || said.get("error_code")) return { kind: "refused" };
  const access_token = said.get("access_token");
  const refresh_token = said.get("refresh_token");
  if (said.get("type") !== "recovery" || !access_token || !refresh_token) return { kind: "none" };
  return { kind: "tokens", access_token, refresh_token };
}

/** The account has an authenticator, and a new password needs its code first. */
export function needsAuthenticator(error: { code?: string; message?: string } | null): boolean {
  return error?.code === "insufficient_aal" || /\bAAL2\b/i.test(error?.message ?? "");
}
