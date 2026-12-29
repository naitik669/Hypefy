/**
 * Signing up with an email that already has an account.
 *
 * Supabase answers as it would for a new one and sends nothing, so that
 * nobody can learn whose email is on Hypefy. The screen then said "We sent
 * six digits" to a member who waited for a code that never came. So one is
 * sent: the ordinary sign-in code, to the only person who can read it. It
 * signs them in to the account they have, and the screen still says the same
 * to everybody.
 */
type Mailer = {
  signInWithOtp(options: { email: string; options: { shouldCreateUser: false } }): Promise<{ error: unknown }>;
};

/** Kept while the app or tab is open, for "Send again" and for where the code leads. */
let member = "";

export async function mailMember(auth: Mailer, email: string): Promise<void> {
  member = email.trim().toLowerCase();
  // A refusal is not shown: it would say what the screen must not.
  await auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: false } }).catch(() => null);
}

export function isMember(email: string): boolean {
  return member !== "" && member === email.trim().toLowerCase();
}
