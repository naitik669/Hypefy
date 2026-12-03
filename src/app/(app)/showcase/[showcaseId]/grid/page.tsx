import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { must, tolerate } from "@hypefy/core/query";
import { withStyleFallback } from "@/lib/showcase-style";
import { boardEntries, type BoardRow } from "@/lib/showcase-board";
import { ShowcaseGrid } from "@/components/showcase/ShowcaseGrid";

/**
 * A Showcase as a page: its cover, Play all, Share, and every item in a grid.
 *
 * Reached from the grid button in the player (Naitik, 3 Dec 2026: the grid
 * is "a page of its own"). Tapping a tile plays from that item. The owner
 * edits here: hold a tile to rearrange or remove, or use ⋯ for everything.
 *
 * Same access as the player: RLS hides a private account's boards from a
 * non-follower, and a hidden board and a missing one are the same 404.
 */
export default async function ShowcaseGridPage({
  params,
}: {
  params: Promise<{ showcaseId: string }>;
}) {
  const { showcaseId } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Colour and emoji arrive with 0229; until it is run the read falls back
  // without them and the cover sheet leaves their pickers out.
  const boardRes = await withStyleFallback((withStyle) =>
    supabase
      .from("showcases")
      .select(withStyle ? "id, user_id, title, cover_url, color, emoji" : "id, user_id, title, cover_url")
      .eq("id", showcaseId)
      .maybeSingle(),
  );
  const board = must(boardRes, "showcase") as unknown as {
    id: string;
    user_id: string;
    title: string;
    cover_url: string | null;
    color?: string | null;
    emoji?: string | null;
  } | null;
  if (!board) notFound();

  const isOwner = !!user && user.id === board.user_id;

  const [itemsRes, ownerRes, shows, shots] = await Promise.all([
    supabase
      .from("showcase_items")
      .select(
        "id, kind, media_url, poster_url, caption, position, created_at, shows(id, media_url, poster_url, caption, created_at, expires_at), shots(id, media_url, poster_url, caption, created_at)",
      )
      .eq("showcase_id", showcaseId)
      .order("position")
      .order("created_at"),
    supabase.from("profiles").select("username").eq("id", board.user_id).maybeSingle(),
    // What the owner can add: their own Shows and Shots, the same lists
    // /showcase/new offers. Not fetched for anyone else.
    isOwner
      ? supabase
          .from("shows")
          .select("id, media_url, poster_url, created_at")
          .eq("user_id", board.user_id)
          .order("created_at", { ascending: false })
          .limit(60)
      : Promise.resolve({ data: [], error: null }),
    isOwner
      ? supabase
          .from("shots")
          .select("id, media_url, poster_url, created_at")
          .eq("user_id", board.user_id)
          .order("created_at", { ascending: false })
          .limit(60)
      : Promise.resolve({ data: [], error: null }),
  ]);

  // The items are the page; a refused read must not look like an empty board.
  const rows = must(itemsRes, "showcase items");
  const owner = tolerate(ownerRes, "showcase owner");

  return (
    <ShowcaseGrid
      board={{
        id: board.id as string,
        userId: board.user_id as string,
        title: board.title as string,
        coverUrl: (board.cover_url as string | null) ?? null,
        username: (owner?.username as string | null) ?? null,
        color: (board.color as string | null | undefined) ?? null,
        emoji: (board.emoji as string | null | undefined) ?? null,
      }}
      styling={boardRes.styling}
      entries={boardEntries((rows ?? []) as unknown as BoardRow[])}
      isOwner={isOwner}
      addable={[
        ...((tolerate(shows, "showcase addable shows") ?? []) as Record<string, unknown>[]).map((s) => ({
          kind: "show" as const,
          id: s.id as string,
          media: s.media_url as string,
          poster: (s.poster_url as string | null) ?? null,
        })),
        ...((tolerate(shots, "showcase addable shots") ?? []) as Record<string, unknown>[]).map((s) => ({
          kind: "shot" as const,
          id: s.id as string,
          media: s.media_url as string,
          poster: (s.poster_url as string | null) ?? null,
        })),
      ]}
    />
  );
}
