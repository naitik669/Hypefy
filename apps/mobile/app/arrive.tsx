import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { getProfile } from "@hypefy/core/profile";
import { tolerate } from "@hypefy/core/query";
import { Arrival, type Arriving } from "@/onboarding/Arrival";
import { supabase } from "@/supabase";
import { palette } from "@/theme";

/**
 * The end of sign-up, the web's /onboarding/arrive. It is never the reason
 * someone cannot get in: a profile that will not load goes on to Home.
 */
export default function Arrive() {
  const [found, setFound] = useState<{ me: Arriving; followed: number } | null>(null);

  useEffect(() => {
    let gone = false;
    void (async () => {
      let next: typeof found = null;
      try {
        const user = (await supabase.auth.getUser()).data.user;
        if (user) {
          const [profile, follows] = await Promise.all([
            getProfile(supabase as never, user),
            supabase.from("follows").select("following_id").eq("follower_id", user.id).limit(100),
          ]);
          if (profile?.username) {
            next = {
              me: {
                name: profile.displayName || profile.username,
                username: profile.username,
                avatarUrl: profile.avatarUrl,
                hue: profile.avatarHue ?? 280,
                bannerUrl: profile.bannerUrl,
                bio: profile.bio,
              },
              followed: tolerate(follows, "who a new account follows")?.length ?? 0,
            };
          }
        }
      } catch {
        // Nothing to show, which the line below already handles.
      }
      if (gone) return;
      if (next) setFound(next);
      else router.replace("/home");
    })();
    return () => {
      gone = true;
    };
  }, []);

  // The lime the scene opens on, so there is no blink before it.
  if (!found) return <View style={styles.wait} />;
  return <Arrival me={found.me} followed={found.followed} />;
}

const styles = StyleSheet.create({ wait: { flex: 1, backgroundColor: palette.accent } });
