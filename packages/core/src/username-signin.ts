import { USERNAME_SHAPE } from "./username";

/**
 * Signing in with a username or an email, as one flow for both clients.
 *
 * An email goes straight to Supabase, as it always has. A username cannot:
 * Supabase only knows addresses, and turning "maya" into Maya's address in
 * the client would hand that address to anyone who typed her username. So a
 * username goes to the site, which looks the address up, checks the password
 * itself, and answers with a session or a refusal, never with the address.
 *
 * Platform-free: the auth client and the transport are passed in.
 */

/** The route that signs a username in. Both clients call it. */
export const USERNAME_SIGNIN_PATH = "/api/auth/username";

/**
 * For a wrong username, email or password alike, so nothing says which half
 * was wrong. Supabase's own words for it ("Invalid login credentials") are
 * replaced below.
 */
export const WRONG_LOGIN = "That didn't match. Check your details and try again.";
/**
 * The same refusal after a username. A name only signs in once its profile is
 * made, so someone who left sign-up halfway needs the email instead. Said to
 * everyone, so it tells nobody which names exist.
 */
export const WRONG_NAME_LOGIN = "That didn't match. Try again, or use your email instead.";

/** Right password, but the code from the email was never typed. */
export const UNCONFIRMED = "Your email isn't confirmed yet. Sign in with your email address and we'll send you a new code.";

/** Whether a sign-in was refused only because the email is not confirmed. Said after the right password, never before. */
export function owesConfirming(error: { message: string; code?: string } | null): boolean {
  return !!error && (error.code === "email_not_confirmed" || /email not confirmed/i.test(error.message));
}

const UNREACHABLE = "Couldn't reach Hypefy. Check your connection and try again.";

export type SignInName =
  | { kind: "empty" }
  | { kind: "email"; email: string }
  | { kind: "username"; username: string };

/** What was typed in "Username or email". "@maya" is the username maya. */
export function readSignInName(typed: string): SignInName {
  const name = typed.trim();
  const bare = name.replace(/^@/, "");
  if (!bare) return { kind: "empty" };
  if (bare.includes("@")) return { kind: "email", email: name };
  return { kind: "username", username: bare.toLowerCase() };
}

/**
 * The address to send a code or a reset link to, or "" when what was typed
 * is not one. Those two still need the email itself: saying "sent to m…@…"
 * for a username would tell a stranger about its owner's address.
 */
export function typedEmail(typed: string): string {
  const name = readSignInName(typed);
  return name.kind === "email" ? name.email : "";
}

type Answer<S> = {
  data: { session: S | null; user: { id: string } | null };
  error: { message: string; code?: string } | null;
};

/** The slice of `supabase.auth` this needs. */
export type SignInAuth<S> = {
  signInWithPassword(args: { email: string; password: string }): Promise<Answer<S>>;
  setSession(tokens: { access_token: string; refresh_token: string }): Promise<Answer<S>>;
};

/** The slice of `fetch` this needs, so a test can stand in for it. */
export type SignInTransport = (
  url: string,
  init: { method: "POST"; headers: Record<string, string>; body: string },
) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;

/**
 * Sign in, answering in the shape signInWithPassword answers in.
 *
 * `site` is "" on the web and the site's origin on the phone.
 */
export async function signInWithName<S>({
  auth,
  transport,
  site,
  name,
  password,
}: {
  auth: SignInAuth<S>;
  transport: SignInTransport;
  site: string;
  name: string;
  password: string;
}): Promise<Answer<S>> {
  const refused = (message: string): Answer<S> => ({
    data: { session: null, user: null },
    error: { message },
  });

  const who = readSignInName(name);
  if (who.kind === "empty") return refused("Enter your username or email.");
  if (who.kind === "email") {
    const answer = await auth.signInWithPassword({ email: who.email, password });
    const wrong = answer.error?.code === "invalid_credentials" || /invalid login credentials/i.test(answer.error?.message ?? "");
    return wrong ? refused(WRONG_LOGIN) : answer;
  }
  // Nobody can have this name, so there is nothing to ask the site.
  if (!USERNAME_SHAPE.test(who.username)) return refused(WRONG_NAME_LOGIN);

  let res: Awaited<ReturnType<SignInTransport>>;
  try {
    res = await transport(`${site}${USERNAME_SIGNIN_PATH}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: who.username, password }),
    });
  } catch {
    return refused(UNREACHABLE);
  }
  const body = (await res.json().catch(() => null)) as {
    error?: unknown;
    access_token?: unknown;
    refresh_token?: unknown;
  } | null;
  if (!res.ok || typeof body?.access_token !== "string" || typeof body.refresh_token !== "string") {
    if (body?.error === WRONG_LOGIN) return refused(WRONG_NAME_LOGIN);
    return refused(typeof body?.error === "string" ? body.error : "Couldn't sign you in. Try again.");
  }
  // From here it is this client's own session: stored and refreshed exactly
  // as one from signInWithPassword, two-factor still owed if it is on.
  return auth.setSession({ access_token: body.access_token, refresh_token: body.refresh_token });
}
