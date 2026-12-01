/**
 * A small copy of a post photo, for the places that draw it as a tile.
 *
 * Why. Since the Vercel image optimiser ran out of quota (PR 127), pictures
 * come straight from Supabase at stored size, and Supabase egress on the free
 * tier is 5 GB a month. Post photos are stored at up to 2048px, ~230 KB on
 * average, and a profile grid shows them in tiles about 140px wide: one
 * profile measured 1.9 MB of post photos on 1 Dec 2026. A copy whose SHORT
 * edge is 480px fills a 160px tile on a 3x screen and is a fraction of that.
 *
 * How, without a migration or a new column. The web uploader, when it has
 * made the small copy, names the full photo with a `-g` mark and the copy
 * with `-g-t` next to it:
 *
 *   …/1796000000000-0-g.jpg     the photo, as every full-size view uses it
 *   …/1796000000000-0-g-t.jpg   the tile copy
 *
 * `postThumbUrl` swaps one for the other only when the mark is there, so
 * every photo uploaded before this, every photo the phone app uploads (it
 * cannot resize without a native module and a native build), and any other
 * host comes back exactly as given and simply loads at full size, as now.
 * No existing object is rewritten.
 */

/** The short edge of the tile copy. A 160px tile on a 3x screen is 480 device pixels. */
export const POST_THUMB_SHORT_EDGE = 480;

/** Marks a full photo that has a tile copy beside it. Fixed: changing it orphans every copy already made. */
export const POST_THUMB_MARK = "-g";

/** The tile copy's own suffix, after the mark. Always a JPEG. */
const THUMB_SUFFIX = `${POST_THUMB_MARK}-t.jpg`;

/** The full photo's mark, right before the extension, at the end of the path. */
const MARKED = new RegExp(`${POST_THUMB_MARK}\\.(jpe?g|png|webp)(?=$|[?#])`, "i");

/** Both storage paths for photo `index` of a post uploaded at `stamp`. */
export function postPhotoPaths(
  userId: string,
  stamp: number,
  index: number,
  ext: string,
): { full: string; thumb: string; plain: string } {
  const base = `${userId}/${stamp}-${index}`;
  return {
    /** Used only when a tile copy was stored too. */
    full: `${base}${POST_THUMB_MARK}.${ext}`,
    thumb: `${base}${THUMB_SUFFIX}`,
    /** The name photos always had, for when there is no tile copy. */
    plain: `${base}.${ext}`,
  };
}

/**
 * The tile copy of a post photo URL, or the URL itself when it has none.
 *
 * For tiles only: grids, search results, notification thumbnails. A post's
 * own full view keeps the full photo.
 */
export function postThumbUrl(url: string): string;
export function postThumbUrl(url: string | null | undefined): string | null;
export function postThumbUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  return url.replace(MARKED, THUMB_SUFFIX);
}

/**
 * The size a `width`x`height` photo becomes when its SHORT edge is brought
 * down to `short`. Never scales up. Floored at 1 so a sliver never becomes
 * a canvas of no area.
 */
export function thumbSize(
  width: number,
  height: number,
  short: number = POST_THUMB_SHORT_EDGE,
): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) return { width: 0, height: 0 };
  const shortest = Math.min(width, height);
  if (shortest <= short) return { width: Math.round(width), height: Math.round(height) };
  const scale = short / shortest;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}
