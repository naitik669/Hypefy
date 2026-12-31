import { useEffect, useState } from "react";
import { Animated, Easing, Keyboard, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Image } from "expo-image";
import Svg, { Defs, LinearGradient, Path, Stop } from "react-native-svg";
import { Check } from "lucide-react-native";
import { fitName } from "@hypefy/core/name-width";
import { CODE_LENGTH, POSTCARD_ROOM, POSTCARD_SMALL } from "@hypefy/core/signup-flow";
import { during, useClock } from "@/motion/clock";
import { EASE_OUT, type Curve } from "@/motion/figures";
import { useReducedMotion } from "@/motion/reduce";
import { Gradient } from "@/onboarding/motion";
import { family } from "@/theme";
import sunset from "../../../../../public/onboarding/jay-post.jpg";
import flower from "../../../../../public/onboarding/disc7.webp";

/**
 * The email, drawn: the web's flow/Postcard.tsx, at the same sizes and times.
 *
 * It sits above the boxes, and shrinks while the keyboard is up. Below them,
 * at one size, the keyboard covered it for as long as anyone was typing.
 *
 * Three parts are forced to differ. The website reads the height left above
 * the keyboard; here the window keeps its height, so the keyboard says so. The envelope's front is a flat frosted
 * grey: blurring what is behind it needs expo-blur, which this app has never
 * used, and a missing native module cannot be found out from here. And the
 * photo's glow is a blurred copy faded into the page, since Android cannot
 * blur a view past its own edges.
 */
const EASE: Curve = [0.25, 0.1, 0.25, 1];
const SLIDE: Curve = [0.2, 0.8, 0.3, 1];
/** The picture is drawn 364 wide, a 412 phone less its margins. */
const WIDTH = 364;
const HEIGHT = 308;

function useKeyboardUp(): boolean {
  const [up, setUp] = useState(() => Keyboard.isVisible());
  useEffect(() => {
    const subs = [
      Keyboard.addListener("keyboardDidShow", () => setUp(true)),
      Keyboard.addListener("keyboardDidHide", () => setUp(false)),
    ];
    return () => subs.forEach((s) => s.remove());
  }, []);
  return up;
}

export function Postcard({ name, digits, done }: { name: string; digits: number; done: boolean }) {
  const { width, height } = useWindowDimensions();
  const typing = useKeyboardUp();
  const scale = Math.min(1, (width - 48) / WIDTH) * (typing || height < POSTCARD_ROOM ? POSTCARD_SMALL : 1);
  const { clock } = useClock(1600);
  const reduced = useReducedMotion();
  const [bob] = useState(() => new Animated.Value(0));
  const [thud] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (reduced) return;
    const loop = Animated.loop(
      Animated.sequence(
        [-7, 0].map((toValue) => Animated.timing(bob, { toValue, duration: 1700, easing: Easing.inOut(Easing.ease), useNativeDriver: true })),
      ),
    );
    const id = setTimeout(() => loop.start(), 1600);
    return () => {
      clearTimeout(id);
      loop.stop();
      bob.setValue(0);
    };
  }, [bob, reduced]);

  useEffect(() => {
    if (!done || reduced) return;
    const hit = Animated.timing(thud, { toValue: 1, delay: 200, duration: 300, easing: Easing.linear, useNativeDriver: true });
    hit.start();
    return () => hit.stop();
  }, [done, reduced, thud]);

  const envelope = {
    opacity: during(clock, 0, 500, [[0, 0], [1, 1]], SLIDE),
    transform: [
      { translateY: during(clock, 0, 500, [[0, 80], [1, 0]], SLIDE) },
      { translateY: thud.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 6, 0] }) },
      { rotate: during(clock, 0, 500, [[0, 6], [1, 0]], SLIDE).interpolate({ inputRange: [0, 6], outputRange: ["0deg", "6deg"] }) },
    ],
  };

  return (
    <View
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={{ width: WIDTH * scale, height: HEIGHT * scale }}
    >
      <Animated.View style={[styles.glow, { width, height: (HEIGHT + 90) * scale, left: (WIDTH * scale - width) / 2, opacity: during(clock, 500, 1100, [[0, 0], [1, 0.5]], EASE_OUT) }]}>
        <Image source={sunset} blurRadius={40} contentFit="cover" contentPosition={{ left: "50%", top: "60%" }} style={StyleSheet.absoluteFill} />
        <Gradient
          x2={0}
          y2={1}
          stops={[
            { offset: 0, color: "#0a0a0a", opacity: 1 },
            { offset: 0.35, color: "#0a0a0a", opacity: 0 },
            { offset: 0.65, color: "#0a0a0a", opacity: 0 },
            { offset: 1, color: "#0a0a0a", opacity: 1 },
          ]}
        />
      </Animated.View>
      <View style={[styles.drawing, { transform: [{ scale }] }]}>
        <Animated.View style={[StyleSheet.absoluteFill, envelope]}>
          <Animated.View style={[styles.flap, { transform: [{ scaleY: during(clock, 450, 350, [[0, -1], [1, 1]], EASE) }] }]}>
            <Svg width={300} height={80}>
              <Path d="M9 80L138 6Q150 -1 162 6L291 80Z" fill="#2b2f3a" />
            </Svg>
          </Animated.View>
          <View style={styles.back} />
          <View style={styles.window}>
            <Animated.View style={[styles.bob, { transform: [{ translateY: bob }] }]}>
              <Animated.View style={[styles.card, { transform: [{ translateY: during(clock, 750, 750, [[0, 150], [0.7, -10], [1, 0]], SLIDE) }, { rotate: "-2.5deg" }] }]}>
                <Image source={sunset} contentFit="cover" contentPosition={{ left: "50%", top: "60%" }} style={StyleSheet.absoluteFill} />
                <Gradient
                  x2={0}
                  y2={1}
                  stops={[
                    { offset: 0, color: "#080c18", opacity: 0.55 },
                    { offset: 0.45, color: "#080c18", opacity: 0.3 },
                    { offset: 1, color: "#080c18", opacity: 0.62 },
                  ]}
                />
                <View style={styles.stamp}>
                  <Svg width={56} height={66} style={StyleSheet.absoluteFill}>
                    <Path d={`M0 0${"h1a3 3 0 0 0 6 0h1".repeat(7)}V66H0Z`} fill="#fbf8f0" />
                  </Svg>
                  <Image source={flower} contentFit="cover" contentPosition={{ left: "50%", top: "32%" }} style={styles.stampPhoto} />
                </View>
                <Text allowFontScaling={false} style={styles.from}>Hypefy</Text>
                <Text allowFontScaling={false} style={[styles.small, done && styles.read]}>Your code is inside</Text>
                <Text allowFontScaling={false} style={[styles.small, styles.saved]}>{name ? "Saved for you" : "On its way to"}</Text>
                <Text allowFontScaling={false} numberOfLines={1} style={[styles.name, { fontSize: fit(name || "you") }]}>
                  {name ? `@${name}` : "you"}
                </Text>
                <View style={styles.slots}>
                  {Array.from({ length: CODE_LENGTH }, (_, i) => (
                    <View key={i} style={styles.slot}>
                      {i < digits && (
                        <Pop from={0.5} y={14} ms={280}>
                          <Check size={18} strokeWidth={3.4} color="#ffffff" />
                        </Pop>
                      )}
                    </View>
                  ))}
                </View>
                {done && (
                  <View style={styles.yours}>
                    <Pop from={3} ms={300}>
                      <Text allowFontScaling={false} style={styles.yoursText}>{name ? "Yours" : "Done"}</Text>
                    </Pop>
                  </View>
                )}
              </Animated.View>
            </Animated.View>
          </View>
          <Svg width={300} height={130} style={styles.front}>
            <Defs>
              <LinearGradient id="frost" x1="0" y1="0" x2="0.5" y2="1">
                <Stop offset="0" stopColor="#737988" stopOpacity="0.94" />
                <Stop offset="0.6" stopColor="#3b404c" stopOpacity="0.96" />
              </LinearGradient>
            </Defs>
            <Path d="M0 0L138 70a26 26 0 0 0 24 0L300 0V102a28 28 0 0 1-28 28H28A28 28 0 0 1 0 102z" fill="url(#frost)" />
            <Path d="M0 1L138 71a26 26 0 0 0 24 0L300 1" stroke="#ffffff" strokeOpacity={0.38} strokeWidth={1.5} fill="none" />
            <Path d="M6 122L118 62M294 122L182 62" stroke="#ffffff" strokeOpacity={0.12} strokeWidth={1.5} fill="none" />
          </Svg>
        </Animated.View>
      </View>
    </View>
  );
}

/** 35, or smaller for a wide name so all of it shows. */
function fit(name: string): number {
  return fitName(`@${name}`, 222, 35);
}

/** Arrives from another size, overshooting a little: the web's postcard-tick and postcard-stamped. */
function Pop({ from, y = 0, ms, children }: { from: number; y?: number; ms: number; children: React.ReactNode }) {
  const { clock } = useClock(ms);
  return (
    <Animated.View
      style={{
        opacity: during(clock, 0, ms, [[0, 0], [0.6, 1], [1, 1]], EASE),
        transform: [
          { translateY: during(clock, 0, ms, [[0, y], [0.6, 0], [1, 0]], EASE) },
          { scale: during(clock, 0, ms, [[0, from], [0.65, from > 1 ? 0.9 : 1.2], [1, 1]], EASE) },
        ],
      }}
    >
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  glow: { position: "absolute", top: -40, overflow: "hidden" },
  drawing: { width: WIDTH, height: HEIGHT, transformOrigin: "top left" },
  flap: { position: "absolute", left: 32, top: 58, width: 300, height: 80, transformOrigin: "bottom" },
  back: { position: "absolute", left: 32, top: 136, width: 300, height: 170, borderTopLeftRadius: 14, borderTopRightRadius: 14, borderBottomLeftRadius: 28, borderBottomRightRadius: 28, backgroundColor: "#14161c" },
  // Cuts the card off at the foot of the envelope.
  window: { position: "absolute", left: -18, top: -64, width: 400, height: 366, overflow: "hidden" },
  bob: { position: "absolute", left: 66, top: 78 },
  card: { width: 268, height: 236, overflow: "hidden", borderRadius: 20, backgroundColor: "#26304a", paddingHorizontal: 18, paddingVertical: 16 },
  stamp: { position: "absolute", right: 14, top: 14, width: 56, height: 66, padding: 5, transform: [{ rotate: "4deg" }] },
  stampPhoto: { flex: 1 },
  from: { color: "#ffffff", fontFamily: family.extrabold, fontSize: 14, lineHeight: 18 },
  small: { color: "#ffffff", fontFamily: family.semibold, fontSize: 14, lineHeight: 18 },
  saved: { marginTop: 27 },
  name: { height: 42, color: "#ffffff", fontFamily: family.extrabold, lineHeight: 42, letterSpacing: -1.2 },
  slots: { marginTop: 11, flexDirection: "row", gap: 6 },
  slot: { flex: 1, height: 34, alignItems: "center", justifyContent: "center", borderRadius: 10, backgroundColor: "rgba(255, 255, 255, 0.24)" },
  read: { opacity: 0 },
  yours: { position: "absolute", right: 75, top: 51, transform: [{ rotate: "-12deg" }] },
  yoursText: { overflow: "hidden", borderRadius: 11, borderWidth: 3, borderColor: "#ffffff", paddingHorizontal: 9, paddingVertical: 1, color: "#ffffff", fontFamily: family.extrabold, fontSize: 19, lineHeight: 27 },
  front: { position: "absolute", left: 32, top: 176 },
});
