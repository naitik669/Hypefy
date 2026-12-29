/**
 * Shared-code gate for app.hypefy.chat while Hypefy is pre-launch.
 *
 * The public site is hypefy.chat (a separate project); this app is meant to
 * be reachable only by people who have been handed the code. Vercel's own
 * Password Protection needs a paid plan, and its SSO would lock out the
 * native WebView and every tester, so the gate lives here instead.
 *
 * The cookie stores an HMAC of the current code rather than the code
 * itself, so rotating APP_INVITE_CODE invalidates every issued cookie
 * without any extra bookkeeping.
 *
 * Runs inside the proxy (edge), so Web Crypto only — no node:crypto.
 */

export const GATE_COOKIE = "hypefy_invite";

/** 30 days. Long enough that testers are not re-prompted constantly. */
export const GATE_MAX_AGE = 60 * 60 * 24 * 30;

/**
 * Paths that must answer before the gate does.
 *
 * The four pg_cron endpoints are called by Supabase via pg_net, not by a
 * browser, so none of them ever carries a gate cookie: `/api/push`,
 * `/api/oneshot/reap`, `/api/shows/reap` and `/api/moderation/verify`.
 * Gating one stops its job dead. Every one of them checks its own shared
 * secret before doing anything, so being exempt opens nothing — and
 * `tests/cron-endpoints-open.test.ts` reads the URLs straight out of the
 * migrations, so a fifth cannot be added without being listed here.
 *
 * Two of the four were missing, and both failed the way a gated cron always
 * fails — invisibly. `verify-media-hashes` ran every five minutes and got
 * 401 `invite_required`; twelve fingerprints went unverified for sixteen
 * days. `reap-expired-shows` was pointed at the wrong host (fixed in 0192)
 * and the moment that was corrected it met this wall instead, turning its
 * nightly 404 into a nightly 401. pg_net records the answer long after the
 * function has returned "succeeded", which is why neither showed up as a
 * failure anywhere.
 *
 * `/auth/callback` must stay open or the OAuth round-trip cannot complete
 * for someone who already passed the gate in a different tab.
 */
const OPEN_PATHS = [
  "/gate",
  "/api/gate",
  // A member on a browser without the code: answers only a live session.
  "/api/gate/member",
  "/api/version",
  "/auth/callback",

  /*
   * **The two write-only relays, which the gate had been silently
   * breaking.**
   *
   * Found by POSTing to production rather than by reading the code: both
   * answered 401. The gate 401s every `/api/` path without a cookie, and
   * neither of these was on this list.
   *
   * `/api/client-error`'s own comment says it is "deliberately NOT
   * auth-gated: the errors most worth catching happen on /signup and
   * /signin, where nobody is signed in yet. Requiring a session would
   * silently drop exactly those." The gate was doing precisely that, and
   * the reporter's `.catch(() => {})` — correct, since reporting must
   * never throw — meant nothing anywhere said so. Every client error since
   * the gate went up was posted into a 401 and lost.
   *
   * `/api/csp-report` is the collector added for the saved-accounts
   * finding, so the report-only Content-Security-Policy has been
   * collecting nothing either.
   *
   * Safe, and narrow: both are write-only, both answer with nothing but
   * `{ ok }`, and both already limit by IP (20 an hour and 60 an hour). An
   * uninvited visitor gains no read of anything.
   */
  "/api/client-error",
  "/api/csp-report",

  /*
   * In-app account deletion, from the phone.
   *
   * The phone can never carry the gate cookie (see above), and Google Play
   * requires deletion to work INSIDE the app — so gating this route would
   * make the store-mandated button a guaranteed 401. Opening it opens
   * nothing: the route answers 401 to any caller without a valid session or
   * access token of its own, and 403 to an account with a second factor
   * that has not presented it. The only person it can delete is the caller.
   */
  "/api/account/delete",

  /*
   * GIF search, from the phone's GIFs tab. Same reason as deletion: the
   * phone never has the gate cookie. Opening it opens nothing: guardApi
   * answers 401 to any caller without a valid session cookie or access
   * token, and rate-limits the ones with one. It only proxies GIPHY, so
   * the key stays on the server either way.
   */
  "/api/gifs",

  /*
   * Place search, from the phone's location sticker on a Show. The same
   * reasoning as /api/gifs: the phone never has the gate cookie, guardApi
   * 401s any caller without a session cookie or access token, and the route
   * only proxies OpenStreetMap's place search.
   */
  "/api/places",

  /*
   * Song search, from the phone's song picker on a Show. The same reasoning
   * again: no gate cookie on the phone, guardApi 401s anyone without a
   * session cookie or access token, and the route only proxies Apple's
   * public search.
   */
  "/api/music",

  /*
   * Painting a Show's drawing into its photo, from the phone (it has no
   * canvas). Same reasoning: no gate cookie on the phone, guardApi 401s
   * anyone without a session, and the route stores nothing.
   */
  "/api/shows/draw",

  /*
   * Removing the files of a Shot its author deleted on the phone. Same
   * reasoning: no gate cookie on the phone. The route 401s anyone without
   * a session cookie or access token, and removes only the caller's own
   * files that nothing uses any more (src/lib/media-release-route.ts).
   */
  "/api/media/release",

  /*
   * Signing in with a username, from the phone, which never has the gate
   * cookie. Opening it opens nothing: it answers only to an existing
   * account's own password, which Supabase would accept directly anyway,
   * and it counts tries per address and per username.
   */
  "/api/auth/username",

  // The front door.
  //
  // The wall used to stand here, and standing here it made the whole site
  // look like it did not exist: a visitor — or a reviewer, or a crawler —
  // arrived, met a code field, and left. Nothing behind it was reachable
  // even though most of it was public.
  //
  // "Invite only" is about who can JOIN, not about who may look. So the wall
  // moved to /signin and /signup, which is where joining actually happens,
  // and these three became the public face. Nobody gets an account who
  // could not before.
  //
  // Note that this must be the same for everyone. Letting a crawler through
  // a wall that humans still meet is cloaking — a policy violation with a
  // site-level penalty — and it would not even work, since a review is a
  // person opening the URL in a browser.
  "/",
  "/onboarding",
  "/explore",

  // Signing in is for people who are already in. Asked for a code here, a
  // member on a new phone was shut out of their own account. /signup keeps the
  // wall. A new Google account can start at /signin too, but an unfinished one
  // gets no pass (src/app/api/gate/member), so setting it up still needs a code.
  "/signin",
  "/verify-2step",

  // Account recovery has to survive the wall. The callback forwards here
  // after spending the recovery code, so gating it would strand anyone
  // resetting a password on a device that has no gate cookie. The page is
  // useless without a valid recovery session, so it opens nothing else.
  "/reset-password",

  // Same reasoning for the second-factor challenge: a session can be sent
  // here from any device, and one without a gate cookie would meet the wall
  // instead of the code field. The page is useless without a live session, so
  // it opens nothing else either.
  "/verify-2fa",
  "/api/mfa/recover",
  "/api/push",
  "/api/oneshot/reap",
  "/api/shows/reap",
  "/api/moderation/verify",
  // Razorpay's servers carry no gate cookie. The route checks its own
  // signature, so opening it lets nothing else in.
  "/api/billing/webhook",
  // Buying in the Android app. The phone never has the gate cookie, and
  // neither do Google's servers. The first says one public fact, the second
  // takes only a valid access token, the third only its own key.
  "/api/billing/google",
  "/api/billing/google/confirm",
  "/api/billing/google/notify",
  // Whether the Android app may show this person an ad. Token only.
  "/api/ads/context",

  // The legal pages are public by obligation, not convenience. Google's
  // OAuth consent screen, both app stores, and the DPDP Act all require a
  // privacy notice anyone can read without an account — gating these would
  // fail a Google verification review and a Play listing alike.
  "/privacy",
  "/terms",
  "/guidelines",
  // Google Play asks for both of these at a public address: where an account
  // can be deleted without the app, and the standards against child sexual
  // abuse and exploitation. A reviewer opens them signed out.
  "/delete-account",
  "/child-safety",
  // The cookie banner links here before anyone has signed in — it has to open.
  "/cookies",
  // The IT Rules require the Grievance Officer's name and contact to be
  // published, and the public /explore footer links here. Gated, that link
  // landed a stranger on the invite wall.
  "/grievance",
];

/**
 * `/u/` is public so a shared profile — and the QR on a profile card —
 * lands on something a stranger can actually read. The (app) layout
 * already renders a bare shell plus a Join banner for anonymous visitors,
 * which is what these deep links were designed for before the gate
 * existed.
 *
 * `/p/` and `/shots/` are open for the same reason, and now for a second
 * one: AdSense reviews a site by crawling it, and serves contextual ads by
 * reading the page an ad sits on. With only `/u/` reachable, Google's view of
 * Hypefy is a handful of profiles — which is both a likely rejection and,
 * after approval, poor ad context on every page it cannot see.
 *
 * Both pages already handle an anonymous visitor: neither redirects, and the
 * (app) layout renders a bare shell with a Join banner. So this reopens share
 * links as well, which is what they were built for.
 */
// "/i/" is an invite link (0234): it checks its own code against the
// database, and only an open one lets the visitor past.
const OPEN_PREFIXES = ["/_next/", "/icons/", "/onboarding/", "/u/", "/p/", "/shots/", "/i/"];

/**
 * A Showcase board, played or as its grid: tapped from a public profile, so
 * a stranger who can read the profile must be able to open what is on it
 * (before this, a shared profile's Showcase answered "Invite only").
 *
 * Only a board's own address, by id: /showcase/new stays behind the gate.
 * Privacy is the database's job, as on /u/: the showcases and
 * showcase_items read policies require can_see_profile(owner), so a private
 * account's board comes back empty and the page 404s.
 */
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
// The link preview picture beside a page (opengraph-image, with the hash
// suffix Next may add). Chat apps fetch it signed out.
const OG = "\\/opengraph-image(?:-[0-9a-z]+)?";
const OPEN_SHOWCASE = new RegExp(`^\\/showcase\\/${UUID}(?:\\/grid|${OG})?\\/?$`, "i");

/**
 * A Show, by id, and its link preview picture (9 Dec 2026): a shared Show
 * must unfurl in a chat, and the chat app's fetch is signed out. The page
 * already plays for a signed-out visitor (Showcase uses the same viewer).
 * Privacy is the database's: shows_select_public calls can_see_show, which
 * hides a private account's, a Close-friends-only and an expired Show from
 * anon, and the page says "off air". /shows/add and /shows/collab stay shut.
 */
const OPEN_SHOW = new RegExp(`^\\/shows\\/${UUID}(?:${OG})?\\/?$`, "i");

/** A single Show's own address or its preview picture: open to signed-out visitors. */
export function isSharedShowPath(pathname: string): boolean {
  return OPEN_SHOW.test(pathname);
}

const OPEN_FILES = [
  "/favicon.ico",
  "/manifest.webmanifest",
  "/sw.js",
  "/offline.html",
  // The "Copy code" button in our emails. Someone signing up has no pass here.
  "/copy-code.html",
];

export function isOpenPath(pathname: string): boolean {
  if (OPEN_PATHS.includes(pathname)) return true;
  if (OPEN_FILES.includes(pathname)) return true;
  if (OPEN_PREFIXES.some((p) => pathname.startsWith(p))) return true;
  if (OPEN_SHOWCASE.test(pathname)) return true;
  if (isSharedShowPath(pathname)) return true;
  // Static assets served straight out of /public.
  return /\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml|webmanifest)$/.test(
    pathname
  );
}

/** True when the gate is switched off entirely (no code configured). */
export function isGateDisabled(): boolean {
  return !process.env.APP_INVITE_CODE;
}

const encoder = new TextEncoder();

/**
 * HMAC-SHA256 of the invite code under INVITE_COOKIE_SECRET, hex encoded.
 * Falls back to the code itself as the key if no secret is set — weaker,
 * but it keeps a misconfigured deploy working rather than locking everyone
 * out of their own app.
 */
export async function expectedToken(code: string): Promise<string> {
  const secret = process.env.INVITE_COOKIE_SECRET || code;

  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(code));

  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Length-independent, timing-safe comparison. Both inputs are hex digests
 * of fixed length in practice, but an attacker controls the cookie, so the
 * length check is done without an early return.
 */
export function safeEqual(a: string, b: string): boolean {
  const max = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < max; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

/** Does this request already carry a valid gate cookie? */
export async function hasValidGateCookie(
  cookieValue: string | undefined
): Promise<boolean> {
  const code = process.env.APP_INVITE_CODE;
  if (!code) return true; // gate disabled
  if (!cookieValue) return false;
  return safeEqual(cookieValue, await expectedToken(code));
}
