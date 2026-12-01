/**
 * A profile photo is stored twice: a small copy that every screen draws, and
 * the full crop that only the profile card and its photo viewer need.
 *
 * Why. Since the Vercel image optimiser ran out of quota (PR 127), pictures
 * are fetched straight from Supabase at stored size, and Supabase egress on
 * the free tier is 5 GB a month. ImageCropper writes avatars at 1080px, about
 * 190 KB each, and the app paints them into boxes of 24 to 84 CSS pixels on
 * every feed card, comment, chat row and profile header. One face at 384px is
 * about a sixth of that and still sharp at 84px on a 3x screen.
 *
 * How. `avatar_url` points at the SMALL copy, so every reader on the web, in
 * the Expo app, in share cards and in notifications gets the small one with
 * no change at all. The full crop sits next to it under the name the app has
 * always used, `avatar-<ts>.jpg`; the small one adds `-s384`. So:
 *
 *   - a new avatar:  avatar_url = …/avatar-<ts>-s384.jpg, full = …/avatar-<ts>.jpg
 *   - an old avatar: avatar_url = …/avatar-<ts>.jpg, and that IS the full one
 *
 * `avatarFullUrl` strips the marker when it is there and returns the URL
 * untouched when it is not, so an avatar uploaded before this change never
 * asks for a file that does not exist. No migration, no new column, and no
 * stored object is rewritten.
 */

/** The longest edge of the small copy. 84px header × 3x screens = 252; 120px call screen × 3 = 360. */
export const AVATAR_SMALL_EDGE = 384;

/** What distinguishes the small copy's filename. Fixed: changing it orphans every avatar already uploaded. */
export const AVATAR_SMALL_MARKER = `-s${AVATAR_SMALL_EDGE}`;

/** Both storage paths for an avatar uploaded at `stamp` by `userId`. */
export function avatarPaths(userId: string, stamp: number): { full: string; small: string } {
  return {
    full: `${userId}/avatar-${stamp}.jpg`,
    small: `${userId}/avatar-${stamp}${AVATAR_SMALL_MARKER}.jpg`,
  };
}

/** Matches the marker only where it sits: right before the extension, at the end of the path. */
const SMALL_SUFFIX = new RegExp(`${AVATAR_SMALL_MARKER}(\\.[a-z0-9]+)(?=$|[?#])`, "i");

/**
 * The full-size photo for an avatar URL (or storage path).
 *
 * Any query string or fragment is kept. Anything that is not a small copy,
 * including an externally hosted avatar and every avatar uploaded before the
 * small copy existed, comes back exactly as given.
 */
export function avatarFullUrl(url: string): string;
export function avatarFullUrl(url: string | null | undefined): string | null;
export function avatarFullUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  return url.replace(SMALL_SUFFIX, "$1");
}

/**
 * Every stored file behind one avatar path, for removing a replaced avatar.
 *
 * The small copy and its full sibling, or just the one path for an avatar
 * that predates the small copy.
 */
export function avatarFilesOf(path: string): string[] {
  const full = avatarFullUrl(path);
  return full === path ? [path] : [path, full];
}
