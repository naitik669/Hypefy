/**
 * Email codes as a second step: turning them on and off, and giving one at
 * sign-in. Shared by both clients and driven by tests/email-step.test.ts; the
 * database side, and why it is safe, is migration 0243.
 *
 * Typing an emailed code always starts a NEW session, and that session is the
 * proof. So a sign-in goes password session → code → new session, and the
 * password one is ended behind it.
 */
import { readSessionId } from "./login-alert";
import { inboxProven } from "./mfa-gate";
import { askWhetherIn } from "./session-proofs";
import { sendStepUpCode, verifyStepUpCode, type SendResult, type StepUpCodeAuth } from "./step-up";

type Tokens = { access_token: string; refresh_token: string };

/** The slice of the signed-in client's `auth` this needs. */
export type EmailStepAuth = StepUpCodeAuth & {
  getSession(): Promise<{ data: { session: Tokens | null } }>;
  setSession(tokens: Tokens): Promise<{ error: unknown }>;
};

export type EmailStepDb = {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
};

/**
 * A second client that keeps nothing, for the code typed in Settings. Typing
 * it in the signed-in client would swap the live session before the database
 * has agreed, and take an authenticator's session down with it.
 */
export type SideClient = EmailStepDb & {
  auth: StepUpCodeAuth & {
    getSession(): Promise<{ data: { session: Tokens | null } }>;
    signOut(args: { scope: "local" }): Promise<unknown>;
  };
};

const TRY_AGAIN = "Couldn't turn it on. Try again.";

/** Ask to turn it on, and email the code. */
export async function startEmailStep(db: EmailStepDb, side: SideClient, email: string): Promise<SendResult> {
  const { error } = await db.rpc("start_email_step");
  if (error) return { ok: false, error: TRY_AGAIN };
  return sendStepUpCode(side.auth, email);
}

/** Check the code and turn it on. The message to show, or null when it is on. */
export async function finishEmailStep({
  auth,
  db,
  side,
  email,
  code,
  hasAuthenticator,
}: {
  auth: EmailStepAuth;
  db: EmailStepDb;
  side: SideClient;
  email: string;
  code: string;
  hasAuthenticator: boolean;
}): Promise<string | null> {
  const checked = await verifyStepUpCode(side.auth, email, code);
  if (!checked.ok) return checked.error;
  const { error } = await side.rpc("finish_email_step");
  if (error) return TRY_AGAIN;

  // It is on from here. A session that used its authenticator still counts.
  if (hasAuthenticator) {
    await side.auth.signOut({ scope: "local" });
    return null;
  }
  // A password session no longer does, so this client takes over the one the
  // code started. If that fails the next screen asks for a code: not an error.
  const proven = (await side.auth.getSession()).data.session;
  if (proven) {
    const { access_token, refresh_token } = proven;
    const swapped = await auth.setSession({ access_token, refresh_token });
    // The same browser: it keeps its name and its alerts, and raises neither
    // a "New sign-in" nor a "Signed out" (0244).
    if (!swapped.error) {
      try {
        await db.rpc("take_over_session");
      } catch {
        /* the old one stays listed until it expires or is signed out */
      }
    }
  }
  return null;
}

/** Turn it off, after a fresh "Confirm it's you". The database checks for one too. */
export async function stopEmailStep(db: EmailStepDb): Promise<boolean> {
  const { error } = await db.rpc("stop_email_step");
  return !error;
}

/** At sign-in: check the code, and end the session that was waiting for it. */
export async function passEmailStep(
  auth: EmailStepAuth,
  db: EmailStepDb,
  email: string,
  code: string,
): Promise<string | null> {
  const old = await sessionIdOf(auth);
  const checked = await verifyStepUpCode(auth, email, code);
  if (!checked.ok) return checked.error;
  await endOld(db, old);
  return null;
}

async function sessionIdOf(auth: EmailStepAuth): Promise<string | null> {
  return readSessionId((await auth.getSession()).data.session?.access_token);
}

/** Tidying: a session that owes a code opens nothing, so a failure here costs nothing. */
async function endOld(db: EmailStepDb, id: string | null): Promise<void> {
  if (!id) return;
  try {
    await db.rpc("end_my_session", { p_session_id: id });
  } catch {
    /* it stays on the list of devices until it expires or is signed out */
  }
}

/**
 * After the authenticator goes and email codes stay: is this session still
 * in? Only if it was started with an emailed code, or let in by a backup
 * code. If not, the caller goes to the code screen, which is where the
 * database would send it anyway.
 */
export async function stillIn(
  auth: Pick<EmailStepAuth, "getSession"> & { refreshSession(): Promise<unknown> },
  db: EmailStepDb,
): Promise<boolean> {
  await auth.refreshSession();
  if (inboxProven((await auth.getSession()).data.session?.access_token)) return true;
  return (await askWhetherIn(db)) === "in";
}

/** What turning one step off leaves, for the question that asks. */
export function turnOffWords(left: "email" | "authenticator" | null): string {
  if (left === "email") return "Signing in will ask for a code from your email instead.";
  if (left === "authenticator") return "Signing in will ask for a code from your authenticator app instead.";
  return "Your password alone will be enough to sign in again, and your backup codes stop working.";
}
