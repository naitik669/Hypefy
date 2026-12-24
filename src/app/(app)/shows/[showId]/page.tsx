import { createClient } from "@/lib/supabase/server";
import { ShowViewer } from "@/components/shows/ShowViewer";
import { GoneScreen } from "@/components/empty/GoneScreen";
import type { Metadata } from "next";
import { createAnonClient } from "@/lib/supabase/anon";
import { loadShowCard } from "@/lib/share/share-card";
import { openShowReel } from "@hypefy/core/show-open";
import { tolerate } from "@hypefy/core/query";

/**
 * The words under the link preview. Read signed out, like the picture
 * (./opengraph-image): a private or audience-limited Show gives nothing,
 * and the page falls back to the site's own title.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ showId: string }>;
}): Promise<Metadata> {
  const { showId } = await params;
  const card = await loadShowCard(createAnonClient(), showId, Date.now());
  if (!card) return {};
  const title = `${card.author.name}'s Show on Hypefy`;
  const description = `@${card.author.username} · Shows disappear after a day.`;
  return {
    title,
    description,
    openGraph: { title, description, type: "article" },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function ShowPage({
  params,
}: {
  params: Promise<{ showId: string }>;
}) {
  const { showId } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // 1. Get the target Show to know which reel to fetch
  const { data: target } = await supabase
    .from("shows")
    .select("id, user_id, collab_id")
    .eq("id", showId)
    .maybeSingle();

  if (!target) return <GoneScreen kind="show" />;

  // 2. Fetch all active Shows from the same user.
  const nowIso = new Date().toISOString();
  // profiles must be disambiguated: show_views adds a second shows<->profiles
  // relationship path, which makes a bare profiles(...) embed error (PGRST201).
  // trim_start/trim_end carry which part of a video Show plays (0216).
  // The quiet way that breaks: the columns are written, the viewer honours
  // them, and the query never asks — so every trimmed Show plays from the
  // start for ever and nothing looks wrong in the code.
  const baseSelect = `id, user_id, media_url, poster_url, trim_start, trim_end, caption, created_at, hype_count, track, layers, profiles!shows_user_id_fkey(display_name, avatar_hue, username)`;

  // Whether each one is kept comes from the boards rather than the old
  // is_showcase flag, which 0185 stopped reading: a flagged Show
  // survived its day but sat on no board, so "kept" meant two things.
  // Embedded rather than fetched separately, which is what the flag was
  // bought here for — two extra round trips on every Show opened.
  const extraCols =
    "linked_post_id, showcase_items(id, removed_at), linked_post:posts(id, caption, image_url, image_urls, profiles!posts_user_id_fkey(display_name, username, avatar_hue, avatar_url))";

  const selectStr = `${baseSelect}, ${extraCols}`;

  /**
   * The reel this Show belongs to.
   *
   * A Show posted into a shared Show plays with the rest of that
   * collab, not with the rest of its author's own Shows. The ring
   * draws it as one cover standing for several people; opening it and
   * getting one person's reel instead would make the cover a lie.
   */
  const reel = supabase
    .from("shows")
    .select(selectStr)
    .gt("expires_at", nowIso)
    .order("created_at", { ascending: true });

  const { data: raw } = await (target.collab_id
    ? reel.eq("collab_id", target.collab_id)
    : reel.eq("user_id", target.user_id).is("collab_id", null));

  const shape = (s: any) => ({
    ...s,
    kept: ((s.showcase_items ?? []) as { removed_at: string | null }[]).some(
      (i) => i.removed_at == null,
    ),
    profiles: Array.isArray(s.profiles) ? s.profiles[0] ?? null : s.profiles,
    linked_post: s.linked_post
      ? {
          ...(Array.isArray(s.linked_post) ? s.linked_post[0] : s.linked_post),
          profiles: (() => {
            const lp = Array.isArray(s.linked_post) ? s.linked_post[0] : s.linked_post;
            return Array.isArray(lp?.profiles) ? lp.profiles[0] ?? null : lp?.profiles ?? null;
          })(),
        }
      : null,
  });
  const shows = (raw ?? []).map(shape);

  // An archived or kept Show is not live, so not in that list: it plays
  // alone if it can still be read (core show-open). Found but unreadable
  // gets the same "off air" screen rather than a bare 404.
  const opened = await openShowReel(shows, showId, async () => {
    const one = tolerate(
      await supabase.from("shows").select(selectStr).eq("id", showId).maybeSingle(),
      "the Show on its own",
    );
    return one ? shape(one) : null;
  });
  if (!opened) return <GoneScreen kind="show" />;

  return <ShowViewer shows={opened.shows} startIdx={opened.start} currentUserId={user?.id ?? null} />;
}
