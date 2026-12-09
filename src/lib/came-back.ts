/**
 * Where you were on a page, for when Back brings you to it again.
 *
 * Measured 9 Dec 2026 in a browser against the production build: Back to
 * Home always landed at the top of the feed, and Back to Shots from a
 * creator's profile opened a different Shot. The App Router unmounts a page
 * you leave (Cache Components, which would keep it, is not on), so every
 * page comes back as new and starts from its beginning.
 *
 * This remembers one thing per address (the item you were on) and hands it
 * back only when the page is being reached by Back or Forward. Tapping a tab
 * or a link still starts the page fresh, as it should.
 *
 * Kept in sessionStorage: one tab's history, gone when the tab closes, the
 * same lifetime as the history entries it stands for.
 *
 * Web only, and the Expo app needs no copy: a native stack keeps the screen
 * underneath mounted, so Back there already returns to it as it was.
 */

/** How long after a Back the page may still claim it. Long enough for a
 *  slow server render; short enough that a later tap is not mistaken for it. */
export const BACK_WINDOW_MS = 15_000;

const KEY = "hypefy:came-back";

export type Clock = () => number;
export type Store = Pick<Storage, "getItem" | "setItem">;

type Marks = Record<string, string>;

function readMarks(store: Store): Marks {
  try {
    const raw = JSON.parse(store.getItem(KEY) ?? "{}");
    return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Marks) : {};
  } catch {
    return {};
  }
}

/**
 * The record of the last Back or Forward: which address it landed on and
 * when. Written by the popstate listener, read once by the page that mounts
 * there.
 */
export type Pop = { href: string; at: number } | null;

/** Whether a page mounting at `href` now was reached by that Back. */
export function reachedByBack(pop: Pop, href: string, now: number): boolean {
  if (!pop) return false;
  if (pop.href !== href) return false;
  return now - pop.at >= 0 && now - pop.at <= BACK_WINDOW_MS;
}

/** Remember `id` as where you are at `href`. Null forgets it. */
export function markPlace(store: Store, href: string, id: string | null): void {
  const marks = readMarks(store);
  if (id === null) delete marks[href];
  else marks[href] = id;
  // A long session visits many profiles and reels; keep the newest few.
  const keys = Object.keys(marks);
  for (const k of keys.slice(0, Math.max(0, keys.length - 40))) delete marks[k];
  try {
    store.setItem(KEY, JSON.stringify(marks));
  } catch {
    // Storage full or refused: Back starts at the top, as it did before.
  }
}

/** What was remembered at `href`, whoever asks. */
export function placeAt(store: Store, href: string): string | null {
  const id = readMarks(store)[href];
  return typeof id === "string" ? id : null;
}

/* ---- The browser side: one listener, installed on first use. ---- */

let lastPop: Pop = null;
let listening = false;

function here(): string {
  return window.location.pathname + window.location.search;
}

function listen() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener("popstate", () => {
    lastPop = { href: here(), at: Date.now() };
  });
}

/**
 * Called at module load by anything that wants Back to work, so the listener
 * is in place before the first Back rather than after the page that needs it
 * has already mounted.
 */
export function watchBack(): void {
  listen();
}

/**
 * Where to resume on this page: the remembered id if this mount came from a
 * Back or Forward, otherwise null.
 *
 * The first answer for a Back is kept for a second and then the Back is
 * spent. Kept, because React may run an initialiser twice for one mount
 * (Strict Mode does in development) and both runs must agree. Spent, so that
 * tapping away and back to the same page later does not resume as well.
 */
let claimed: { pop: NonNullable<Pop>; at: number; id: string | null } | null = null;
export function resumeHere(): string | null {
  if (typeof window === "undefined") return null;
  const now = Date.now();
  if (claimed && claimed.pop === lastPop && now - claimed.at <= 1000) return claimed.id;
  const href = here();
  if (!lastPop || !reachedByBack(lastPop, href, now) || claimed?.pop === lastPop) return null;
  const id = placeAt(window.sessionStorage, href);
  claimed = { pop: lastPop, at: now, id };
  return id;
}

/** Remember the item on screen at this address. */
export function rememberHere(id: string | null): void {
  if (typeof window === "undefined") return;
  markPlace(window.sessionStorage, here(), id);
}

/** The address now, to hold on to: by the time a page is leaving, the
 *  address has already changed to where it is going. */
export function hereNow(): string {
  return typeof window === "undefined" ? "" : here();
}

/** Remember the item on screen at an address captured earlier. */
export function rememberAt(href: string, id: string | null): void {
  if (typeof window === "undefined" || !href) return;
  markPlace(window.sessionStorage, href, id);
}

watchBack();
