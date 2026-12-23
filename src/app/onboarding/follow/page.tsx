import { tolerate } from "@hypefy/core/query";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { suggestedPeople, withoutExcludedPeople } from "@/lib/people-excluded";
import { FollowSuggestions, type SuggestedPerson } from "@/components/onboarding/FollowSuggestions";
import { ToastProvider } from "@/components/ui/ToastProvider";

/** Post-signup step: suggest people to follow so the feed isn't cold. */
export default async function OnboardingFollowPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/signin");

  // Friendly-circle suggestions first (shared interests from onboarding tags, etc.).
  const { data: suggested } = await suggestedPeople<{ id: string }>(supabase as never, 20);
  let people = (suggested ?? []) as any[];

  // Cold start (no interests/graph yet): fall back to recent completed profiles.
  if (people.length === 0) {
    const { data: followRows } = await supabase
      .from("follows")
      .select("following_id")
      .eq("follower_id", user.id);
    const followingIds = (followRows ?? []).map(
      (r: any) => r.following_id as string
    );
    let query = supabase
      .from("profiles")
      .select(
        "id, display_name, username, avatar_hue, avatar_url, bio, profile_tags"
      )
      .eq("profile_completed", true)
      .neq("id", user.id)
      .order("created_at", { ascending: false })
      .limit(20);
    if (followingIds.length > 0) {
      query = query.not(
        "id",
        "in",
        `(${followingIds.join(",")})`
      ) as typeof query;
    }
    people = withoutExcludedPeople(((await query).data ?? []) as any[], (p) => p.id);
  }

  // Nobody to suggest — skip straight to the feed
  if (people.length === 0) redirect("/home");

  // One screen each now, so a dozen is plenty.
  people = people.slice(0, 12);
  const photos = await photosOf(supabase, people.map((p) => p.id as string));

  // This route sits outside the (app) group, so it inherits the root layout
  // and has no ToastProvider of its own. Without one, useToast resolves to
  // the context default — a no-op — and every failure here stays silent.
  return (
    <ToastProvider>
      <FollowSuggestions people={people.map((p): SuggestedPerson => ({ ...p, photos: photos.get(p.id) ?? [] }))} />
    </ToastProvider>
  );
}

/** Each person's three newest pictures. RLS leaves out anyone whose posts are private. */
async function photosOf(supabase: Awaited<ReturnType<typeof createClient>>, ids: string[]): Promise<Map<string, string[]>> {
  const data = tolerate(
    await supabase
      .from("posts")
      .select("user_id, image_url, image_urls")
      .in("user_id", ids)
      .or("image_url.not.is.null,image_urls.not.is.null")
      .order("created_at", { ascending: false })
      .limit(200),
    "pictures for the people to follow",
  );
  const out = new Map<string, string[]>();
  for (const post of (data ?? []) as { user_id: string; image_url: string | null; image_urls: string[] | null }[]) {
    const src = post.image_urls?.[0] ?? post.image_url;
    const mine = out.get(post.user_id) ?? [];
    if (src && mine.length < 3) out.set(post.user_id, [...mine, src]);
  }
  return out;
}
