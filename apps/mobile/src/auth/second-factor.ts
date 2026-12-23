/**
 * The two-factor code step, without React, so a test can drive it.
 *
 * The exchange and its words are the web's Verify2faCard: find the verified
 * TOTP factor, challenge and verify in one call, and after two misses stop
 * repeating "didn't match" and say the likely cause (a phone clock set by
 * hand, since the codes are time-based).
 */

export type MfaAuth = {
  mfa: {
    listFactors(): PromiseLike<{
      data: { all?: { id: string; factor_type: string; status: string }[] | null } | null;
      error: unknown;
    }>;
    challengeAndVerify(args: { factorId: string; code: string }): PromiseLike<{ error: unknown }>;
  };
};

/** The verified authenticator to challenge, or null if there is none. */
export async function findTotpFactor(auth: MfaAuth): Promise<string | null> {
  const { data } = await auth.mfa.listFactors();
  const verified = (data?.all ?? []).find(
    (f) => f.factor_type === "totp" && f.status === "verified",
  );
  return verified?.id ?? null;
}

/** Only the six digits; anything pasted around them is dropped. */
export function cleanCode(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, 6);
}

/** What a wrong code says, by how many have already been wrong. */
export function missMessage(previousMisses: number): string {
  return previousMisses >= 2
    ? "Still no. If your phone's clock is set manually, switch it to automatic — these codes are time-based."
    : "That code didn't match. They change every 30 seconds.";
}

/**
 * Checks a code. On success the stored session is now aal2, which is what
 * routeAfterSignIn and the entry router read, so the next launch goes
 * straight to the feed.
 */
export async function verifyCode(
  auth: MfaAuth,
  factorId: string | null,
  rawCode: string,
  previousMisses: number,
): Promise<{ ok: true } | { ok: false; error: string; missed: boolean }> {
  const code = cleanCode(rawCode);
  if (!factorId) {
    return { ok: false, error: "No authenticator is set up on this account.", missed: false };
  }
  if (code.length < 6) return { ok: false, error: "Enter the 6-digit code.", missed: false };
  const { error } = await auth.mfa.challengeAndVerify({ factorId, code });
  if (error) return { ok: false, error: missMessage(previousMisses), missed: true };
  return { ok: true };
}

export type RecoveryTransport = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

/**
 * Spends a recovery code, which turns two-factor off (the route says why it
 * can do no more). The web sends its cookie; the phone has none the site can
 * read, so it sends its access token.
 */
export async function spendRecoveryCode(
  transport: RecoveryTransport,
  site: string,
  token: string | null,
  typed: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const code = typed.trim();
  if (!code) return { ok: false, error: "Enter a recovery code." };
  if (!token) return { ok: false, error: "Sign in again, then use your code." };
  try {
    const res = await transport(`${site}/api/mfa/recover`, {
      method: "POST",
      headers: { "content-type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ code }),
    });
    if (res.ok) return { ok: true };
    const body = (await res.json().catch(() => ({}))) as { error?: string } | null;
    return { ok: false, error: body?.error ?? "Couldn't use that code." };
  } catch {
    return { ok: false, error: "Couldn't use that code." };
  }
}
