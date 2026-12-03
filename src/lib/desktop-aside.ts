/**
 * Which pages get the right-hand column on a wide desktop.
 *
 * Reading pages — feeds, profiles, posts, browsing — where the space beside
 * the column would otherwise be empty. Not the full-bleed or tool pages: Shots
 * is a stage, Messages needs the width for itself, the composer and Settings
 * are tasks, and the admin desk already takes the whole window.
 *
 * Whole segments, the same rule as destinationFor: /profile matches
 * /profile/edit but /shop does not match /shots.
 */
const ASIDE_ROUTES = [
  "/home",
  "/discover",
  "/explore",
  "/search",
  "/profile",
  "/u",
  "/p",
  "/tag",
  "/library",
  "/saved",
  "/collections",
  "/favourites",
  "/marketplace",
  "/shop",
  "/activity",
  "/notifications",
  "/people",
  "/hypers",
] as const;

export function asideShownOn(pathname: string): boolean {
  return ASIDE_ROUTES.some((r) => pathname === r || pathname.startsWith(`${r}/`));
}

/**
 * The search box in the aside is a link to /search, so it is left out on
 * /search itself, where it would be a second box for the same thing.
 */
export function asideShowsSearch(pathname: string): boolean {
  return !(pathname === "/search" || pathname.startsWith("/search/"));
}
