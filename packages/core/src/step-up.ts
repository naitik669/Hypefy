/**
 * "Confirm it's you": which challenge an account can actually answer.
 *
 * The step-up used to offer two: the authenticator code when there is a
 * verified factor, and the password otherwise. An account made with
 * "Continue with Google" has no password, so for those people the prompt
 * asked for something that does not exist, and every step behind it was
 * closed to them: deleting the account, changing the email or password,
 * turning on 2FA, the Vault and the chat lock. That was 9 of 25 accounts on
 * 26 Nov 2026.
 *
 * Those accounts get a one-time code sent to their email instead. Like the
 * password path, verifying it mints a fresh session at aal1, which is
 * harmless here for the same reason: this branch only runs when there is no
 * second factor to demote.
 */
import { countdown, RESEND_SECONDS } from "./signup-flow";

export type StepUpMethod = "totp" | "password" | "email_code";

export type StepUpFactor = { factor_type?: string | null; status?: string | null };
export type StepUpIdentity = { provider?: string | null };

/**
 * Whether the account has a password to type.
 *
 * Supabase records a password sign-up as an identity whose provider is
 * "email"; an account that only ever used Google has no such identity and no
 * password. Read from the identities, not the user's email address, which
 * Google accounts have too.
 */
export function hasPasswordIdentity(identities: StepUpIdentity[] | null | undefined): boolean {
  return (identities ?? []).some((i) => i.provider === "email");
}

/** The challenge to show. A verified authenticator always wins. */
export function stepUpMethod(input: {
  factors: StepUpFactor[] | null | undefined;
  identities: StepUpIdentity[] | null | undefined;
  /**
   * Email codes are on as a second step. Typing the password would start a
   * session that owes one, and put the person out of what they were doing.
   */
  emailStep?: boolean;
}): StepUpMethod {
  const totp = (input.factors ?? []).some(
    (f) => f.factor_type === "totp" && f.status === "verified",
  );
  if (totp) return "totp";
  if (input.emailStep) return "email_code";
  return hasPasswordIdentity(input.identities) ? "password" : "email_code";
}

type AuthError = { message?: string } | null;

/** The two calls the email-code path needs, taken as an argument so a test can drive it. */
export type StepUpCodeAuth = {
  signInWithOtp(args: {
    email: string;
    options: { shouldCreateUser: boolean };
  }): Promise<{ error: AuthError }>;
  verifyOtp(args: { email: string; token: string; type: "email" }): Promise<{ error: AuthError }>;
};

export type SendResult = { ok: true; /** Seconds before another can be asked for. */ wait: number } | { ok: false; error: string };

/**
 * Seconds left, when sending was refused because the last email to this
 * person went out moments ago; null for any other refusal. The project's own
 * hourly limit answers with the same code and names no seconds: then nothing
 * went out, and that is a failure.
 */
export function justSentWait(error: unknown): number | null {
  const message = (error as { message?: unknown } | null)?.message;
  const found = typeof message === "string" ? /after (\d+) seconds?/i.exec(message) : null;
  return found ? Math.max(1, Number(found[1])) : null;
}

/** For a link rather than a code: the last email may have been something else. */
export const askAgainWords = (wait: number) =>
  `We emailed you a moment ago. Try again in ${wait} second${wait === 1 ? "" : "s"}.`;

/** The button under a code field. */
export const resendLabel = (wait: number) => (wait > 0 ? `Send a new code in ${countdown(wait)}` : "Send a new code");

export type StepUpResult = { ok: true } | { ok: false; error: string };

/**
 * Email the code. Never creates an account: a typo'd or stale address must
 * fail, not sign somebody up.
 *
 * Refused because one just went out is not a failure: that code is in the
 * inbox and still works. Until 23 Dec 2026 it was shown as "Couldn't send",
 * to anyone who closed the switch and opened it again.
 */
export async function sendStepUpCode(auth: StepUpCodeAuth, email: string): Promise<SendResult> {
  if (!email) return { ok: false, error: "This account has no email to send a code to." };
  const { error } = await auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
  if (!error) return { ok: true, wait: RESEND_SECONDS };
  const wait = justSentWait(error);
  if (wait !== null) return { ok: true, wait };
  return { ok: false, error: "Couldn't send the code. Try again in a minute." };
}

/** Check the code. Only digits count, so a pasted "123 456" still works. */
export async function verifyStepUpCode(
  auth: StepUpCodeAuth,
  email: string,
  code: string,
): Promise<StepUpResult> {
  const token = code.replace(/\D/g, "");
  if (!token) return { ok: false, error: "Enter the code from the email." };
  const { error } = await auth.verifyOtp({ email, token, type: "email" });
  if (error) return { ok: false, error: "That code didn't match." };
  return { ok: true };
}
