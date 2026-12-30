import { useEffect, useState } from "react";
import { Animated, Easing, Pressable, Share, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { router } from "expo-router";
import { Image } from "expo-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Check } from "lucide-react-native";
import { LAND_AT, RING, STAR, STARS } from "@hypefy/core/arrival-landing";
import { avatarFullUrl } from "@hypefy/core/avatar-variants";
import { fitName, nameWidth } from "@hypefy/core/name-width";
import { ARRIVAL_MS, arrivalTiles, SIGNUP_STEPS } from "@hypefy/core/signup-flow";
import { hslToHex } from "@/avatar-color";
import { HypeIcon } from "@/glyphs";
import { Big } from "@/auth/flow/FlowScreen";
import { profileShareMessage } from "@/invite/load";
import { during, useClock } from "@/motion/clock";
import { EASE_OUT, type Curve } from "@/motion/figures";
import { useReducedMotion } from "@/motion/reduce";
import { Gradient } from "@/onboarding/motion";
import { family, palette } from "@/theme";
import adaPfp from "../../../../public/onboarding/ada-pfp.webp";
import disc5 from "../../../../public/onboarding/disc5.webp";
import disc7 from "../../../../public/onboarding/disc7.webp";
import disc9 from "../../../../public/onboarding/disc9.webp";
import jayPost from "../../../../public/onboarding/jay-post.jpg";
import leoPost from "../../../../public/onboarding/leo-post.jpg";
import niaPost from "../../../../public/onboarding/nia-post.jpg";
import postSample from "../../../../public/onboarding/post-sample.jpg";

export type Arriving = {
  name: string;
  username: string;
  avatarUrl: string | null;
  hue: number;
  bannerUrl: string | null;
  bio: string | null;
};

type Tile = [src: number, top: number, height: number, dx: number, dy: number];
/** The web's three phone columns. The middle one leaves the gap their card lands in. No cats: his call, 23 Dec. */
const COLUMNS: Tile[][] = [
  [[jayPost, -34, 184, -14, -8], [adaPfp, 160, 214, -16, 0], [disc5, 384, 190, -14, 10]],
  [[niaPost, -54, 150, 0, -14], [disc7, 356, 200, 0, 16]],
  [[disc9, -90, 182, 14, -10], [postSample, 102, 204, 16, 0], [leoPost, 316, 210, 14, 10]],
];

const SHRINK: Curve = [0.6, 0, 0.2, 1];
const ZOOM: Curve = [0.3, 0, 0.2, 1];
const DROP: Curve = [0.3, 0.7, 0.4, 1];
const RISE: Curve = [0.2, 0.9, 0.3, 1.1];
const POP: Curve = [0.2, 0.8, 0.3, 1];
const LEAN = "-6deg";

/**
 * The arrival: the web's src/components/onboarding/Arrival.tsx, with the
 * times and places of its arrival.css. One clock runs all of it.
 *
 * Forced to differ: the lime card is moved with scales, because Android can
 * only animate size smoothly that way, and the wall waits in the dark rather
 * than in grey, because a phone cannot fade a photo's colour smoothly.
 */
export function Arrival({ me, followed }: { me: Arriving; followed: number }) {
  const { width: w, height: h } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { clock, playing, skip } = useClock(ARRIVAL_MS);
  const reduced = useReducedMotion();
  const [drift] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (playing || reduced) return;
    const loop = Animated.loop(
      Animated.sequence([1, 0].map((toValue) => Animated.timing(drift, { toValue, duration: 7000, easing: Easing.inOut(Easing.ease), useNativeDriver: true }))),
    );
    loop.start();
    return () => loop.stop();
  }, [playing, reduced, drift]);

  const s = h <= 640 ? 0.62 : h <= 760 ? 0.8 : 1;
  const cy = 226 * s;
  const letters = [...`@${me.username}`];
  const type = fitName(letters.join(""), Math.min(w, 460) - 48, 78);
  const photo = avatarFullUrl(me.avatarUrl);
  const slab = { width: 231 * s, height: 312 * s };
  const lean = during(clock, 1400, 1250, [[0, 0], [0.84, -6], [1, -6]], SHRINK).interpolate({ inputRange: [-6, 0], outputRange: [LEAN, "0deg"] });
  const toCard = (from: number) => during(clock, 1400, 1250, [[0, from], [0.84, 0], [1, 0]], SHRINK);
  const up = (at: number) => ({
    opacity: during(clock, at, 450, [[0, 0], [1, 1]], RISE),
    transform: [{ translateY: during(clock, at, 450, [[0, 26], [1, 0]], RISE) }],
  });
  const wash = (
    <Gradient
      x2={1}
      y2={1}
      stops={[
        { offset: 0, color: hslToHex(me.hue, 45, 46), opacity: 1 },
        { offset: 1, color: hslToHex((me.hue + 36) % 360, 45, 34), opacity: 1 },
      ]}
    />
  );

  return (
    <View style={styles.screen}>
      <View style={styles.stage}>
        <View style={[styles.scene, { left: w / 2 - 200, transform: [{ scale: s }] }]}>
          <Animated.View
            style={[
              StyleSheet.absoluteFill,
              {
                transform: [
                  { translateY: drift.interpolate({ inputRange: [0, 1], outputRange: [0, -12] }) },
                  { rotate: LEAN },
                  { scale: during(clock, 1400, 1250, [[0, 1.14], [1, 1]], ZOOM) },
                ],
              },
            ]}
          >
            {COLUMNS.map((tiles, c) =>
              tiles.map(([src, top, height, dx, dy], i) => {
                // The web counts two more columns to the left of these.
                const at = 3280 + ((c + 2 + i) % 4) * 50;
                return (
                  <Animated.View
                    key={`${c}-${i}`}
                    importantForAccessibility="no-hide-descendants"
                    accessibilityElementsHidden
                    style={[
                      styles.tile,
                      {
                        left: -71 + c * 188,
                        top,
                        height,
                        transform: [
                          { translateX: during(clock, at, 750, [[0, 0], [0.3, dx], [1, 0]], EASE_OUT) },
                          { translateY: during(clock, at, 750, [[0, 0], [0.3, dy], [1, 0]], EASE_OUT) },
                        ],
                      },
                    ]}
                  >
                    <Image source={src} contentFit="cover" contentPosition={{ left: "50%", top: "25%" }} style={StyleSheet.absoluteFill} />
                    <Animated.View style={[styles.dark, { opacity: during(clock, at, 750, [[0, 0.72], [1, 0]], EASE_OUT) }]} />
                  </Animated.View>
                );
              }),
            )}
            {/* The landing, behind their card: rings, then hype stars. */}
            <View style={styles.impact} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
              {Array.from({ length: RING.count }, (_, i) => {
                const at = LAND_AT + i * RING.lagMs;
                return (
                  <Animated.View
                    key={i}
                    style={[styles.ring, { opacity: during(clock, at, RING.ms, RING.opacity, RING.curve), transform: [{ scale: during(clock, at, RING.ms, RING.scale, RING.curve) }] }]}
                  />
                );
              })}
              {STARS.map(({ x, y, size, turn, lagMs }) => {
                const fly = (stops: Parameters<typeof during>[3]) => during(clock, LAND_AT + STAR.waitMs + lagMs, STAR.ms, stops, STAR.curve);
                return (
                  <Animated.View
                    key={`${x},${y}`}
                    style={[
                      styles.star,
                      {
                        margin: -size / 2,
                        opacity: fly(STAR.opacity),
                        transform: [
                          { translateX: fly([[0, 0], [0.55, x], [1, x]]) },
                          { translateY: fly([[0, 0], [0.55, y], [1, y + STAR.sink]]) },
                          { rotate: fly([[0, 0], [0.55, turn], [1, turn * 1.8]]).interpolate({ inputRange: [-90, 90], outputRange: ["-90deg", "90deg"] }) },
                          { scale: fly(STAR.scale) },
                        ],
                      },
                    ]}
                  >
                    <HypeIcon size={size} color={palette.hype} fill={palette.hype} />
                  </Animated.View>
                );
              })}
            </View>
            <Animated.View
              style={[
                styles.card,
                {
                  opacity: during(clock, 2640, 40, [[0, 0], [1, 1]]),
                  transform: [
                    { translateY: during(clock, 2640, 850, [[0, 0], [0.28, 0], [0.58, -8], [0.8, 0], [1, 0]], EASE_OUT) },
                    { scaleX: during(clock, 2640, 850, [[0, 0], [0.28, 1.3], [0.58, 1.34], [0.8, 0.93], [0.91, 1.04], [1, 1]], EASE_OUT) },
                    { scaleY: during(clock, 2640, 850, [[0, 1.3], [0.28, 1.3], [0.58, 1.34], [0.8, 0.93], [0.91, 1.04], [1, 1]], EASE_OUT) },
                  ],
                },
              ]}
            >
              <View style={styles.banner}>
                {wash}
                {me.bannerUrl && <Image source={{ uri: me.bannerUrl }} contentFit="cover" cachePolicy="memory-disk" style={StyleSheet.absoluteFill} />}
              </View>
              <View style={styles.who}>
                <View style={styles.face}>
                  {wash}
                  {photo ? (
                    <Image source={{ uri: photo }} contentFit="cover" cachePolicy="memory-disk" style={StyleSheet.absoluteFill} />
                  ) : (
                    <Text style={styles.initial}>{me.name.trim()[0]?.toUpperCase()}</Text>
                  )}
                </View>
                <Text allowFontScaling={false} numberOfLines={1} style={styles.name}>{me.name}</Text>
                <Text allowFontScaling={false} numberOfLines={1} style={styles.handle}>@{me.username}</Text>
                {!!me.bio && <Text allowFontScaling={false} numberOfLines={2} style={styles.bio}>{me.bio}</Text>}
              </View>
            </Animated.View>
          </Animated.View>
        </View>
        <View style={styles.fade}>
          <Gradient x2={0} y2={1} stops={[{ offset: 0, color: "#0a0a0a", opacity: 0 }, { offset: 0.78, color: "#0a0a0a", opacity: 1 }]} />
        </View>
      </View>

      <View style={[styles.low, { paddingBottom: insets.bottom + 20 }]}>
        <Animated.View style={up(3400)}>
          <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit style={[styles.title, { fontSize: Math.min(52, w * 0.124) }]}>
            There you are.
          </Text>
        </Animated.View>
        <Animated.View style={up(3540)}>
          <Text style={styles.line}>
            <Text style={styles.strong}>@{me.username}</Text> has a spot on Hypefy now.
          </Text>
        </Animated.View>
        <View style={styles.tiles}>
          {arrivalTiles(followed).map((words, i) => (
            <Animated.View
              key={words}
              style={[
                styles.did,
                {
                  opacity: during(clock, 3850 + i * 350, 360, [[0, 0], [0.6, 1], [1, 1]], POP),
                  transform: [{ scale: during(clock, 3850 + i * 350, 360, [[0, 0.4], [0.6, 1.1], [1, 1]], POP) }],
                },
              ]}
            >
              <View style={styles.tick}>
                <Check size={15} strokeWidth={3.6} color={palette.accentInk} />
              </View>
              <Text style={styles.didText}>{words}</Text>
            </Animated.View>
          ))}
        </View>
        <View style={styles.go}>
          <Animated.View
            importantForAccessibility="no-hide-descendants"
            accessibilityElementsHidden
            style={[styles.bar, { transform: [{ scaleY: during(clock, 5100, 500, [[0, 6 / 54], [0.7, 58 / 54], [1, 1]], [0.5, 0, 0.2, 1]) }] }]}
          >
            {SIGNUP_STEPS.map((step, i) => (
              <Animated.View key={step} style={[styles.seg, { transform: [{ scaleX: during(clock, 5100, 500, [[0, 0.87], [0.7, 1.02], [1, 1.02]], [0.5, 0, 0.2, 1]) }] }]}>
                <Animated.View style={[styles.segDone, { transform: [{ scaleX: during(clock, 3900 + i * 200, 200, [[0, 0], [1, 1]]) }] }]} />
              </Animated.View>
            ))}
            {/* The joins between the six still show as hairlines, so one piece covers them. */}
            <Animated.View style={[styles.whole, { opacity: during(clock, 5300, 150, [[0, 0], [1, 1]]) }]} />
          </Animated.View>
          <Animated.View style={[StyleSheet.absoluteFill, up(5400)]}>
            <Pressable accessibilityRole="button" onPress={() => router.replace("/home")} style={styles.home}>
              <Text style={styles.homeText}>Go to Home</Text>
            </Pressable>
          </Animated.View>
        </View>
        <Animated.View style={[styles.share, up(5700)]}>
          {/* The phone's own sheet opens and says when it has copied, so there is no "Link copied" here. */}
          <Big kind="quiet" onPress={() => void Share.share({ message: profileShareMessage(me.username)! }).catch(() => {})}>
            Share my profile
          </Big>
        </Animated.View>
      </View>

      <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={StyleSheet.absoluteFill}>
        <Animated.View
          style={[
            styles.slab,
            slab,
            {
              left: w / 2 - slab.width / 2,
              top: cy - slab.height / 2,
              borderRadius: 31 * s,
              transform: [
                { translateY: toCard(h / 2 - cy) },
                { rotate: lean },
                { scaleX: during(clock, 1400, 1250, [[0, (w + 120) / slab.width], [0.84, 1], [1, 0]], SHRINK) },
                { scaleY: during(clock, 1400, 1250, [[0, (h + 120) / slab.height], [0.84, 1], [1, 1]], SHRINK) },
              ],
            },
          ]}
        />
        <Animated.View
          style={[
            styles.nameRow,
            {
              top: cy - type * 0.54,
              opacity: during(clock, 2640, 20, [[0, 1], [1, 0]]),
              transform: [
                { translateY: toCard(h / 2 - cy) },
                { rotate: lean },
                { scaleX: during(clock, 1400, 1250, [[0, 1], [0.84, 0.52 * s], [1, 0]], SHRINK) },
                { scaleY: during(clock, 1400, 1250, [[0, 1], [0.84, 0.52 * s], [1, 0.52 * s]], SHRINK) },
              ],
            },
          ]}
        >
          {letters.map((letter, i) => {
            const at = 120 + (i * 600) / letters.length;
            return (
              <Animated.Text
                key={i}
                allowFontScaling={false}
                style={[
                  styles.letter,
                  { fontSize: type, lineHeight: type * 1.08, letterSpacing: type * -0.04 },
                  {
                    opacity: during(clock, at, 380, [[0, 0], [0.7, 1], [1, 1]], DROP),
                    transform: [{ translateY: during(clock, at, 380, [[0, -90], [0.7, 8], [1, 0]], DROP) }],
                  },
                ]}
              >
                {letter}
              </Animated.Text>
            );
          })}
          <Animated.View
            style={[
              styles.under,
              {
                top: type * 1.23,
                width: Math.min(w * 0.8, nameWidth(letters.join("")) * type * 0.9),
                transform: [{ scaleX: during(clock, 950, 400, [[0, 0], [1, 1]], EASE_OUT) }],
              },
            ]}
          />
        </Animated.View>
      </View>
      {/* While it plays, a tap anywhere goes to the end. */}
      {playing && <Pressable accessible={false} testID="skip-arrival" onPress={skip} style={StyleSheet.absoluteFill} />}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, overflow: "hidden", backgroundColor: palette.background },
  stage: { flex: 1, overflow: "hidden" },
  scene: { position: "absolute", top: 0, width: 412, height: 560, transformOrigin: "200px 0px" },
  tile: { position: "absolute", width: 178, overflow: "hidden", borderRadius: 22, backgroundColor: "#1a1a1a" },
  dark: { ...StyleSheet.absoluteFill, backgroundColor: "#0a0a0a" },
  card: { position: "absolute", left: 117, top: 106, width: 178, height: 240, overflow: "hidden", borderRadius: 24, backgroundColor: "#202020" },
  impact: { position: "absolute", left: 206, top: 226 },
  ring: { position: "absolute", left: -89, top: -120, width: 178, height: 240, borderWidth: 6, borderColor: "#ffffff", borderRadius: 30 },
  star: { position: "absolute" },
  banner: { height: 104 },
  who: { marginTop: -37, paddingHorizontal: 14 },
  face: { width: 74, height: 74, alignItems: "center", justifyContent: "center", overflow: "hidden", borderRadius: 23, borderWidth: 4, borderColor: "#202020" },
  initial: { color: "#ffffff", fontFamily: family.extrabold, fontSize: 28 },
  name: { marginTop: 7, color: "#ffffff", fontFamily: family.extrabold, fontSize: 21, lineHeight: 25, letterSpacing: -0.6 },
  handle: { color: "#cfcfcf", fontFamily: family.semibold, fontSize: 14, lineHeight: 20 },
  bio: { marginTop: 4, color: "#cfcfcf", fontFamily: family.normal, fontSize: 13, lineHeight: 17 },
  fade: { position: "absolute", left: 0, right: 0, bottom: 0, height: 150 },

  low: { marginTop: -76, paddingHorizontal: 24 },
  title: { color: palette.foreground, fontFamily: family.extrabold, lineHeight: 58, letterSpacing: -2 },
  line: { marginTop: 4, marginBottom: 18, color: "#d6d6d6", fontFamily: family.normal, fontSize: 16, lineHeight: 23 },
  strong: { color: palette.foreground, fontFamily: family.bold },
  tiles: { flexDirection: "row", gap: 8 },
  did: { flex: 1, alignItems: "center", gap: 8, borderRadius: 18, backgroundColor: "#1a1a1a", paddingHorizontal: 6, paddingVertical: 12 },
  tick: { width: 26, height: 26, alignItems: "center", justifyContent: "center", borderRadius: 9, backgroundColor: palette.accent },
  didText: { color: palette.foreground, fontFamily: family.bold, fontSize: 14, lineHeight: 18, textAlign: "center" },
  go: { height: 54, marginTop: 14 },
  bar: { ...StyleSheet.absoluteFill, flexDirection: "row", overflow: "hidden", borderRadius: 16 },
  seg: { flex: 1, backgroundColor: "#2c2c2c" },
  segDone: { flex: 1, backgroundColor: palette.accent, transformOrigin: "left" },
  whole: { ...StyleSheet.absoluteFill, backgroundColor: palette.accent },
  home: { flex: 1, alignItems: "center", justifyContent: "center" },
  homeText: { color: palette.accentInk, fontFamily: family.bold, fontSize: 16 },
  share: { paddingTop: 12 },

  slab: { position: "absolute", backgroundColor: palette.accent },
  nameRow: { position: "absolute", left: -40, right: -40, flexDirection: "row", justifyContent: "center" },
  letter: { color: "#0a0a0a", fontFamily: family.extrabold },
  under: { position: "absolute", height: 10, borderRadius: 5, backgroundColor: "#0a0a0a" },
});
