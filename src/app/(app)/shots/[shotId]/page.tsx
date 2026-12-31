import { cache } from "react";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { ReelsFeed } from "@/components/shots/ReelsFeed";
import { GoneScreen } from "@/components/empty/GoneScreen";
import { getAdContext } from "@/lib/ads-server";
import { getBlockedIds } from "@/lib/blocked";
import { getFeedExclusions, isQuieted, NO_EXCLUSIONS } from "@/lib/feed-quiet";
import { reelExclusions } from "@hypefy/core/reel-people";
import { reelAuthor, reelTail, type ShotsSource } from "@/lib/shot-queue";

const SELECT =
  "id, user_id, media_url, poster_url, caption, created_at, hype_count, comment_count, repost_count, share_count, duration_secs, trim_start, trim_end, track, layers, clip_volume, hide_hype_count, hide_share_count, allow_rehype, profiles!shots_user_id_fkey(display_name, avatar_hue, username, avatar_url)";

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
  // The picture is ./opengraph-image (design A), drawn signed out and cached.
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: "video.other",
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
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

  const [{ data: rest }, adContext, blocked, quiet] = await Promise.all([
    reelTail(supabase as unknown as ShotsSource, SELECT, opened, authorId),
    getAdContext(supabase, user?.id),
    user ? getBlockedIds(supabase) : Promise.resolve(new Set<string>()),
    user ? getFeedExclusions(supabase) : Promise.resolve(NO_EXCLUSIONS),
  ]);
  // Blocked, either way round: a link is not a way past it. The same screen
  // as a Shot that is gone, so it does not say who blocked whom.
  if (blocked.has(opened.user_id)) return <GoneScreen kind="shot" />;
  const leftOut = reelExclusions(blocked, quiet, authorId);

  const norm = (s: any) => ({
    ...s,
    profiles: Array.isArray(s.profiles) ? s.profiles[0] ?? null : s.profiles,
  });

  const reels = [
    // In the everybody reel it is first because it was opened, not by date,
    // so the next page must not start from it (reelFrom).
    { ...norm(target), _placed: authorId === null },
    ...(rest ?? []).map(norm).filter((s) => !isQuieted(s, "shot", leftOut)),
  ];

  // A shared link lands here, often for someone with no account. They get the
  // same reel — and the same ads — as anyone else; the shot they came for is
  // always first, and SHOT_AD_OPTS never puts an ad before the fourth.
  return (
    <ReelsFeed reels={reels} currentUserId={user?.id ?? null} authorId={authorId} {...adContext} />
  );
}
