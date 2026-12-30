import { useEffect, useRef, useState } from "react";
import { fetchFeedComments, type FeedComment, type FeedCommentDb } from "@hypefy/core/feed-comment";
import { supabase } from "@/supabase";

/**
 * One comment under each card (his note 7), asked once for the whole page:
 * the web's useFeedComments, on the same shared read.
 *
 * Ids already asked about are remembered, so a post with nothing to show is
 * not asked for again every time the list redraws, and a card with no answer
 * draws as it did before.
 */
export function useFeedComments(
  ids: string[],
  following: ReadonlySet<string>,
  viewerId: string | null,
): Map<string, FeedComment> {
  const [found, setFound] = useState<Map<string, FeedComment>>(() => new Map());
  const asked = useRef(new Set<string>());
  const key = ids.join(",");

  useEffect(() => {
    const fresh = ids.filter((id) => id && !asked.current.has(id));
    if (fresh.length === 0) return;
    for (const id of fresh) asked.current.add(id);

    let cancelled = false;
    void fetchFeedComments(supabase as unknown as FeedCommentDb, fresh, [...following], viewerId).then((got) => {
      if (cancelled || got.size === 0) return;
      setFound((prev) => {
        const next = new Map(prev);
        for (const [id, comment] of got) next.set(id, comment);
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
    // `ids` is rebuilt every render; `key` is what actually changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, viewerId]);

  return found;
}
