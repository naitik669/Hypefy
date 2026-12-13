/**
 * Where the app opens, given what reading the stored session returned.
 *
 * A plain function in its own module so a Node test can call it, because
 * the distinction it makes is the kind a source-as-text assertion cannot
 * see: a session that FAILED TO READ is not a session that is absent.
 * Mutation G2 deleted the error branch and the text-based test stayed
 * green, since the failed state's type and its words were both still in
 * the file.
 *
 * The web's RootPage has three outcomes — onboarding, profile setup, home.
 * The middle one is missing here on purpose: the setup stepper is its own
 * screen and lands with the rest of the profile work, and routing to a
 * screen that does not exist is worse than routing to the feed.
 */
import { needsSecondFactor, type FactorLike } from "@hypefy/core/mfa-gate";

export type Entry =
  | { kind: "home" }
  | { kind: "verify-2fa" }
  | { kind: "onboarding" }
  | { kind: "failed"; message: string };

export function entryFor(result: {
  session: unknown;
  error?: { message: string } | null;
}): Entry {
  /*
   * The error is checked FIRST and never collapsed into "no session".
   * Treating a read failure as a sign-out is how a device ends up asking
   * someone to sign in on every launch with nothing to point at — and it
   * would look like working code, because the happy path is identical.
   */
  if (result.error) return { kind: "failed", message: result.error.message };
  if (!result.session) return { kind: "onboarding" };
  return owesSecondFactor(result.session) ? { kind: "verify-2fa" } : { kind: "home" };
}

/**
 * Whether this session still owes its second factor: the account has a
 * verified authenticator and the token was issued at aal1, which is what a
 * password or Google sign-in gives. The web's proxy sends that session to
 * /verify-2fa on every request; the phone had no such step at all, so a
 * two-factor account signed in here with its password alone.
 *
 * The decision is the web's own function, @hypefy/core/mfa-gate, so the two
 * clients cannot disagree about what counts as a verified factor or an aal2
 * token. Two differences, both because of where the phone runs:
 *  - `enforce` is always true. MFA_ENFORCE is a server environment kill
 *    switch the phone cannot read, and a phone that guessed "off" would be
 *    the hole this closes.
 *  - The factors come from the STORED session's user, not from a fresh
 *    getUser(), so that opening the app costs no network call and works
 *    offline. They are as fresh as the last token refresh (at most an hour);
 *    a factor added on the web since then is seen at the next refresh.
 *
 * NOT the enforcement boundary, on either client: RLS does not check aal,
 * so a password alone still reaches the database directly. That is a
 * backend gap and is recorded in the 13 Dec phone audit, not fixed here.
 */
export function owesSecondFactor(session: unknown): boolean {
  const s = session as {
    access_token?: string | null;
    user?: { factors?: FactorLike[] | null } | null;
  } | null;
  if (!s) return false;
  return needsSecondFactor({
    hasUser: !!s.user,
    userError: false,
    factors: s.user?.factors,
    accessToken: s.access_token,
    isProtected: true,
    enforce: true,
  });
}

/** The route each outcome goes to. */
export function routeFor(entry: Entry): "/home" | "/onboarding" | "/verify-2fa" | null {
  if (entry.kind === "failed") return null;
  if (entry.kind === "verify-2fa") return "/verify-2fa";
  return entry.kind === "home" ? "/home" : "/onboarding";
}

/**
 * Where a sign-in that just produced this session goes: the feed, or the
 * code screen first. Every way in (password, Google, a sign-up that came
 * back signed in) goes through here, so none of them can skip the step.
 */
export function routeAfterSignIn(session: unknown): "/home" | "/verify-2fa" {
  return owesSecondFactor(session) ? "/verify-2fa" : "/home";
}
