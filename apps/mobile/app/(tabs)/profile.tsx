import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, Share, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { supabase } from "@/supabase";
import { signedIn } from "@/auth/who";
import { BarChart3, IdCard, LibraryBig, Settings, Share2 } from "lucide-react-native";
import { profileShareMessage } from "@/invite/load";
import { ProfileBody } from "../u/[username]";
import { SignOutRow } from "@/auth/SignOutRow";
import { base, palette, type, family } from "@/theme";

/**
 * The Profile tab: your own profile, as the web's /profile.
 *
 * It renders the same profile body as `/u/[username]` (ProfileBody, from
 * that route's file) rather than a second copy, so the two cannot drift;
 * what is yours alone, Edit profile and Settings, goes in the seat Follow
 * takes on someone else's.
 *
 * The tab has to look up its own username first, because the profile is
 * keyed by username and a session only carries an id. That lookup can fail,
 * and a tab that shows nothing while it fails is indistinguishable from one
 * that is broken, so failure is said, with a way out.
 *
 * Sign-out lives in Settings, as on the web; the "not set up" state keeps
 * its own, because that state has no Settings button and a signed-in
 * device with no way out is the #78 dead end.
 */
export default function ProfileTab() {
  const [username, setUsername] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function look(): Promise<{ username: string } | { problem: string }> {
      try {
        const user = signedIn(await supabase.auth.getUser());
        if (!user) return { problem: "signed-out" };
        const { data: row } = await supabase
          .from("profiles")
          .select("username")
          .eq("id", user.id)
          .maybeSingle();
        const name = (row as { username?: string | null } | null)?.username;
        if (!name) return { problem: "no-username" };
        return { username: name };
      } catch (e) {
        return { problem: e instanceof Error ? e.message : "unknown" };
      }
    }

    void look().then((result) => {
      if (cancelled) return;
      if ("problem" in result) {
        if (result.problem === "signed-out") {
          router.replace("/");
          return;
        }
        setProblem(result.problem);
        return;
      }
      setUsername(result.username);
    });

    return () => {
      cancelled = true;
    };
  }, [tries]);

  if (problem) {
    /*
     * Two different problems, said differently. "No username" means the
     * account never finished setup — the web would send them to
     * /setup-profile, which is not ported, so this says so rather than
     * routing nowhere. Anything else is a read that failed.
     */
    return (
      <View style={[base.screen, base.centre]}>
        <Text style={base.title}>
          {problem === "no-username" ? "Your profile is not set up" : "Could not open your profile"}
        </Text>
        <Text style={[base.body, styles.gap]}>
          {problem === "no-username"
            ? "Finish setting up your profile on app.hypefy.chat and it will appear here."
            : problem}
        </Text>
        {problem !== "no-username" && (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setProblem(null);
              setTries((n) => n + 1);
            }}
            style={({ pressed }) => [styles.edit, styles.again, pressed && styles.pressed]}
          >
            <Text style={styles.editText}>Try again</Text>
          </Pressable>
        )}
        <SignOutRow />
      </View>
    );
  }

  if (!username) {
    return (
      <View style={[base.screen, base.centre]}>
        <ActivityIndicator color={palette.accent} />
      </View>
    );
  }

  return (
    <ProfileBody
      username={username}
      inTab
      ownActions={
        <>
          {/* The web's /profile puts Edit profile, its card, Library,
              Insights, Invite and Settings in the seat Follow takes on
              someone else's profile. */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Edit profile"
            onPress={() => router.push("/settings/profile")}
            style={({ pressed }) => [styles.edit, pressed && styles.pressed]}
          >
            <Text style={styles.editText}>Edit profile</Text>
          </Pressable>
          {/* Your card — the web's IdCard button beside Edit profile. */}
          {username ? (
            <Pressable
              accessibilityRole="link"
              accessibilityLabel="Your profile card"
              onPress={() => router.push({ pathname: "/card/[username]", params: { username } })}
              style={({ pressed }) => [styles.icon, pressed && styles.pressed]}
            >
              <IdCard size={18} color={palette.foreground} />
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="link"
            accessibilityLabel="Library"
            onPress={() => router.push("/library")}
            style={({ pressed }) => [styles.icon, pressed && styles.pressed]}
          >
            <LibraryBig size={18} color={palette.foreground} />
          </Pressable>
          <Pressable
            accessibilityRole="link"
            accessibilityLabel="Insights"
            onPress={() => router.push("/insights")}
            style={({ pressed }) => [styles.icon, pressed && styles.pressed]}
          >
            <BarChart3 size={18} color={palette.foreground} />
          </Pressable>
          {/* The web's InviteIconButton: shares your profile link with ?ref. */}
          {profileShareMessage(username) && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Share profile"
              onPress={() => void Share.share({ message: profileShareMessage(username)! }).catch(() => {})}
              style={({ pressed }) => [styles.icon, pressed && styles.pressed]}
            >
              <Share2 size={18} color={palette.foreground} />
            </Pressable>
          )}
          {/* Where the website keeps it: profile, then Settings, which has
              the sign-out. The public /delete-account page tells people to
              go exactly this way. */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Settings"
            onPress={() => router.push("/settings")}
            style={({ pressed }) => [styles.icon, pressed && styles.pressed]}
          >
            <Settings size={18} color={palette.foreground} />
          </Pressable>
        </>
      }
    />
  );
}

const styles = StyleSheet.create({
  again: { flex: 0, marginTop: 20, paddingHorizontal: 22 },
  gap: { marginTop: 10 },
  pressed: { transform: [{ scale: 0.98 }] },
  // h-10 flex-1 rounded-xl border bg-elevated, as the web's Edit profile.
  edit: {
    flex: 1,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.elevated,
    alignItems: "center",
    justifyContent: "center",
  },
  editText: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.elevated,
    alignItems: "center",
    justifyContent: "center",
  },
});
