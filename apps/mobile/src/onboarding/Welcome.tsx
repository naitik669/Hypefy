import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GoogleGlyph } from "@/auth/GoogleGlyph";
import { Big, TextLink, Wordmark } from "@/auth/flow/FlowScreen";
import { PhotoWall } from "@/auth/flow/PhotoWall";
import { LookCard } from "@/onboarding/LookCard";
import { Gradient } from "@/onboarding/motion";
import { palette, family } from "@/theme";

/** The first screen: who we are and the ways in. The web's Welcome, word for word. */
export function Welcome({ onStart, onSignIn }: { onStart: () => void; onSignIn: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.screen}>
      <PhotoWall scale={1.1} style={styles.wall} />
      <Gradient
        x2={0}
        y2={1}
        stops={[
          { offset: 0, color: "#0a0a0a", opacity: 0.1 },
          { offset: 0.3, color: "#0a0a0a", opacity: 0.15 },
          { offset: 0.64, color: "#0a0a0a", opacity: 1 },
        ]}
      />
      <View style={{ flex: 1, paddingTop: insets.top }}><LookCard /></View>
      <View style={[styles.foot, { paddingBottom: insets.bottom + 20 }]}>
        <Wordmark />
        <Text accessibilityRole="header" style={styles.title}>
          Show up{"\n"}as you.
        </Text>
        <Text style={styles.sub}>Posts, short videos and a profile that looks like nobody else{"'"}s.</Text>
        <Pressable
          accessibilityRole="link"
          onPress={() => void Linking.openURL("https://hypefy.chat").catch(() => {})}
          style={styles.invite}
        >
          <Text style={styles.inviteText}>
            Invite only for now. No code?{" "}
            <Text style={styles.waitlist}>Join the waitlist</Text>
          </Text>
        </Pressable>
        <Big onPress={onStart}>Create your account</Big>
        {/* Google needs the birthday and the terms first, and those are asked
            in sign-up, so this goes there rather than straight to Google. */}
        <Big kind="quiet" icon={<GoogleGlyph size={18} />} onPress={onStart}>
          Continue with Google
        </Big>
        <View style={styles.signin}>
          <TextLink strong="Sign in" onPress={onSignIn}>
            Have an account?
          </TextLink>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, overflow: "hidden", backgroundColor: palette.background },
  wall: { left: -50, right: -50, top: -70, opacity: 0.45 },
  foot: { gap: 12, paddingHorizontal: 24 },
  title: { color: palette.foreground, fontFamily: family.extrabold, fontSize: 50, lineHeight: 55, letterSpacing: -1.5 },
  invite: { minHeight: 44, justifyContent: "center", marginBottom: 4 },
  waitlist: { textDecorationLine: "underline" },
  inviteText: { color: palette.foreground, fontFamily: family.semibold, fontSize: 15, lineHeight: 22 },
  signin: { marginTop: -4 },
  sub: { color: "#b4b4b4", fontFamily: family.normal, fontSize: 15, lineHeight: 22 },
});
