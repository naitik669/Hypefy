/**
 * Settings → Security on the phone, as steps a test can drive.
 *
 * The website's /settings/security, decided here and drawn by
 * app/settings/security.tsx: two-factor (src/components/settings/
 * TwoFactorSection.tsx), recovery codes (RecoveryCodes.tsx) and "Sign out
 * everywhere else" (SessionsCard.tsx). Same calls, same order, same words.
 *
 * Takes the auth client, the database and the transport as arguments,
 * because @/supabase pulls in Expo modules that Vitest cannot evaluate.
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
  signOut(args: { scope: "others" }): Promise<{ error: unknown }>;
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

export type TwoFactor = { stage: "off" } | { stage: "on"; factorId: string; remaining: number };

/**
 * Whether two-factor is on, and how many recovery codes are left.
 *
 * A failed factor list reads as "off", as on the web — the only thing "off"
 * offers is "Turn on", which re-lists before it enrols.
 */
export async function loadTwoFactor(auth: SecurityAuth, db: SecurityDb): Promise<TwoFactor> {
  const { data, error } = await auth.mfa.listFactors();
  if (error) return { stage: "off" };
  const verified = (data?.all ?? []).find((f) => f.factor_type === "totp" && f.status === "verified");
  if (!verified) return { stage: "off" };
  const n = await db.rpc("mfa_recovery_codes_remaining");
  return { stage: "on", factorId: verified.id, remaining: typeof n.data === "number" ? n.data : 0 };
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
): Promise<string | null> {
  const digits = code.replace(/\D/g, "");
  if (digits.length < 6) return "Enter the 6-digit code.";
  const { error } = await auth.mfa.challengeAndVerify({ factorId, code: digits });
  if (error) return wrongCodeMessage(earlierMisses);
  await db.rpc("log_security_alert", { p_body: "Two-factor authentication was turned on" });
  return null;
}

/**
 * Turn two-factor off — AFTER a fresh "Confirm it's you", which the screen
 * runs first. Recovery codes are cleared with it: they only ever removed the
 * factor, and there is none left to remove.
 */
export async function turnOff(auth: SecurityAuth, db: SecurityDb, factorId: string): Promise<boolean> {
  const { error } = await auth.mfa.unenroll({ factorId });
  if (error) return false;
  await db.rpc("clear_mfa_recovery_codes");
  await db.rpc("log_security_alert", { p_body: "Two-factor authentication was turned off" });
  return true;
}

/** A new set of recovery codes, or null when the site refused. Replaces the old set. */
export async function generateCodes(db: SecurityDb): Promise<string[] | null> {
  const { data, error } = await db.rpc("generate_mfa_recovery_codes");
  if (error) return null;
  return Array.isArray(data) ? data.filter((c): c is string => typeof c === "string") : [];
}

/** The line under "Recovery codes", in the web's words. */
export function codesLine(remaining: number | null): string {
  if (remaining === null) return "Checking…";
  if (remaining === 0) return "None left. Without one, a lost phone means a lost account.";
  return `${remaining} unused code${remaining === 1 ? "" : "s"} left.`;
}

/** The button under it. */
export function codesButton(remaining: number | null, busy: boolean): string {
  if (busy) return "Generating…";
  return remaining === 0 ? "Generate codes" : "Generate new codes";
}

/** What is copied or shared: the web's downloaded text file, word for word. */
export function codesText(codes: string[]): string {
  return [
    "Hypefy recovery codes\n",
    "Each code works once. Keep them somewhere you can reach without your phone.\n\n",
    codes.join("\n"),
    "\n",
  ].join("");
}

/**
 * End every other session. The alert is written only when it worked.
 *
 * The web also clears its saved-accounts switcher and their encryption keys;
 * the phone holds one session and neither store, so there is nothing to clear.
 */
export async function signOutOthers(auth: SecurityAuth, db: SecurityDb): Promise<boolean> {
  const { error } = await auth.signOut({ scope: "others" });
  if (error) return false;
  await db.rpc("log_security_alert", { p_body: "Signed out of all other devices" });
  return true;
}

/**
 * The QR as SVG markup for react-native-svg's SvgXml. GoTrue hands back the
 * SVG itself, which the web wraps in a data: URL for an <img>; a version
 * that already sends the data: URL is unwrapped rather than drawn as nothing.
 */
export function qrXml(qr: string): string {
  const prefix = /^data:image\/svg\+xml(;[^,]*)?,/.exec(qr);
  if (!prefix) return qr;
  const rest = qr.slice(prefix[0].length);
  if (prefix[1]?.includes("base64")) return globalThis.atob ? globalThis.atob(rest) : rest;
  try {
    return decodeURIComponent(rest);
  } catch {
    return rest;
  }
}
