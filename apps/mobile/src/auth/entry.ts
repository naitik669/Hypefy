/**
 * Where the app opens, given what reading the stored session returned.
 *
 * A plain function in its own module so a Node test can call it, because
 * the distinction it makes is the kind a source-as-text assertion cannot
 * see: a session that FAILED TO READ is not a session that is absent.
 * Mutation G2 deleted the error branch and the text-based test stayed
 * green, since the failed state's type and its words were both still in
 * the file.
 *
 * The web's (app) layout sends a signed-in account with no date of birth to
 * /age-check, then one whose profile is not completed to /setup-profile,
 * and only then lets it in, unless it is suspended. The phone does the same, in the same order,
 * from the profile row the launch reads (`profile` below). Until 14 Dec 2026
 * the phone skipped both, so a phone sign-up never chose a username and its
 * Profile tab said to finish on the website.
 */
import { askWhetherIn, type ProofDb } from "@hypefy/core/session-proofs";
import { emailStepOn, needsSecondFactor, type FactorLike } from "@hypefy/core/mfa-gate";
import { parsePrivateProfile } from "@hypefy/core/profile";
import { suspendedNow } from "@hypefy/core/suspension";

export type Entry =
  | { kind: "home" }
  | { kind: "verify-2fa" }
  | { kind: "age-check" }
  | { kind: "setup-profile" }
  | { kind: "suspended" }
  | { kind: "onboarding" }
  | { kind: "failed"; message: string };

/** What the launch gate knows about the account. */
export type ProfileGate = {
  date_of_birth: string | null;
  profile_completed: boolean | null;
  suspended: boolean;
};

export function entryFor(result: {
  session: unknown;
  error?: { message: string } | null;
  /**
   * The profile row, read after the session. Absent or null when it was not
   * read or the read failed: that goes to the feed, which is what the app
   * did before this gate existed, rather than putting a set-up account
   * through setup again because the network blinked.
   */
  profile?: ProfileGate | null;
  /** The database says a backup code let this session in, which its token can't. */
  passed?: boolean;
}): Entry {
  /*
   * The error is checked FIRST and never collapsed into "no session".
   * Treating a read failure as a sign-out is how a device ends up asking
   * someone to sign in on every launch with nothing to point at — and it
   * would look like working code, because the happy path is identical.
   */
  if (result.error) return { kind: "failed", message: result.error.message };
  if (!result.session) return { kind: "onboarding" };
  if (!result.passed && owesSecondFactor(result.session)) return { kind: "verify-2fa" };
  const p = result.profile;
  if (p && !p.date_of_birth) return { kind: "age-check" };
  if (p && !p.profile_completed) return { kind: "setup-profile" };
  if (p?.suspended) return { kind: "suspended" };
  return { kind: "home" };
}

type GateClient = {
  rpc(name: "my_private_profile"): PromiseLike<{ data: unknown; error: unknown }>;
  from(table: string): {
    select(columns: string): {
      eq(column: string, value: string): { maybeSingle(): PromiseLike<{ data: unknown; error: unknown }> };
    };
  };
};

/**
 * Reads the gate, or null if either read failed or found nothing.
 *
 * The birthday comes from my_private_profile, as on the web: the table does
 * not grant that column, and naming it in the select refuses the whole read.
 */
export async function loadProfileGate(
  supabase: GateClient,
  userId: string,
): Promise<ProfileGate | null> {
  try {
    const [row, mine] = await Promise.all([
      supabase.from("profiles").select("profile_completed, suspended_at, suspended_until").eq("id", userId).maybeSingle(),
      supabase.rpc("my_private_profile"),
    ]);
    const own = mine.error ? null : parsePrivateProfile(mine.data);
    if (row.error || !row.data || !own) return null;
    const got = row.data as { profile_completed: boolean | null; suspended_at?: string | null; suspended_until?: string | null };
    return {
      date_of_birth: own.dateOfBirth,
      profile_completed: got.profile_completed,
      suspended: suspendedNow(got.suspended_at, got.suspended_until),
    };
  } catch {
    return null;
  }
}

/**
 * Whether this session still owes its second factor: the account has email
 * codes on and no code was typed, or it has a verified authenticator and the token was issued at aal1, which is what a
 * password or Google sign-in gives. The web's proxy sends that session to
 * /verify-2fa on every request; the phone had no such step at all, so a
 * two-factor account signed in here with its password alone.
 *
 * The decision is the web's own function, @hypefy/core/mfa-gate, so the two
 * clients cannot disagree about what counts as a verified factor or an aal2
 * token. Two differences, both because of where the phone runs:
 *  - `enforce` is always true. MFA_ENFORCE is a server environment kill
 *    switch the phone cannot read, and a phone that guessed "off" would be
 *    the hole this closes.
 *  - The factors come from the STORED session's user, not from a fresh
 *    getUser(), so that opening the app costs no network call and works
 *    offline. They are as fresh as the last token refresh (at most an hour);
 *    a factor added on the web since then is seen at the next refresh.
 *
 * NOT the enforcement boundary, on either client. That is the database
 * (migration 0241), which refuses a session still owing its code whatever
 * the app shows. When it refuses one this function had let through, because
 * the stored factors were out of date, second-factor-owed.ts picks it up.
 */
export function owesSecondFactor(session: unknown): boolean {
  const s = session as {
    access_token?: string | null;
    user?: { factors?: FactorLike[] | null; app_metadata?: unknown } | null;
  } | null;
  if (!s) return false;
  return needsSecondFactor({
    hasUser: !!s.user,
    userError: false,
    factors: s.user?.factors,
    emailStep: emailStepOn(s.user),
    accessToken: s.access_token,
    isProtected: true,
    enforce: true,
  });
}

/**
 * The same question, put to the database when the token says a code is owed,
 * because a backup code leaves no mark on a token (0244). Offline it lets the
 * session on: nothing can be read then, and the database still decides later.
 */
export async function stillOwes(session: unknown, db: ProofDb): Promise<boolean> {
  return owesSecondFactor(session) && (await askWhetherIn(db)) === "owes";
}

/** The route each outcome goes to. */
export function routeFor(
  entry: Entry,
): "/home" | "/onboarding" | "/verify-2fa" | "/age-check" | "/setup-profile" | "/suspended" | null {
  switch (entry.kind) {
    case "failed":
      return null;
    case "verify-2fa":
      return "/verify-2fa";
    case "age-check":
      return "/age-check";
    case "setup-profile":
      return "/setup-profile";
    case "suspended":
      return "/suspended";
    case "home":
      return "/home";
    default:
      return "/onboarding";
  }
}

/**
 * Where a sign-in that just produced this session goes: the code screen,
 * or the entry router at "/", which then reads the profile and decides
 * between age check, setup and the feed. Every way in (password, Google, a
 * sign-up that came back signed in) goes through here, so none of them can
 * skip a step.
 */
export function routeAfterSignIn(session: unknown): "/" | "/verify-2fa" {
  return owesSecondFactor(session) ? "/verify-2fa" : "/";
}
