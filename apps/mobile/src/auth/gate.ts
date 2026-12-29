/**
 * The invite wall on the phone, without React, so a test drives it.
 *
 * The web stands its wall in front of /signin and /signup: "invite only"
 * is about who can join, not who may look. The phone had no wall at all,
 * because the web's is a cookie and the phone talks to Supabase directly,
 * so anyone with the app could make an account the website would refuse.
 *
 * The code is checked by the web's own /api/gate, which is open on the
 * gate by design, rate-limited per address (10 tries in 15 minutes) and
 * answers {ok:true} for the shared beta code or a member's open invite
 * code. Nothing on the backend changes. The phone keeps a pass for the
 * web's 30 days (GATE_MAX_AGE) instead of the cookie.
 *
 * Neither wall is access control: Supabase sign-up is reachable with the
 * public anon key on both clients. This is the same front door, not a lock.
 *
 * Not ported: counting a sign-up against a member's invite code. The web
 * remembers the code in a cookie and calls claim_invite after sign-up; the
 * logic for that lives in src/lib/invite-link.ts, which the phone cannot
 * import until it moves to @hypefy/core. So on the phone an invite code
 * lets someone in but is not marked as used. Recorded, not hidden.
 */

/** The web's GATE_MAX_AGE: 30 days. */
export const PASS_DAYS = 30;
const PASS_MS = PASS_DAYS * 24 * 60 * 60 * 1000;
export const PASS_KEY = "hypefy.gate.pass";

export type PassStore = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
};

/** Whether this phone has passed the wall within the last 30 days. */
export async function hasPass(store: PassStore, now = Date.now()): Promise<boolean> {
  try {
    const raw = await store.get(PASS_KEY);
    const at = raw ? Number(raw) : NaN;
    if (!Number.isFinite(at)) return false;
    return now - at >= 0 && now - at < PASS_MS;
  } catch {
    // A store that cannot be read shows the wall again rather than waving
    // someone through: the cost is typing a code once more.
    return false;
  }
}

export async function rememberPass(store: PassStore, now = Date.now()): Promise<void> {
  try {
    await store.set(PASS_KEY, String(now));
  } catch {
    // Not remembered means asked again next time; nothing worse.
  }
}

/**
 * Whether whoever is signed in has met the wall already, on this phone or
 * another: the web's /api/gate/member. An email sign-up starts behind it.
 * Google at sign-in makes an account for anybody, so that one still owes a code
 * until its profile is made, and only unfinished accounts get here.
 */
export function passedBefore(user: { app_metadata?: { provider?: string } } | null): boolean {
  return !!user && user.app_metadata?.provider !== "google";
}

type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

/** Asks the web's /api/gate about a code, with the web's words for each answer. */
export async function checkInviteCode(
  fetchFn: FetchLike,
  site: string,
  code: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!code.trim()) return { ok: false, error: "We don't know that code. Ask your friend, or join the waitlist." };
  try {
    const res = await fetchFn(`${site}/api/gate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    });
    if (res.ok) return { ok: true };
    const data = (await res.json().catch(() => ({}))) as { error?: unknown };
    return {
      ok: false,
      error: typeof data.error === "string" && data.error ? data.error : "We don't know that code. Ask your friend, or join the waitlist.",
    };
  } catch {
    return { ok: false, error: "Check your connection and try again." };
  }
}
