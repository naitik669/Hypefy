/**
 * The url an avatar photo may be drawn from, or null to draw the initial.
 *
 * Only http(s): `avatar_url` is written by the user's own client, so the
 * column can hold anything, and an image component handed a `file://` or a
 * custom scheme would try to open it. Whitespace is trimmed and a blank
 * counts as no photo, the way the web's `src ? … : initial` treats "".
 */
export function photoUri(src: string | null | undefined): string | null {
  const url = src?.trim();
  if (!url) return null;
  return /^https?:\/\//i.test(url) ? url : null;
}
