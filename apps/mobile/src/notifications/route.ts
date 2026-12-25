import { NOTIF_TARGET_KINDS, webHref, type NotifTarget } from "@hypefy/core/notif-target";

/**
 * Which places a notification can name that this app can actually open.
 *
 * The web answers every target with a path. This app has a screen for all
 * but three of them: calls (web-only by decision), the subscription page and
 * the staff reports queue.
 *
 * **A row whose place this app lacks is NOT made tappable.** That is the
 * whole reason core answers with a place rather than a path: a path would
 * have to be matched against a list of patterns, and a pattern nobody added
 * yet becomes a row that looks tappable and silently does nothing — which is
 * exactly what the website's own notifHref comment was written about, and
 * what shipped there three times. Here it is a `null` the screen has to
 * handle, and the screen says where the thing is instead.
 *
 * Adding a screen means adding a case, and nothing reminds you: posts,
 * Shots and four more got their screens in December 2026 while this file
 * still said "open this on the web" for all of them. The test holds this to
 * every kind in NOTIF_TARGET_KINDS, and each route to a file that exists.
 */
export type MobileRoute =
  | { pathname: "/u/[username]"; params: { username: string } }
  | { pathname: "/messages/[id]"; params: { id: string } }
  | { pathname: "/post/[id]/comments"; params: { id: string } }
  | { pathname: "/post/[id]"; params: { id: string } }
  | { pathname: "/shots"; params: { start: string } }
  | { pathname: "/shows/[showId]"; params: { showId: string } }
  | { pathname: "/show-answers/[showId]"; params: { showId: string } }
  | { pathname: "/shows/collab/[collabId]"; params: { collabId: string } }
  | { pathname: "/messages/spotlight"; params?: { page: string } }
  | { pathname: "/library"; params?: undefined }
  | { pathname: "/settings/security"; params?: undefined }
  | { pathname: "/notifications"; params?: undefined };

export function mobileRoute(t: NotifTarget): MobileRoute | null {
  switch (t.kind) {
    case "profile":
      return { pathname: "/u/[username]", params: { username: t.username } };
    case "conversation":
      return { pathname: "/messages/[id]", params: { id: t.id } };
    case "post-comment":
      // The comments screen is where a comment is. It cannot scroll to the
      // one comment the way the web's post page does — the thread opens at
      // the top — so the comment is found rather than landed on.
      return { pathname: "/post/[id]/comments", params: { id: t.postId } };
    case "show":
      // The Show viewer (app/shows/[showId].tsx, 14 Dec) opens the author's
      // live reel at this Show. One that has expired says so there, as the
      // web's Show page does.
      return { pathname: "/shows/[showId]", params: { showId: t.id } };
    case "activity":
      // Where a push lands when its subject has no screen here. This app has
      // Activity, so that fallback works on both clients.
      return { pathname: "/notifications" };

    case "post":
      return { pathname: "/post/[id]", params: { id: t.id } };
    case "shot":
      // The Shots tab, opened at that Shot, as a profile's tile opens it.
      return { pathname: "/shots", params: { start: t.id } };
    case "show-answers":
      return { pathname: "/show-answers/[showId]", params: { showId: t.id } };
    case "show-collab":
      return { pathname: "/shows/collab/[collabId]", params: { collabId: t.id } };
    case "diary": // the web's /messages/diary redirects to Spotlight
      return { pathname: "/messages/spotlight" };
    case "spotlight":
      return t.page ? { pathname: "/messages/spotlight", params: { page: t.page } } : { pathname: "/messages/spotlight" };
    case "library":
      return { pathname: "/library" };
    case "security":
      return { pathname: "/settings/security" };

    // Reachable on the website, not here:
    case "calls": // web-only by decision, not by omission
    case "subscription": // Premium is not sold in the app (see phoneBody)
    case "moderation": // the reports queue is web-first by decision (1 Dec 2026)
    case "appeal": // a page of the website, opened from the row (webPage)
    case "none": // some notifications are just news
      return null;
  }
}

/**
 * The path of the website page a row opens in the browser, for the one place that is a
 * page to read rather than a screen: how to appeal. Settings opens the same
 * page the same way.
 */
export function webPage(t: NotifTarget): string | null {
  return t.kind === "appeal" ? webHref(t) : null;
}

/**
 * What to say on a row that goes nowhere.
 *
 * Only where there IS somewhere and this app is not it. A notification that
 * genuinely has no destination — a milestone, a sign-in alert — should not
 * be told to go and look for one on the web. Nor one about Premium: Google
 * Play does not let an app send people elsewhere to pay.
 */
export function elsewhere(t: NotifTarget): boolean {
  return t.kind !== "none" && t.kind !== "subscription" && webPage(t) === null && mobileRoute(t) === null;
}

/**
 * A row's words, as this app may say them.
 *
 * The trial reminder (0080) is one text for both clients and names the price
 * and where to manage it. In a Play Store app a price may only be shown for
 * something Play Billing sells, so here it is its first sentence: when the
 * trial ends.
 */
export function phoneBody(type: string, body: string | null): string | null {
  if (type !== "trial_reminder" || !body) return body;
  return body.match(/^[^.]*\./)?.[0] ?? "Your free trial ends soon.";
}

/** The kinds this app opens, for the test that every kind has been decided about. */
export const REACHABLE = [
  "profile",
  "post",
  "post-comment",
  "shot",
  "show",
  "show-answers",
  "show-collab",
  "conversation",
  "diary",
  "spotlight",
  "library",
  "security",
  "activity",
] as const;

/** Every kind core can produce, for the exhaustiveness test. */
export const TARGET_KINDS = NOTIF_TARGET_KINDS;
