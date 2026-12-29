import { redirect } from "next/navigation";
import { tolerate } from "@hypefy/core/query";
import { Arrival } from "@/components/onboarding/Arrival";
import { currentUser } from "@/lib/auth-user";
import { getProfile } from "@/lib/profile";
import { createClient } from "@/lib/supabase/server";

/** The end of sign-up: their name, their card on the wall, and the way Home. */
export default async function OnboardingArrivePage() {
  const user = await currentUser();
  if (!user) redirect("/signin");
  const supabase = await createClient();
  const [profile, follows] = await Promise.all([
    getProfile(supabase, user),
    supabase.from("follows").select("following_id").eq("follower_id", user.id).limit(100),
  ]);
  if (!profile?.profileCompleted || !profile.username) redirect("/setup-profile");

  return (
    <Arrival
      me={{
        name: profile.displayName || profile.username,
        username: profile.username,
        avatarUrl: profile.avatarUrl,
        hue: profile.avatarHue ?? 280,
        bannerUrl: profile.bannerUrl,
        bio: profile.bio,
      }}
      // A count that would not load leaves the tile out rather than guessing.
      followed={tolerate(follows, "who a new account follows")?.length ?? 0}
    />
  );
}
