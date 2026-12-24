import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Easing, StyleSheet, View, useWindowDimensions } from "react-native";
import Svg, { Circle, Ellipse, G, Path } from "react-native-svg";
import type { ChatTheme } from "@hypefy/core/chat-looks";
import { DROPS, STARS } from "./ambient";

/**
 * The web's ChatThemeDecor and ChatAmbient, drawn with react-native-svg
 * and Animated: the small drawings a theme or bubble style puts on the last
 * text bubble of a run (Pond's duck and frog, Sakura's petals...), and the
 * slow stars or rain behind a themed chat. Same shapes, sizes and offsets;
 * the web positions them with Tailwind classes against the bubble.
 */

type Decor = NonNullable<ChatTheme["decor"]>;

/** Hangs off the bubble's top edge; inert, so a hold still reaches the message. */
export function ChatDecor({ decor, mine }: { decor: Decor; mine: boolean }) {
  const side = (inset: number) => (mine ? { left: inset } : { right: inset });
  switch (decor) {
    case "pond":
      return (
        <>
          <View pointerEvents="none" style={[styles.at, { top: -15 }, side(8)]}>
            {mine ? <Frog /> : <Duck />}
          </View>
          <View pointerEvents="none" style={[styles.at, { bottom: -7 }, side(-7)]}>
            <PondBubbles />
          </View>
        </>
      );
    case "sakura":
      return (
        <View pointerEvents="none" style={[styles.at, { top: -9 }, side(-6)]}>
          <Svg width={26} height={20} viewBox="0 0 26 20">
            <Petal x={8} y={9} r={0} fill="#ff8fc0" />
            <Petal x={19} y={6} r={40} fill="#ffc4dc" />
          </Svg>
        </View>
      );
    case "galaxy":
      return (
        <View pointerEvents="none" style={[styles.at, { top: -8 }, side(-6)]}>
          <Svg width={22} height={22} viewBox="0 0 22 22">
            <Path d="M11 1 Q12.2 9.8 21 11 Q12.2 12.2 11 21 Q9.8 12.2 1 11 Q9.8 9.8 11 1Z" fill="#fde68a" />
          </Svg>
        </View>
      );
    case "sunset":
      return (
        <View pointerEvents="none" style={[styles.at, { top: -10 }, side(12)]}>
          <Svg width={26} height={14} viewBox="0 0 26 14">
            <Path d="M3 14 A10 10 0 0 1 23 14Z" fill="#fdba74" />
            <Path d="M13 0v2.5M4 4.5l1.8 1.6M22 4.5l-1.8 1.6" stroke="#fdba74" strokeWidth={2} strokeLinecap="round" />
          </Svg>
        </View>
      );
    case "arcade":
      return (
        <View pointerEvents="none" style={[styles.at, { top: -11 }, side(8)]}>
          {/* The web asks for crispEdges; react-native-svg has no shapeRendering,
              and at 2x a whole-pixel sprite lands on pixel edges anyway. */}
          <Svg width={22} height={16} viewBox="0 0 11 8">
            <Path
              fill={mine ? "#22c55e" : "#22d3ee"}
              d="M2 0h1v1H2zM8 0h1v1H8zM3 1h5v1H3zM2 2h7v1H2zM1 3h2v1H1zM4 3h3v1H4zM8 3h2v1H8zM0 4h11v1H0zM0 5h1v1H0zM2 5h7v1H2zM10 5h1v1h-1zM0 6h1v1H0zM2 6h1v1H2zM8 6h1v1H8zM10 6h1v1h-1zM3 7h2v1H3zM6 7h2v1H6z"
            />
          </Svg>
        </View>
      );
    case "candy":
      return (
        <View pointerEvents="none" style={[styles.at, { top: -10 }, side(-4)]}>
          <Svg width={28} height={16} viewBox="0 0 28 16">
            <Path d="M2 8 L7 3 L7 13Z M26 8 L21 3 L21 13Z" fill="#fde68a" />
            <Circle cx={14} cy={8} r={6.5} fill="#ff7ab8" />
            <Path d="M9.5 6.5 Q14 3 18.5 9.5" stroke="#ffffff" strokeWidth={1.6} fill="none" strokeLinecap="round" />
          </Svg>
        </View>
      );
    default:
      return null;
  }
}

function Duck() {
  return (
    <Svg width={34} height={24} viewBox="0 0 34 24">
      <Path d="M2 21 Q6 18.5 10 21 M24 21 Q28 18.5 32 21" stroke="#7cc8ec" strokeWidth={1.6} fill="none" strokeLinecap="round" />
      <Ellipse cx={17} cy={13} rx={10.5} ry={9.5} fill="#ffd84d" />
      <Ellipse cx={17} cy={16} rx={10.5} ry={6} fill="#ffc933" />
      <Path d="M15 4 Q16 0.5 18.5 3" stroke="#e0a800" strokeWidth={1.5} fill="none" strokeLinecap="round" />
      <Ellipse cx={13} cy={11.5} rx={1.4} ry={1.8} fill="#2b1a00" />
      <Ellipse cx={21} cy={11.5} rx={1.4} ry={1.8} fill="#2b1a00" />
      <Ellipse cx={17} cy={15} rx={3.2} ry={2} fill="#ff8a3d" />
      <Ellipse cx={10.5} cy={15} rx={2} ry={1.2} fill="#ff9bb5" opacity={0.8} />
      <Ellipse cx={23.5} cy={15} rx={2} ry={1.2} fill="#ff9bb5" opacity={0.8} />
    </Svg>
  );
}

function Frog() {
  return (
    <Svg width={34} height={24} viewBox="0 0 34 24">
      <Path d="M2 21 Q6 18.5 10 21 M24 21 Q28 18.5 32 21" stroke="#7cc8ec" strokeWidth={1.6} fill="none" strokeLinecap="round" />
      <Circle cx={11} cy={7} r={5} fill="#5fcf6b" />
      <Circle cx={23} cy={7} r={5} fill="#5fcf6b" />
      <Ellipse cx={17} cy={15} rx={12} ry={8} fill="#5fcf6b" />
      <Circle cx={11} cy={7} r={2.8} fill="#ffffff" />
      <Circle cx={23} cy={7} r={2.8} fill="#ffffff" />
      <Circle cx={11.5} cy={7.4} r={1.4} fill="#10301a" />
      <Circle cx={22.5} cy={7.4} r={1.4} fill="#10301a" />
      <Path d="M12 15.5 Q17 20 22 15.5" stroke="#10301a" strokeWidth={1.5} fill="none" strokeLinecap="round" />
      <Ellipse cx={8.5} cy={15} rx={2} ry={1.2} fill="#ff9bb5" opacity={0.85} />
      <Ellipse cx={25.5} cy={15} rx={2} ry={1.2} fill="#ff9bb5" opacity={0.85} />
    </Svg>
  );
}

function PondBubbles() {
  return (
    <Svg width={20} height={16} viewBox="0 0 20 16">
      <Circle cx={7} cy={8} r={6} fill="#d7f1fd" stroke="#7cc8ec" strokeWidth={1.3} />
      <Circle cx={5} cy={6} r={1.6} fill="#ffffff" />
      <Circle cx={16} cy={12} r={3} fill="#d7f1fd" stroke="#7cc8ec" strokeWidth={1.1} />
    </Svg>
  );
}

function Petal({ x, y, r, fill }: { x: number; y: number; r: number; fill: string }) {
  return (
    <G transform={`translate(${x} ${y}) rotate(${r})`}>
      <Path d="M0 -7 C4 -6 5 -1 0 5 C-5 -1 -4 -6 0 -7Z" fill={fill} />
    </G>
  );
}

/* --- Ambient ---------------------------------------------------------- */


/**
 * Behind the messages and over the chat's background, fixed while the
 * list scrolls (the web's sticky layer). The web's keyframes are hy-twinkle
 * and hy-fall; these loops take the same delays and durations.
 */
export function ChatAmbient({ kind }: { kind: NonNullable<ChatTheme["ambient"]> }) {
  // The web turns these off under reduced motion (.hy-anim); so does this.
  const [still, setStill] = useState(false);
  useEffect(() => {
    let live = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((on) => {
      if (live) setStill(on);
    });
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setStill);
    return () => {
      live = false;
      sub.remove();
    };
  }, []);
  if (still) return null;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.hidden]}>
      {kind === "stars"
        ? STARS.map(([x, y, s], i) => <Star key={i} x={x} y={y} size={s} delay={(i % 5) * 600} />)
        : DROPS.map((x, i) => (
            <Drop key={i} x={x} delay={((i * 0.37) % 1.6) * 1000} duration={(1.3 + (i % 4) * 0.2) * 1000} />
          ))}
    </View>
  );
}

function Star({ x, y, size, delay }: { x: number; y: number; size: number; delay: number }) {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    // animation-delay holds the first cycle only, then it loops without one.
    const run = Animated.sequence([
      Animated.delay(delay),
      Animated.loop(
        Animated.sequence([
          Animated.timing(v, { toValue: 1, duration: 1500, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
          Animated.timing(v, { toValue: 0, duration: 1500, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        ]),
      ),
    ]);
    run.start();
    return () => run.stop();
  }, [v, delay]);
  // hy-twinkle: 0.15 → 0.9 → 0.15 over 3s.
  const opacity = v.interpolate({ inputRange: [0, 1], outputRange: [0.15, 0.9] });
  return (
    <Animated.View
      style={[styles.star, { left: `${x}%`, top: `${y}%`, width: size, height: size, borderRadius: size, opacity }]}
    />
  );
}

function Drop({ x, delay, duration }: { x: number; delay: number; duration: number }) {
  const { height } = useWindowDimensions();
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const run = Animated.sequence([
      Animated.delay(delay),
      Animated.loop(Animated.timing(v, { toValue: 1, duration, easing: Easing.linear, useNativeDriver: true })),
    ]);
    run.start();
    return () => run.stop();
  }, [v, delay, duration]);
  // hy-fall: from -10vh to 110vh.
  const translateY = v.interpolate({ inputRange: [0, 1], outputRange: [-0.1 * height, 1.1 * height] });
  return <Animated.View style={[styles.drop, { left: `${x}%`, transform: [{ translateY }] }]} />;
}

const styles = StyleSheet.create({
  at: { position: "absolute" },
  hidden: { overflow: "hidden" },
  star: { position: "absolute", backgroundColor: "#ffffff" },
  // w-px bg-sky-300/40, 22px tall
  drop: { position: "absolute", top: 0, width: 1, height: 22, backgroundColor: "rgba(125,211,252,0.4)" },
});
