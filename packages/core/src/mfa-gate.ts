/**
 * Deciding whether a session still owes a second factor.
 *
 * Pulled out of the middleware so it can be tested. Every branch here is a way
 * to lock a real person out of their own account or to wave an attacker
 * through, and neither is something to find out about in production.
 */

/** The shape this needs from a Supabase user. */
export type FactorLike = { status?: string | null };

/**
 * The assurance level a token was issued at, or null if it cannot be read.
 *
 * Decoded, not verified. That is safe ONLY because the caller has already
 * validated this exact token with getUser() against GoTrue — do not copy this
 * into somewhere that hasn't.
 */
export function readAal(accessToken: string | undefined | null): string | null {
  return readClaims(accessToken)?.aal ?? null;
}

/**
 * Whether this session was started with something sent to the inbox: the
 * same rule as inbox_proven() in migration 0243, which is the one that counts.
 */
export function inboxProven(accessToken: string | undefined | null): boolean {
  const amr = readClaims(accessToken)?.amr;
  return Array.isArray(amr) && amr.some((m) => ["otp", "magiclink", "recovery"].includes(m?.method ?? ""));
}

/** Email codes are on as a second step. The database writes this; the person cannot. */
export function emailStepOn(user: { app_metadata?: unknown } | null | undefined): boolean {
  return (user?.app_metadata as { email_step?: unknown } | null | undefined)?.email_step === true;
}

type Claims = { aal?: string; amr?: { method?: string }[] };

function readClaims(accessToken: string | undefined | null): Claims | null {
  if (!accessToken) return null;
  try {
    const payload = accessToken.split(".")[1];
    if (!payload) return null;
    // atob rather than Buffer: this runs in the edge runtime, where Buffer is
    // not guaranteed. Its absence would throw into the catch below and make
    // every token look like it carries no aal at all — which fails open.
    return JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))) as Claims;
  } catch {
    return null;
  }
}

export function needsSecondFactor({
  hasUser,
  userError,
  factors,
  emailStep = false,
  accessToken,
  isProtected,
  enforce,
}: {
  hasUser: boolean;
  /** getUser() reported a problem — see the fail-open note below. */
  userError: boolean;
  /** From the getUser() RESPONSE, not from the stored cookie. */
  factors: FactorLike[] | null | undefined;
  /** emailStepOn(user), from the same response. */
  emailStep?: boolean;
  accessToken: string | undefined | null;
  isProtected: boolean;
  /** MFA_ENFORCE !== "0" — the kill switch. */
  enforce: boolean;
}): boolean {
  if (!enforce) return false;
  if (!hasUser || !isProtected) return false;

  // Fail OPEN here, unlike the signed-out gate. If GoTrue is briefly
  // unreachable we must not conclude "needs a second factor" and send everyone
  // to a challenge screen that cannot reach GoTrue either.
  if (userError) return false;

  // An unverified factor is an abandoned enrollment, not a second factor.
  // Treating one as real would strand someone who started setup and gave up.
  const hasVerifiedFactor = (factors ?? []).some(
    (f) => f?.status === "verified"
  );
  if (!hasVerifiedFactor && !emailStep) return false;

  if (emailStep && inboxProven(accessToken)) return false;
  // With email codes on, a session is aal2 only by its authenticator, so an
  // account that has none left owes the emailed code.
  return !hasVerifiedFactor || readAal(accessToken) !== "aal2";
}
