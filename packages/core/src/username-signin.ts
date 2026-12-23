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
 * Supabase's own words for a wrong email or password, used for a wrong
 * username too, so neither way in says which half was wrong.
 */
export const WRONG_LOGIN = "Invalid login credentials";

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
  error: { message: string } | null;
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
  if (who.kind === "email") return auth.signInWithPassword({ email: who.email, password });
  // Nobody can have this name, so there is nothing to ask the site.
  if (!USERNAME_SHAPE.test(who.username)) return refused(WRONG_LOGIN);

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
    return refused(typeof body?.error === "string" ? body.error : "Couldn't sign you in. Try again.");
  }
  // From here it is this client's own session: stored and refreshed exactly
  // as one from signInWithPassword, two-factor still owed if it is on.
  return auth.setSession({ access_token: body.access_token, refresh_token: body.refresh_token });
}
