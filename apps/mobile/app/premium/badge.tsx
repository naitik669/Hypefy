import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Image } from "expo-image";
import { router } from "expo-router";
import { BADGE_HONESTY, BADGE_PITCH, wallTerms } from "@hypefy/core/billing/wall";
import { buyPlan, WallBuy, WallClose, WallGate, WallLinks, WallManage, WallNote } from "@/billing/WallParts";
import { usePlans } from "@/billing/usePlans";
import { VerifiedStar } from "@/glyphs";
import { family, palette } from "@/theme";
import jayPost from "../../../../public/onboarding/jay-post.jpg";

/**
 * The badge's payment wall, "See through it" (Naitik's pick, 29 Dec 2026):
 * the web's /premium/badge. One giant Verified Spark badge with the sun
 * behind it; the spark is a hole cut in the flower, so what you see through
 * it is the photo itself.
 *
 * Forced to differ: the prices are Google's, in the Premium line as well as
 * in the terms, and that line is left out if Google does not list Premium.
 */
export default function BadgeWall() {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const billing = usePlans();
  const { verified, premium } = billing.plans;
  // Premium counts: it has the badge, and Google would refuse to sell both.
  const hasBadge = billing.live.length > 0;

  return (
    <WallGate billing={billing}>
      <ScrollView style={styles.screen} contentContainerStyle={[styles.grow, { paddingBottom: insets.bottom }]} bounces={false}>
        <SunThroughSpark width={width} height={Math.min(440, Math.max(230, height - insets.bottom - 404))} />
        <WallClose style={[styles.close, { top: insets.top + 12 }]} />
        <View style={styles.words}>
          <Text accessibilityRole="header" style={styles.title}>
            Get the Verified Spark
          </Text>
          <Text style={styles.pitch}>
            {BADGE_PITCH} {BADGE_HONESTY}
          </Text>
        </View>
        <View style={styles.space} />
        <View style={styles.foot}>
          {hasBadge ? (
            <WallManage title="You have the badge" />
          ) : (
            <>
              {verified ? (
                <WallBuy
                  terms={wallTerms(verified.price, null)}
                  label="Get the badge"
                  busy={billing.busy === "verified"}
                  onBuy={() => void buyPlan(billing, "verified")}
                />
              ) : (
                <WallNote>Google Play isn’t offering the badge right now.</WallNote>
              )}
              {premium && (
                <Pressable accessibilityRole="link" onPress={() => router.push("/premium")} style={styles.more}>
                  <Text textBreakStrategy="balanced" style={styles.moreText}>Premium has the badge too, for {premium.price} a month</Text>
                </Pressable>
              )}
            </>
          )}
          <WallLinks billing={billing} />
        </View>
      </ScrollView>
    </WallGate>
  );
}

/**
 * The photo is placed by its sun, 28.3% across and 48.7% down the picture, so
 * the light lands in the spark whatever shape the box is. The web says it in
 * percentages and a transform; here the same sums are done in points.
 */
function SunThroughSpark({ width, height }: { width: number; height: number }) {
  const photo = { width: width * 1.8, height: (width * 1.8 * 968) / 736 };
  const spark = Math.min(320, height * 0.66);
  const sun = { x: width / 2, y: height * 0.51 };
  return (
    <View style={{ width, height, overflow: "hidden" }}>
      <Image source={jayPost} contentFit="fill" style={[styles.at, photo, { left: sun.x - photo.width * 0.283, top: sun.y - photo.height * 0.487 }]} />
      <View style={[styles.at, { left: sun.x - spark / 2, top: sun.y - spark / 2 }]}>
        <VerifiedStar size={spark} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.background },
  grow: { flexGrow: 1 },
  at: { position: "absolute" },
  close: { position: "absolute", left: 20, backgroundColor: "rgba(10, 10, 10, 0.7)" },
  words: { gap: 12, paddingHorizontal: 24, paddingTop: 24 },
  title: { color: palette.foreground, fontFamily: family.extrabold, fontSize: 34, lineHeight: 36, letterSpacing: -0.85 },
  pitch: { color: "#b4b4b4", fontFamily: family.normal, fontSize: 16, lineHeight: 24 },
  space: { flexGrow: 1, minHeight: 16 },
  foot: { paddingHorizontal: 20 },
  more: { marginTop: 6, minHeight: 44, alignItems: "center", justifyContent: "center" },
  moreText: { textAlign: "center", color: palette.foreground, fontFamily: family.bold, fontSize: 15 },
});
