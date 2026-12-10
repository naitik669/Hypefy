import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ShowViewer, type ShowItem } from "@/components/shows/ShowViewer";
import { boardLayers } from "@/lib/show-layers";
import { boardEntries, startIndex, type BoardRow } from "@/lib/showcase-board";
import type { Metadata } from "next";
import { createAnonClient } from "@/lib/supabase/anon";
import { loadBoardCard } from "@/lib/share/share-card";

/**
 * The words under the link preview, read signed out like the picture
 * (./opengraph-image), so a private account's board gives nothing.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ showcaseId: string }>;
}): Promise<Metadata> {
  const { showcaseId } = await params;
  const card = await loadBoardCard(createAnonClient(), showcaseId);
  if (!card || card.kind !== "board") return {};
  const title = `${card.title} · @${card.author.username} on Hypefy`;
  const description = `A Showcase by ${card.author.name}.`;
  return {
    title,
    description,
    openGraph: { title, description, type: "article" },
    twitter: { card: "summary_large_image", title, description },
  };
}

/**
 * Playing a Showcase board.
 *
 * Reuses ShowViewer rather than growing a second story player: the progress
 * bars, the tap-to-advance, the hold-to-pause and the timing are all already
 * built and already correct here, and a board item is the same shape as a
 * Show once resolved — media, caption, author.
 *
 * The ⋯ menu is hidden (hideMenu). Every action in it writes to a row in
 * `shows`, so on a board entry it would act on the source rather than the
 * entry — and on an uploaded item, which has no `shows` row at all, it would
 * silently do nothing. Managing a board belongs to the board.
 *
 * Plays at once, from `?at=` when the grid page sent somebody to one item.
 * The grid button in the header goes to /showcase/[id]/grid, and holding
 * the picture opens a strip of every item (Naitik, 3 Dec 2026: "A
 * normally, C when holded").
 *
 * RLS does the access control: a private account's boards are invisible to a
 * non-follower, so an empty result and a board that does not exist are the
 * same 404 here on purpose. Saying "this is private" would confirm it exists.
 */
export default async function ShowcasePage({
  params,
  searchParams,
}: {
  params: Promise<{ showcaseId: string }>;
  searchParams: Promise<{ at?: string | string[] }>;
}) {
  const [{ showcaseId }, { at }] = await Promise.all([params, searchParams]);
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: board } = await supabase
    .from("showcases")
    .select("id, user_id, title")
    .eq("id", showcaseId)
    .maybeSingle();
  if (!board) notFound();

  const [{ data: rows }, { data: owner }] = await Promise.all([
    supabase
      .from("showcase_items")
      .select(
        // `layers` on the Show, or a Show kept on a board plays with every
        // sticker missing: no poll, no words, no song label. Shots carry none.
        "id, kind, media_url, poster_url, caption, position, created_at, shows(id, media_url, poster_url, caption, created_at, track, layers), shots(id, media_url, poster_url, caption, created_at, track)"
      )
      .eq("showcase_id", showcaseId)
      .order("position")
      .order("created_at"),
    supabase
      .from("profiles")
      .select("display_name, username, avatar_hue, avatar_url")
      .eq("id", board.user_id)
      .maybeSingle(),
  ]);

  const entries = boardEntries((rows ?? []) as unknown as BoardRow[]);
  // An empty board is a real state (you make one before you fill it, and
  // removing the last item leaves one). It has nothing to play, so it opens
  // as its grid, which says so and is where the owner adds things, rather
  // than as a 404 from the profile's own Showcase row.
  if (entries.length === 0) redirect(`/showcase/${showcaseId}/grid`);

  const items: ShowItem[] = entries.map((e) => ({
    id: e.playId,
    user_id: board.user_id as string,
    media_url: e.media,
    caption: e.caption,
    created_at: e.createdAt,
    track: e.track,
    // Only when the picture is the Show's own — see boardLayers.
    layers: boardLayers(e.kind === "upload" ? e.media : null, e.show),
    reactable: e.reactable,
    profiles: (owner as ShowItem["profiles"]) ?? null,
  }));

  return (
    <ShowViewer
      shows={items}
      startIdx={startIndex(at, items.length)}
      currentUserId={user?.id ?? null}
      hideMenu
      board={{
        id: board.id as string,
        title: board.title as string,
        thumbs: entries.map((e) => ({ src: e.thumb, isVideo: e.thumbIsVideo })),
      }}
    />
  );
}
