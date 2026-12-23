import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { currentUser } from "@/lib/auth-user";
import { getProfile } from "@/lib/profile";
import { Welcome } from "@/components/onboarding/Welcome";
import { DesktopLanding } from "@/components/onboarding/DesktopLanding";

/**
 * The signed-out front door. Route guard:
 *  - logged-in + complete profile → /home
 *  - logged-in + incomplete       → /setup-profile
 *  - logged-out                   → Welcome on a phone, the landing page on a desktop
 */
export default async function OnboardingPage() {
  const supabase = await createClient();
  const user = await currentUser();

  if (user) {
    const profile = await getProfile(supabase, user);
    redirect(profile?.profileCompleted ? "/home" : "/setup-profile");
  }

  // The phone's Welcome below lg, the desktop front door (L1) from lg.
  // Chosen in CSS, not by measuring, so the server renders the right one.
  return (
    <>
      <div data-intro-phone className="lg:hidden">
        <Welcome />
      </div>
      <div data-intro-desktop className="hidden lg:block">
        <DesktopLanding />
      </div>
    </>
  );
}
