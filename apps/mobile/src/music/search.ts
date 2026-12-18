import { parseTrack, type Track } from "@hypefy/core/track";

/**
 * Song search on the phone: the site's /api/music, which proxies Apple's
 * search (src/app/api/music/route.ts). The phone proves who it is with its
 * access token, as for GIFs and places; the gate lets the route through.
 *
 * The web's picker waits SEARCH_PAUSE_MS after the last key and asks only
 * from two letters (src/components/music/TrackPicker.tsx); so does this.
 */

/** How long typing has to pause before songs are looked up (web: 350). */
export const SEARCH_PAUSE_MS = 350;
/** Fewer letters than this is not a search yet (web: `q.length < 2`). */
export const MIN_QUERY = 2;

export type SongFetch = (url: string, init: { headers: Record<string, string> }) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

/**
 * Songs matching what was typed, or null when the search itself failed —
 * the web shows "No songs found" either way, but a caller can tell the two
 * apart. Rows that are not playable songs are dropped (parseTrack).
 */
export async function searchSongs(args: {
  fetch: SongFetch;
  origin: string;
  token: string | null;
  query: string;
}): Promise<Track[] | null> {
  const q = args.query.trim();
  if (q.length < MIN_QUERY) return [];
  if (!args.token) return null;
  try {
    const res = await args.fetch(`${args.origin}/api/music?q=${encodeURIComponent(q)}`, {
      headers: { authorization: `Bearer ${args.token}` },
    });
    if (!res.ok) return null;
    const list = ((await res.json()) as { tracks?: unknown } | null)?.tracks;
    if (!Array.isArray(list)) return [];
    return list.flatMap((t) => {
      const track = parseTrack(t);
      return track ? [track] : [];
    });
  } catch {
    return null;
  }
}

/**
 * Whether the phone can play this song. A Spotify track carries only a
 * `uri`, which the web plays through Spotify's browser SDK; there is no
 * such player on the phone, so those are left out of what it offers.
 */
export function playable(track: Track): boolean {
  return !!track.preview;
}
