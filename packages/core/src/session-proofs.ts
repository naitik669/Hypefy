/**
 * What a session has proved since it began, kept by the database because no
 * token can carry it (migration 0244): a backup code that let it in, and
 * "Confirm it's you" answered without signing this browser in twice. Shared by
 * both clients, driven by tests/session-proofs.test.ts.
 */
import { readSessionId } from "./login-alert";
import { tidyRecoveryCode } from "./recovery-code";
import { verifyStepUpCode, type StepUpCodeAuth } from "./step-up";

export type ProofDb = {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
};

type Tokens = { access_token: string };
/** The signed-in client: only read, never changed. */
export type LiveAuth = { getSession(): Promise<{ data: { session: Tokens | null } }> };

/** A second client that keeps nothing. */
export type ProofSide = ProofDb & {
  auth: StepUpCodeAuth & {
    signInWithPassword(args: { email: string; password: string }): Promise<{ error: unknown }>;
  };
};

const OFFLINE = "Couldn't reach Hypefy. Check your connection and try again.";

/** Spend a backup code for this session. The message to show, or null when it worked. */
export async function spendBackupCode(db: ProofDb, typed: string): Promise<string | null> {
  const code = tidyRecoveryCode(typed);
  if (!code) return "Enter a backup code.";
  try {
    const { data, error } = await db.rpc("pass_with_backup_code", { p_code: code });
    if (error) {
      const message = String((error as { message?: unknown }).message ?? "");
      return /rate|limit|too many/i.test(message)
        ? "Too many attempts. Wait a few minutes and try again."
        : "Couldn't check that code. Try again.";
    }
    return data === true ? null : "That code isn't valid, or it has already been used.";
  } catch {
    return OFFLINE;
  }
}

/**
 * For a session whose token says it still owes a code: whether it gave one
 * the token can't show. "unknown" when the database could not be asked.
 */
export async function askWhetherIn(db: ProofDb): Promise<"in" | "owes" | "unknown"> {
  try {
    const { data, error } = await db.rpc("second_factor_ok");
    if (!error) return data === true ? "in" : "owes";
    return (error as { code?: unknown }).code === "PT403" ? "owes" : "unknown";
  } catch {
    return "unknown";
  }
}

/**
 * "Confirm it's you" with a password or an emailed code. Either one starts a
 * session, so it is typed in the side client: that session vouches for this
 * one and ends. The message to show, or null.
 */
async function vouch(
  live: LiveAuth,
  side: ProofSide,
  prove: () => Promise<string | null>,
): Promise<string | null> {
  try {
    const here = readSessionId((await live.getSession()).data.session?.access_token);
    if (!here) return "You've been signed out. Sign in again, then try again.";
    const problem = await prove();
    if (problem) return problem;
    const { error } = await side.rpc("confirm_session", { p_session: here });
    return error ? "Couldn't confirm it's you. Try again." : null;
  } catch {
    return OFFLINE;
  }
}

export const confirmPassword = (
  live: LiveAuth,
  side: ProofSide,
  email: string,
  password: string,
  wrong = "That password isn't right.",
) =>
  vouch(live, side, async () => ((await side.auth.signInWithPassword({ email, password })).error ? wrong : null));

export const confirmEmailCode = (live: LiveAuth, side: ProofSide, email: string, code: string) =>
  vouch(live, side, async () => {
    const checked = await verifyStepUpCode(side.auth, email, code);
    return checked.ok ? null : checked.error;
  });

/** What to show when the auth server refuses a new password or email. */
export function changeProblem(error: { code?: string; message?: string } | null, otherwise: string): string {
  // "Secure password change", if it is ever switched on: only a sign-in from
  // the last day may do it, and confirming no longer makes a new one.
  if (error?.code === "reauthentication_needed") return "Sign out, sign in again, then try once more.";
  return error?.message || otherwise;
}

/** Backing out of a lost authenticator, where only a backup code is left. */
export const LOST_APP = "Lost your authenticator? Turn it off in Settings, Security first.";
