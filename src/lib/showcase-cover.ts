import { isVideoUrl } from "@/lib/video-mime";

/**
 * A Showcase board's cover, from the board and its items.
 *
 * Prefer a still: the board's own cover, then a poster, then the first
 * item's media itself. That last one is drawn as a video frame only when it
 * IS a video. It used to be treated as one whenever there was no poster, but
 * a photo Show and an uploaded photo have no poster either, so their covers
 * were a <video> of a JPEG: a blank grey tile (MEDIA_ERR_SRC_NOT_SUPPORTED),
 * as on @naitik's "Kept" board on 3 Dec 2026.
 */
export type BoardItem = {
  media_url?: string | null;
  poster_url?: string | null;
  position?: number | null;
  created_at?: string | null;
  shows?: { media_url?: string | null } | null;
  shots?: { media_url?: string | null; poster_url?: string | null } | null;
};

export function boardCover(
  coverUrl: string | null | undefined,
  items: readonly BoardItem[]
): { cover: string | null; coverIsVideo: boolean } {
  // Board order, so "the cover is the first thing in it" means the thing you
  // actually see first.
  const first = [...items].sort(
    (x, y) =>
      (Number(x.position) || 0) - (Number(y.position) || 0) ||
      String(x.created_at).localeCompare(String(y.created_at)),
  )[0];
  const explicit = coverUrl ?? null;
  const poster = first?.poster_url ?? first?.shots?.poster_url ?? null;
  const media = first?.media_url ?? first?.shows?.media_url ?? first?.shots?.media_url ?? null;
  const cover = explicit ?? poster ?? media ?? null;
  return { cover, coverIsVideo: !explicit && !poster && isVideoUrl(media) };
}
