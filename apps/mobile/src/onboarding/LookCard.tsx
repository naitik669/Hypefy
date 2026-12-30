import { useEffect, useState } from "react";
import { Animated, Easing, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { LOOK_MS, LOOK_PERSON, LOOKS, lookStops } from "@hypefy/core/signup-looks";
import { Bolt } from "@/cosmetics/AvatarFrame";
import { useNameFaces } from "@/cosmetics/hooks";
import { nameStyleFor } from "@/cosmetics/name-style";
import { useReducedMotion } from "@/motion/reduce";
import { palette, family } from "@/theme";
import disc3 from "../../../../public/onboarding/disc3.webp";
import jayPost from "../../../../public/onboarding/jay-post.jpg";
import leoPost from "../../../../public/onboarding/leo-post.jpg";
import maya from "../../../../public/onboarding/maya.webp";

const PICTURES: Record<(typeof LOOKS)[number]["banner"], number> = { "disc3.webp": disc3, "leo-post.jpg": leoPost, "jay-post.jpg": jayPost };

/** The card leaning, with a little air around it. */
const ROOM = 350;

/** One made-up profile in front of the wall, wearing one look after another. The web's LookCard.tsx, with the times of its look.css. */
export function LookCard() {
  const [height, setHeight] = useState(0);
  const [clock] = useState(() => new Animated.Value(0));
  const still = useReducedMotion();
  const faces = useNameFaces(true);

  useEffect(() => {
    if (still) {
      clock.setValue(0);
      return;
    }
    const loop = Animated.loop(Animated.timing(clock, { toValue: LOOKS.length, duration: LOOKS.length * LOOK_MS, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [clock, still]);

  const face = (
    <View style={styles.faceRing}>
      <Image source={maya} contentFit="cover" contentPosition={{ left: "50%", top: "20%" }} style={styles.face} />
    </View>
  );
  return (
    <View
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      onLayout={(e) => setHeight(e.nativeEvent.layout.height)}
      style={styles.room}
    >
      {height > 0 && (
        <View style={[styles.card, { transform: [{ rotate: "-5deg" }, { scale: Math.min(1, height / ROOM) }] }]}>
          {LOOKS.map((look, i) => {
            const { at, opacity } = lookStops(i);
            return (
              <Animated.View key={look.font} style={[styles.look, { opacity: clock.interpolate({ inputRange: at, outputRange: opacity }) }]}>
                <Image source={PICTURES[look.banner]} contentFit="cover" contentPosition={{ left: "50%", top: "60%" }} style={styles.banner} />
                <View style={styles.body}>
                  <View style={styles.faceBox}>{look.bolt ? <Bolt size={92}>{face}</Bolt> : face}</View>
                  <Text style={[styles.name, nameStyleFor({ name_font: look.font, is_premium: true }, 32, faces), styles.nameLine]}>{LOOK_PERSON.name}</Text>
                  <Text style={styles.handle}>{LOOK_PERSON.handle}</Text>
                  <Text style={styles.bio}>{LOOK_PERSON.bio}</Text>
                  <View style={styles.tags}>
                    {LOOK_PERSON.tags.map((t) => <Text key={t} style={styles.tag}>{t}</Text>)}
                  </View>
                </View>
              </Animated.View>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  room: { flex: 1, minHeight: 150, alignItems: "center", justifyContent: "center" },
  card: { position: "absolute", width: 232, height: 312, borderRadius: 24, backgroundColor: "#1e1e1e", boxShadow: "0 18px 34px rgba(0, 0, 0, 0.6)" },
  look: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, overflow: "hidden", borderRadius: 24, backgroundColor: "#1e1e1e" },
  banner: { width: "100%", height: 118 },
  body: { marginTop: -51, paddingHorizontal: 14 },
  faceBox: { width: 92, height: 92 },
  faceRing: { width: 102, height: 102, margin: -5, borderRadius: 32, backgroundColor: "#1e1e1e", padding: 5 },
  face: { width: 92, height: 92, borderRadius: 27.6 },
  name: { color: palette.foreground, fontFamily: family.bold, fontSize: 32 },
  nameLine: { height: 56, lineHeight: 46 },
  handle: { color: "#cfcfcf", fontFamily: family.semibold, fontSize: 14, lineHeight: 20 },
  bio: { marginTop: 6, color: "#e4e4e4", fontFamily: family.normal, fontSize: 15, lineHeight: 21 },
  tags: { marginTop: 8, flexDirection: "row", gap: 6 },
  tag: { overflow: "hidden", borderRadius: 10, backgroundColor: "#3a3a3a", paddingHorizontal: 10, paddingVertical: 4, color: palette.foreground, fontFamily: family.bold, fontSize: 13, lineHeight: 20 },
});
