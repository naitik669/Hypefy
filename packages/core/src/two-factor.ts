/**
 * Settings → Security, as steps a test can drive: two-step with an
 * authenticator app, and backup codes. Email codes are email-step.ts.
 *
 * Takes the auth client, the database and the transport as arguments, so
 * both clients can share it and neither has to be mounted to test it.
 */

/** Fixed, as on the web: a duplicate friendly name is refused by Supabase. */
export const FACTOR_NAME = "Authenticator";

type AuthError = { message?: string } | null;
type Factor = { id: string; factor_type?: string | null; status?: string | null };

/** The slice of `supabase.auth` this needs. */
export type SecurityAuth = {
  mfa: {
    listFactors(): Promise<{ data: { all?: Factor[] | null } | null; error: AuthError }>;
    enroll(args: {
      factorType: "totp";
      friendlyName: string;
      issuer: string;
    }): Promise<{
      data: { id: string; totp: { qr_code: string; secret: string } } | null;
      error: AuthError;
    }>;
    challengeAndVerify(args: { factorId: string; code: string }): Promise<{ error: unknown }>;
    unenroll(args: { factorId: string }): Promise<{ error: unknown }>;
  };
};

/** The RPCs this needs. */
export type SecurityDb = {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
};

export type Transport = (url: string) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

/**
 * Whether the site can spend a recovery code (GET /api/mfa/recover).
 *
 * true / false as the site answers; null when it could not be asked. The
 * web reads this on its own server; the phone has to ask. Anything but a
 * clear `true` keeps enrolment closed, the web's fail-closed shape.
 */
export async function recoveryReady(transport: Transport, site: string): Promise<boolean | null> {
  try {
    const res = await transport(`${site}/api/mfa/recover`);
    if (!res.ok) return null;
    const body = (await res.json()) as { configured?: unknown } | null;
    return body?.configured === true;
  } catch {
    return null;
  }
}

/** "on" is either step or both: an authenticator's id, and whether email codes are on. */
export type TwoFactor =
  | { stage: "failed" }
  | { stage: "off" }
  | { stage: "on"; factorId: string | null; email: boolean; remaining: number };

/**
 * Whether two-step is on, and how many backup codes are left.
 *
 * "failed" when either could not be read, and nothing is offered then. A
 * switch drawn off for an account that has two-step on is a lie about its
 * safety, and a count read as none would invite the person to replace codes
 * that still work.
 */
export async function loadTwoFactor(auth: SecurityAuth, db: SecurityDb): Promise<TwoFactor> {
  const step = await db.rpc("email_step_on");
  if (step.error || typeof step.data !== "boolean") return { stage: "failed" };
  const email = step.data;
  // An authenticator somebody else set up with only the password (0243). It
  // never let them in, and it goes before it is drawn here as the owner's.
  if (email && (await db.rpc("drop_unknown_authenticators")).error) return { stage: "failed" };
  const { data, error } = await auth.mfa.listFactors();
  if (error) return { stage: "failed" };
  const verified = (data?.all ?? []).find((f) => f.factor_type === "totp" && f.status === "verified");
  if (!verified && !email) return { stage: "off" };
  const n = await db.rpc("mfa_recovery_codes_remaining");
  if (n.error || typeof n.data !== "number") return { stage: "failed" };
  return { stage: "on", factorId: verified?.id ?? null, email, remaining: n.data };
}

export type Enrolment =
  | { ok: true; factorId: string; qr: string; secret: string }
  | { ok: false; error: string };

/**
 * Start enrolling: clear any unverified factor an abandoned attempt left
 * (it collides with the fixed name), then enrol a new TOTP factor.
 */
export async function startEnrol(auth: SecurityAuth): Promise<Enrolment> {
  const existing = await auth.mfa.listFactors();
  for (const f of existing.data?.all ?? []) {
    if (f.factor_type === "totp" && f.status !== "verified") {
      await auth.mfa.unenroll({ factorId: f.id });
    }
  }
  const { data, error } = await auth.mfa.enroll({
    factorType: "totp",
    friendlyName: FACTOR_NAME,
    issuer: "Hypefy",
  });
  if (error || !data) return { ok: false, error: error?.message ?? "Couldn't start setup. Try again." };
  return { ok: true, factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
}

/** The web's two wrong-code messages; the third try onwards blames the clock. */
export function wrongCodeMessage(earlierMisses: number): string {
  return earlierMisses >= 2
    ? "Still wrong. If your phone's clock is set manually, switch it to automatic — TOTP codes are time-based."
    : "That code didn't match. Codes change every 30 seconds.";
}

/**
 * Confirm the first code. Returns null when two-factor is now on, else the
 * message to show. The security alert is written only after it is on.
 */
export async function confirmEnrol(
  auth: SecurityAuth,
  db: SecurityDb,
  factorId: string,
  code: string,
  earlierMisses: number,
  /** Email codes are on, so the database must be told this one is the owner's. */
  email = false,
): Promise<string | null> {
  const digits = code.replace(/\D/g, "");
  if (digits.length < 6) return "Enter the 6-digit code.";
  const { error } = await auth.mfa.challengeAndVerify({ factorId, code: digits });
  if (error) return wrongCodeMessage(earlierMisses);
  if (email && (await db.rpc("keep_authenticator", { p_factor: factorId })).error) {
    return "Couldn't finish setting it up. Cancel, then turn it on again.";
  }
  await db.rpc("log_security_alert", { p_body: "Two-factor authentication was turned on" });
  return null;
}

/**
 * Turn two-factor off — AFTER a fresh "Confirm it's you", which the screen
 * runs first. Backup codes are cleared with it: they only ever removed the
 * factor, and there is none left to remove.
 *
 * With email codes on, the codes stay, and this session may have been in on
 * the authenticator alone: once it is gone the database refuses it until an
 * emailed code is typed. So the alert is written first, and says "being".
 *
 * Someone who lost it confirmed with a backup code instead, and the auth
 * server refuses them: the database removes it for a code spent just now.
 */
export async function turnOff(
  auth: SecurityAuth,
  db: SecurityDb,
  factorId: string,
  email = false,
): Promise<boolean> {
  if (email) {
    await db.rpc("log_security_alert", { p_body: "The authenticator app is being turned off" });
    return removeFactor(auth, db, factorId);
  }
  if (!(await removeFactor(auth, db, factorId))) return false;
  await db.rpc("clear_mfa_recovery_codes");
  await db.rpc("log_security_alert", { p_body: "Two-factor authentication was turned off" });
  return true;
}

async function removeFactor(auth: SecurityAuth, db: SecurityDb, factorId: string): Promise<boolean> {
  if (!(await auth.mfa.unenroll({ factorId })).error) return true;
  return !(await db.rpc("remove_authenticator", { p_factor: factorId })).error;
}

/** A new set of backup codes, or null when there is none to show. Replaces the old set. */
export async function generateCodes(db: SecurityDb): Promise<string[] | null> {
  const { data, error } = await db.rpc("generate_mfa_recovery_codes");
  if (error || !Array.isArray(data)) return null;
  const codes = data.filter((c): c is string => typeof c === "string");
  return codes.length ? codes : null;
}

/** Turn backup codes off: the saved ones stop working. The alert is written only when they did. */
export async function turnOffCodes(db: SecurityDb): Promise<boolean> {
  const { error } = await db.rpc("clear_mfa_recovery_codes");
  if (error) return false;
  await db.rpc("log_security_alert", { p_body: "Backup codes were turned off" });
  return true;
}

/** The line under "Backup codes". null is two-step being off: there is nothing to back up. */
export function codesLine(remaining: number | null, hasAuthenticator = true): string {
  if (remaining === null) return "Turn on email or the authenticator app first";
  if (remaining === 0)
    return `None saved. If you lose your ${hasAuthenticator ? "phone" : "email"}, you lose your account.`;
  return `${remaining} code${remaining === 1 ? "" : "s"} left`;
}

/** What is copied or shared: the web's downloaded text file, word for word. */
export function codesText(codes: string[]): string {
  return [
    "Hypefy backup codes\n",
    "Each code works once. Keep them somewhere you can reach without your phone.\n\n",
    codes.join("\n"),
    "\n",
  ].join("");
}
