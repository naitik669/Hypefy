/**
 * Invite links: app.hypefy.chat/i/<code>.
 *
 * A member's link lets up to five people past the invite wall; a staff link
 * made for someone on the waitlist lets one (0234). The code is checked by
 * the database (invite_is_open) and nowhere else — a username never opens
 * the gate, because usernames are public.
 *
 * Opening a link only lets the visitor past the wall and remembers the code.
 * It is counted when an account is made with it (claim_invite), so a link
 * opened and never used costs its owner nothing.
 *
 * Web only for now: the phone app is on hold (26 Nov 2026), and an invite
 * is opened in a browser in any case, before anyone has the app.
 */

export const INVITE_COOKIE = "hypefy_inv";
/** Thirty days: long enough to open the link today and sign up next week. */
export const INVITE_COOKIE_MAX_AGE = 60 * 60 * 24 * 30;

/** Tries at /i/ from one address, per window. A code is 48 random bits. */
export const INVITE_TRIES = 20;
export const INVITE_WINDOW_SECONDS = 15 * 60;

export const SITE = "https://app.hypefy.chat";

/** The code as the database stores it, or null if it cannot be one. */
export function normaliseInviteCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const code = raw.trim().toLowerCase();
  return /^[a-z0-9]{12}$/.test(code) ? code : null;
}

export function inviteUrl(code: string): string {
  return `${SITE}/i/${code}`;
}

/** The words that go with a waitlist invite, ready to paste into an email. */
export function waitlistMessage(code: string): string {
  return `You asked to hear when Hypefy opened. Here's your way in: ${inviteUrl(code)}`;
}

export type InviteDecision =
  | { kind: "slow-down" }
  | { kind: "closed" }
  | { kind: "open"; code: string; gateToken: string | null };

/**
 * What /i/<code> does, with everything it depends on passed in, so a test
 * drives the real decision rather than reading the route.
 *
 * The rate limit comes first and answers the same whether or not the code
 * was right. A code of the wrong shape is never sent to the database.
 * `gateToken` is null when the wall is off (no APP_INVITE_CODE), and the
 * route then sets no gate cookie, only the remembered code.
 */
export async function decideInvite(
  raw: unknown,
  deps: {
    allowed: () => Promise<boolean>;
    isOpen: (code: string) => Promise<boolean>;
    gateToken: () => Promise<string | null>;
  },
): Promise<InviteDecision> {
  if (!(await deps.allowed())) return { kind: "slow-down" };
  const code = normaliseInviteCode(raw);
  if (!code) return { kind: "closed" };
  if (!(await deps.isOpen(code))) return { kind: "closed" };
  return { kind: "open", code, gateToken: await deps.gateToken() };
}

/**
 * Count a remembered invite against its link, once an account exists.
 *
 * Awaited, not fire-and-forget: a supabase-js builder sends nothing until
 * it is awaited, which is how two recorders wrote no rows for months. The
 * code is forgotten after any answer the server gives, right or wrong, so it
 * is never tried twice; it is kept only when the request itself failed.
 */
export async function claimRememberedInvite(deps: {
  read: () => string | null;
  forget: () => void;
  signedIn: () => Promise<boolean>;
  claim: (code: string) => Promise<{ error: unknown }>;
}): Promise<"none" | "waiting" | "claimed" | "failed"> {
  const code = normaliseInviteCode(deps.read());
  if (!code) return "none";
  if (!(await deps.signedIn())) return "waiting";
  const { error } = await deps.claim(code);
  if (error) return "failed";
  deps.forget();
  return "claimed";
}
