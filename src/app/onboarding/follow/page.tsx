import { redirect } from "next/navigation";
import { loadFirstPeople } from "@hypefy/core/first-people";
import { createClient } from "@/lib/supabase/server";
import { FollowSuggestions } from "@/components/onboarding/FollowSuggestions";
import { ToastProvider } from "@/components/ui/ToastProvider";

/** Post-signup step: suggest people to follow so the feed isn't cold. */
export default async function OnboardingFollowPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/signin");

  const people = await loadFirstPeople(supabase, user.id);
  // Nobody to suggest — on to the last screen.
  if (people.length === 0) redirect("/onboarding/arrive");

  // This route sits outside the (app) group, so it inherits the root layout
  // and has no ToastProvider of its own. Without one, useToast resolves to
  // the context default — a no-op — and every failure here stays silent.
  return (
    <ToastProvider>
      <FollowSuggestions people={people} />
    </ToastProvider>
  );
}
