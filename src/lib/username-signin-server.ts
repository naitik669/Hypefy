import { USERNAME_SHAPE } from "@hypefy/core/username";
import { UNCONFIRMED, WRONG_LOGIN } from "@hypefy/core/username-signin";

/**
 * POST /api/auth/username, without the server around it so a test can drive
 * it. The route passes the real limiter, lookup and password check.
 *
 * What it must never do is give away the address behind a username. The
 * address is read, used for the password check, and goes no further; every
 * refusal that depends on the account reads the same as a wrong password.
 */

/** Tries from one address, right or wrong. Phones share addresses, so not tighter. */
export const TRIES_PER_IP = 20;
export const IP_WINDOW_SECONDS = 15 * 60;

/**
 * Tries at one username from anywhere. Above what one address can spend in
 * the same hour (80), so nobody can lock a person out from a single place;
 * and email sign-in does not count here, so it stays open either way.
 */
export const TRIES_PER_USERNAME = 100;
export const USERNAME_WINDOW_SECONDS = 60 * 60;

const MAX_PASSWORD = 1024;

type Tokens = { access_token: string; refresh_token: string };

export type UsernameSignInDeps = {
  ipAllowed(): Promise<boolean>;
  usernameAllowed(username: string): Promise<boolean>;
  /** The account's address, or null when nobody has the name. Throws if it could not be read. */
  emailFor(username: string): Promise<string | null>;
  checkPassword(
    email: string,
    password: string,
  ): Promise<{ session: Tokens | null; error: { code?: string; status?: number; message: string } | null }>;
};

export type UsernameSignInAnswer = { status: number; body: Tokens | { error: string } };

const TOO_MANY: UsernameSignInAnswer = {
  status: 429,
  body: { error: "Too many tries. Wait a few minutes and try again." },
};
const WRONG: UsernameSignInAnswer = { status: 401, body: { error: WRONG_LOGIN } };
const BROKEN: UsernameSignInAnswer = {
  status: 503,
  body: { error: "Username sign-in isn't working right now. Use your email instead." },
};

export async function usernameSignIn(input: unknown, deps: UsernameSignInDeps): Promise<UsernameSignInAnswer> {
  const sent = (input && typeof input === "object" ? input : {}) as { username?: unknown; password?: unknown };
  if (typeof sent.username !== "string" || typeof sent.password !== "string" || !sent.password) {
    return { status: 400, body: { error: "Enter your username and password." } };
  }
  const username = sent.username.trim().toLowerCase();

  // Before anything about the account is looked at.
  if (!(await deps.ipAllowed())) return TOO_MANY;
  if (!USERNAME_SHAPE.test(username) || sent.password.length > MAX_PASSWORD) return WRONG;
  if (!(await deps.usernameAllowed(username))) return TOO_MANY;

  let email: string | null;
  try {
    email = await deps.emailFor(username);
  } catch {
    return BROKEN;
  }
  if (!email) return WRONG;

  const { session, error } = await deps.checkPassword(email, sent.password);
  if (error?.status === 429) return TOO_MANY;
  // Only said after the right password, so it tells a stranger nothing.
  if (error?.code === "email_not_confirmed") return { status: 401, body: { error: UNCONFIRMED } };
  // No status, or a 5xx: Supabase did not answer, which is not a wrong password.
  if (error && (!error.status || error.status >= 500)) return BROKEN;
  if (error || !session) return WRONG;

  // Two fields by name. The session also carries the user, address included.
  return {
    status: 200,
    body: { access_token: session.access_token, refresh_token: session.refresh_token },
  };
}
