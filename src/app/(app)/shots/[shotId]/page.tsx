import { cache } from "react";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { ReelsFeed } from "@/components/shots/ReelsFeed";
import { GoneScreen } from "@/components/empty/GoneScreen";
import { getAdContext } from "@/lib/ads-server";
import { reelAuthor, reelTail, type ShotsSource } from "@/lib/shot-queue";

const SELECT =
  "id, user_id, media_url, poster_url, caption, created_at, hype_count, comment_count, duration_secs, trim_start, trim_end, track, layers, clip_volume, profiles!shots_user_id_fkey(display_name, avatar_hue, username, avatar_url)";

// Shared between generateMetadata and the page render (deduped per request).
const getShot = cache(async (shotId: string) => {
  const supabase = await createClient();
  // A removed Shot is gone for everybody here, its author included: the
  // select policy still hands it to them, and GoneScreen is the honest
  // answer rather than playing something a moderator took down.
  const { data } = await supabase
    .from("shots")
    .select(SELECT)
    .eq("id", shotId)
    .is("removed_at", null)
    .maybeSingle();
  return data;
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ shotId: string }>;
}): Promise<Metadata> {
  const { shotId } = await params;
  const shot = (await getShot(shotId)) as any;
  if (!shot) return {};
  const prof = Array.isArray(shot.profiles) ? shot.profiles[0] : shot.profiles;
  const username = prof?.username ?? null;
  const title = username ? `@${username}'s Shot on Hypefy` : "Shot on Hypefy";
  const description = (shot.caption as string | null) ?? "Watch this Shot on Hypefy.";
  const image = shot.poster_url as string | null;
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: "video.other",
      ...(image ? { images: [{ url: image }] } : {}),
    },
    twitter: {
      card: image ? "summary_large_image" : "summary",
      title,
      description,
      ...(image ? { images: [image] } : {}),
    },
  };
}

/**
 * Deep link to a single Shot (reel). Opens the vertical feed starting at
 * the target reel, then continues with the rest (newest first) — or, opened
 * from a profile tile (`?from=profile`), with that person's older Shots and
 * nobody else's. See src/lib/shot-queue.ts.
 */
export default async function ShotPage({
  params,
  searchParams,
}: {
  params: Promise<{ shotId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { shotId } = await params;
  const sp = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const target = await getShot(shotId);
  // Deleted or taken down: say so, rather than the app-wide 404.
  if (!target) return <GoneScreen kind="shot" />;

  const opened = target as unknown as { id: string; user_id: string; created_at: string };
  const authorId = reelAuthor(sp.from, opened.user_id);

  const [{ data: rest }, adContext] = await Promise.all([
    reelTail(supabase as unknown as ShotsSource, SELECT, opened, authorId),
    getAdContext(supabase, user?.id),
  ]);

  const norm = (s: any) => ({
    ...s,
    profiles: Array.isArray(s.profiles) ? s.profiles[0] ?? null : s.profiles,
  });

  const reels = [norm(target), ...(rest ?? []).map(norm)];

  // A shared link lands here, often for someone with no account. They get the
  // same reel — and the same ads — as anyone else; the shot they came for is
  // always first, and SHOT_AD_OPTS never puts an ad before the fourth.
  return (
    <ReelsFeed reels={reels} currentUserId={user?.id ?? null} authorId={authorId} {...adContext} />
  );
}
