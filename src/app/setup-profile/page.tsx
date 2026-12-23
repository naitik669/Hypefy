import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { currentUser } from "@/lib/auth-user";
import { getProfile, hueFromId } from "@/lib/profile";
import { isUsernameAllowed } from "@hypefy/core/username";
import { SetupStepper } from "@/components/onboarding/SetupStepper";

export default async function SetupProfilePage() {
  const supabase = await createClient();
  const user = await currentUser();

  if (!user) redirect("/signin");

  const profile = await getProfile(supabase, user);

  // Picked on the first sign-up screen. The browser that picked it has it too
  // (src/lib/claimed-name.ts); this is for one that didn't.
  const claimed = user.user_metadata?.claimed_username;

  const initial = {
    displayName: profile?.displayName ?? "",
    // Empty until they have one. It was pre-filled from their email address,
    // which put most of that address on a public profile.
    username: profile?.username ?? (typeof claimed === "string" && isUsernameAllowed(claimed) ? claimed : ""),
    bio: profile?.bio ?? "",
    tags: profile?.profileTags ?? [],
    avatarHue: profile?.avatarHue ?? hueFromId(user.id),
    avatarUrl: profile?.avatarUrl ?? null,
    bannerUrl: profile?.bannerUrl ?? null,
    pronouns: profile?.pronouns ?? null,
    interests: profile?.interests ?? [],
    link: "",
  };

  return (
    <main>
      <SetupStepper userId={user.id} initial={initial} />
    </main>
  );
}
