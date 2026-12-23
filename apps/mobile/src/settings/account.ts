import { emailStepOn } from "@hypefy/core/mfa-gate";
import { hasPasswordIdentity } from "@hypefy/core/step-up";
import { exportFileName, gatherExport, type ExportDb } from "@hypefy/core/account-export";

/**
 * Settings → Account on the phone, as steps a test can drive: changing the
 * email, changing or setting the password, and the data download. The
 * website's AccountForms.tsx and DataExport.tsx, call for call and word for
 * word; the screen (AccountForms.tsx, DataExport.tsx here) only draws.
 *
 * Takes the auth client, the database and the file writer as arguments,
 * because @/supabase and Expo's modules cannot be evaluated by Vitest.
 */

type AuthError = { message?: string } | null;
type Factor = { factor_type?: string | null; status?: string | null };

/** The slice of `supabase.auth` this needs. */
export type AccountAuth = {
  getUser(): Promise<{
    data: {
      user: { id: string; email?: string | null; identities?: { provider?: string | null }[] | null; app_metadata?: unknown } | null;
    };
    error?: unknown;
  }>;
  updateUser(change: { email: string } | { password: string }): Promise<{ error: AuthError }>;
  signInWithPassword(args: { email: string; password: string }): Promise<{ error: AuthError }>;
  mfa: { listFactors(): Promise<{ data: { all?: Factor[] | null } | null; error: AuthError }> };
};

export type AccountDb = {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error?: unknown }>;
};

/** "Confirm it's you". Resolves false when the person backs out. */
export type AskIdentity = () => Promise<boolean>;

/** What to show under the form; null when the person backed out. */
export type Said = { ok: boolean; text: string } | null;

export const PASSWORD_MIN = 8;

const OFFLINE = "Couldn't reach Hypefy. Check your connection and try again.";

/** Whether this address is one worth sending: not empty, not the one they have. */
export function canChangeEmail(next: string, current: string): boolean {
  return !!next.trim() && next.trim() !== current;
}

/**
 * Ask for the email to change. Nothing changes until the links sent to both
 * addresses are opened, which is what the message says.
 *
 * Always confirmed first: changing the email is the classic account-takeover
 * step, because after it the way back in belongs to whoever holds the new one.
 */
export async function changeEmail(auth: AccountAuth, confirm: AskIdentity, next: string, current: string): Promise<Said> {
  if (!canChangeEmail(next, current)) return null;
  if (!(await confirm())) return null;
  try {
    const { error } = await auth.updateUser({ email: next.trim() });
    if (error) return { ok: false, text: error.message || OFFLINE };
  } catch {
    return { ok: false, text: OFFLINE };
  }
  return { ok: true, text: "Check both inboxes, confirm the change from the links we sent." };
}

/** Whether the account has a password. null when it could not be read. */
export async function readHasPassword(auth: AccountAuth): Promise<boolean | null> {
  try {
    const { data } = await auth.getUser();
    return data.user ? hasPasswordIdentity(data.user.identities) : null;
  } catch {
    return null;
  }
}

/** Whether the password button does anything yet. */
export function canSavePassword(hasPassword: boolean | null, current: string, next: string): boolean {
  return next.length >= PASSWORD_MIN && (hasPassword === false || !!current);
}

/**
 * Change the password, or set the first one on an account made with Google.
 *
 * The current password is checked by signing in with it, but NOT on an
 * account with two-factor on: that sign-in mints a new session at aal1 and
 * demotes the live one, which the database then refuses. Those accounts
 * confirm with their authenticator, which leaves the session where it is.
 *
 * A factor list that could not be read therefore stops here. Reading it as
 * "no factor" would take exactly the path the paragraph above rules out.
 */
export async function savePassword(
  auth: AccountAuth,
  db: AccountDb,
  confirm: AskIdentity,
  input: { hasPassword: boolean | null; current: string; next: string; email: string },
): Promise<Said> {
  if (!canSavePassword(input.hasPassword, input.current, input.next)) return null;
  const first = input.hasPassword === false;
  try {
    if (first) {
      if (!(await confirm())) return null;
    } else {
      const { data, error } = await auth.mfa.listFactors();
      if (error) return { ok: false, text: OFFLINE };
      const totp = (data?.all ?? []).some((f) => f.factor_type === "totp" && f.status === "verified");
      // Email codes on is the same trap: a password sign-in owes one.
      const who = await auth.getUser();
      if (who.error) return { ok: false, text: OFFLINE };
      if (totp || emailStepOn(who.data.user)) {
        if (!(await confirm())) return null;
      } else {
        const { error: wrong } = await auth.signInWithPassword({ email: input.email, password: input.current });
        if (wrong) return { ok: false, text: "Current password is incorrect." };
      }
    }
    const { error } = await auth.updateUser({ password: input.next });
    if (error) return { ok: false, text: error.message || OFFLINE };
  } catch {
    return { ok: false, text: OFFLINE };
  }
  // The password is changed whether or not the alert is written, so a failure
  // to write it must not be reported as a failure to change the password.
  try {
    await db.rpc("log_security_alert", {
      p_body: first ? "A password was added to your account" : "Your password was changed",
    });
  } catch {
    /* the change stands */
  }
  return {
    ok: true,
    text: first ? "Password set. You can sign in with it as well as Google." : "Password updated.",
  };
}

/** Puts a file somewhere the person chose. False when they backed out. */
export type SaveFile = (name: string, contents: string) => Promise<boolean>;

/** Gather the person's data and save it. */
export async function downloadData(
  auth: Pick<AccountAuth, "getUser">,
  db: ExportDb,
  save: SaveFile,
  now: Date,
): Promise<"saved" | "cancelled" | "failed"> {
  try {
    const { data } = await auth.getUser();
    if (!data.user) return "failed";
    const bundle = await gatherExport(db, data.user, now);
    return (await save(exportFileName(now), JSON.stringify(bundle, null, 2))) ? "saved" : "cancelled";
  } catch {
    return "failed";
  }
}
