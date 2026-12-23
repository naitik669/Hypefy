"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { LINK_PROBLEM, signupLink } from "@hypefy/core/signup-flow";
import { pronounLabel, sanitizeInterests } from "@/lib/profile";
import { isOnlyDigits, isUsernameAllowed, USERNAME_ONLY_DIGITS } from "@hypefy/core/username";

export type SaveProfileInput = {
  username: string;
  displayName: string;
  bio: string;
  profileTags: string[];
  avatarHue: number;
  avatarUrl?: string | null;
  bannerUrl?: string | null;
  /** One of PRONOUNS, or null. */
  pronouns?: string | null;
  interests?: string[];
  /** As typed. Becomes the first link on the profile card. */
  link?: string;
};

export async function saveProfile(
  input: SaveProfileInput,
): Promise<{ error: string } | void> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/signin");

  const username = input.username.trim().toLowerCase();
  if (isOnlyDigits(username)) return { error: USERNAME_ONLY_DIGITS };
  if (!/^[a-z0-9_.]{3,20}$/.test(username)) {
    return { error: "Pick a valid username (3–20 chars, a–z 0–9 . _)." };
  }
  if (!input.displayName.trim()) {
    return { error: "Add a display name." };
  }
  const link = signupLink(input.link ?? "");
  if (!link.ok) return { error: LINK_PROBLEM };

  const { error } = await supabase
    .from("profiles")
    .update({
      username,
      display_name: input.displayName.trim(),
      bio: input.bio.trim() || null,
      profile_tags: input.profileTags,
      pronouns: pronounLabel(input.pronouns),
      interests: sanitizeInterests(input.interests ?? []),
      avatar_hue: input.avatarHue,
      avatar_url: input.avatarUrl ?? null,
      banner_url: input.bannerUrl ?? null,
      profile_completed: true,
    })
    .eq("id", user.id);

  if (error) {
    if (error.code === "23505" || /duplicate|unique/i.test(error.message)) {
      return { error: "That username is taken. Try another." };
    }
    return { error: error.message };
  }

  if (link.link) {
    // After the profile, so a refusal here never leaves a link behind for the
    // next try to add twice.
    const { error: linkError } = await supabase
      .from("profile_links")
      .insert({ user_id: user.id, label: link.link.label, url: link.link.url, position: 0 });
    if (linkError) return { error: "Your profile is saved, but the link isn't. Try again, or clear it and add it later." };
  }

  // New users pick people to follow before landing on the feed
  redirect("/onboarding/follow");
}

export async function checkUsername(
  username: string,
  userId: string,
): Promise<"available" | "taken" | "invalid"> {
  if (!isUsernameAllowed(username)) return "invalid";

  const supabase = await createClient();
  const { data } = await supabase
    .from("profiles")
    .select("id")
    .eq("username", username)
    .maybeSingle();

  if (data && data.id !== userId) return "taken";
  return "available";
}
