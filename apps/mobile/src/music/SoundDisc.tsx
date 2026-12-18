import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, View } from "react-native";
import Svg, { Circle, ClipPath, Defs, G, Image as SvgImage, LinearGradient, Path, RadialGradient, Rect, Stop } from "react-native-svg";
import { Music } from "lucide-react-native";
import { notchPath, NOTCH_DOTS } from "@hypefy/core/sound-disc";
import type { Track } from "@hypefy/core/track";
import { SHEEN_WEDGES, SPIN_MS, discGeometry, wedgePath } from "@/music/disc";

/**
 * What a Shot sounds like: the web's SoundBox with `onActivate`, the CD on
 * its notched black sleeve at the foot of the reel's rail, which opens the
 * Shot's sound card (shots/SoundCard).
 *
 * Drawn in one SVG so the notch can bite the disc as the web's clip-path
 * does: the artwork, printed edge to edge on the disc and turning with the
 * Shot (not with the song: a Shot on its own audio has no song playing);
 * the sheen and glare that stay still over it, which is what makes it read
 * as a disc and not a spinning picture; the clear hub; the disc's edge; the
 * notch's outline and its three dots.
 *
 * Forced by the platform, and so different here:
 *  - **The sheen is wedges**, not the web's conic-gradient, which SVG does
 *    not have; the colours and where they fall are the web's (music/disc.ts).
 *  - **The turn is driven from JavaScript** (useNativeDriver false): it is
 *    an SVG group's rotation, which the native driver cannot move, and only
 *    a rotation inside the SVG keeps the notch biting the disc.
 *  - **The web's drop shadow** is left off: an SVG cut-out has no shadow in
 *    React Native, and a View's shadow would be a square under the notch.
 */

const AnimatedG = Animated.createAnimatedComponent(G);

export function SoundDisc({
  track,
  spinning,
  onPress,
  expanded,
  size = 44,
  notched = true,
}: {
  track: Track;
  /** The Shot is running; the disc turns with it. */
  spinning: boolean;
  onPress: () => void;
  /** Whether the card it opens is open. */
  expanded?: boolean;
  size?: number;
  /**
   * The rail's notched sleeve (the web's SoundBox with onActivate), or the
   * plain rounded sleeve the web draws everywhere else, as on the sound
   * card, where it opens the sound's page.
   */
  notched?: boolean;
}) {
  // The web's measures at the real size, drawn in this SVG's 44 units.
  const g = discGeometry(size);
  const k = 44 / size;
  const inset = g.inset * k;
  const hub = g.hub * k;
  const disc = g.disc * k;
  const SLEEVE_R = g.radius * k;
  const c = 22;
  const r = disc / 2;
  const [turn] = useState(() => new Animated.Value(0));
  const [still, setStill] = useState(false);

  // motion-reduce:animate-none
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

  useEffect(() => {
    if (!spinning || still) return;
    const loop = Animated.loop(
      Animated.timing(turn, { toValue: 1, duration: SPIN_MS, easing: Easing.linear, useNativeDriver: false }),
    );
    loop.start();
    return () => {
      loop.stop();
      turn.stopAnimation((v) => turn.setValue(v % 1));
    };
  }, [spinning, still, turn]);

  const rotation = turn.interpolate({ inputRange: [0, 1], outputRange: [0, 360] });
  const name = `Sound: ${track.title}${track.artist ? ` by ${track.artist}` : ""}`;
  const id = "sd"; // ids are per-SVG on Android; one disc per SVG.

  return (
    <Pressable
      accessibilityRole={notched ? "button" : "link"}
      accessibilityLabel={notched ? `${name}. More options` : name}
      accessibilityState={notched ? { expanded: !!expanded } : undefined}
      onPress={onPress}
      style={({ pressed }) => [{ width: size, height: size }, pressed && styles.pressed]}
    >
      <Svg width={size} height={size} viewBox="0 0 44 44">
        <Defs>
          <ClipPath id={`${id}-notch`}>
            {notched ? <Path d={notchPath(44)} /> : <Rect x={0} y={0} width={44} height={44} rx={SLEEVE_R} ry={SLEEVE_R} />}
          </ClipPath>
          <ClipPath id={`${id}-disc`}>
            <Circle cx={c} cy={c} r={r} />
          </ClipPath>
          <LinearGradient id={`${id}-glare`} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor="#ffffff" stopOpacity={0.34} />
            <Stop offset="0.38" stopColor="#ffffff" stopOpacity={0} />
            <Stop offset="0.72" stopColor="#ffffff" stopOpacity={0} />
            <Stop offset="1" stopColor="#ffffff" stopOpacity={0.12} />
          </LinearGradient>
          <RadialGradient id={`${id}-hub`} cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor="#080808" stopOpacity={0.95} />
            <Stop offset="0.24" stopColor="#080808" stopOpacity={0.95} />
            <Stop offset="0.26" stopColor="#e2e5ee" stopOpacity={0.55} />
            <Stop offset="0.62" stopColor="#e2e5ee" stopOpacity={0.55} />
            <Stop offset="0.64" stopColor="#ffffff" stopOpacity={0.16} />
            <Stop offset="1" stopColor="#ffffff" stopOpacity={0.16} />
          </RadialGradient>
        </Defs>

        <G clipPath={`url(#${id}-notch)`}>
          {/* The sleeve. */}
          <Rect x={0} y={0} width={44} height={44} fill="#000000" />
          <G clipPath={`url(#${id}-disc)`}>
            {/* The artwork, turning. */}
            <AnimatedG rotation={rotation} originX={c} originY={c}>
              {track.artwork ? (
                <SvgImage href={{ uri: track.artwork }} x={inset} y={inset} width={disc} height={disc} preserveAspectRatio="xMidYMid slice" />
              ) : (
                <Rect x={inset} y={inset} width={disc} height={disc} fill="#1a1a1a" />
              )}
            </AnimatedG>
            {/* The light on the plastic: still. */}
            {SHEEN_WEDGES.map((w) => (
              <Path key={w.from} d={wedgePath(c, r, w.from, w.to)} fill={w.color} />
            ))}
            <Rect x={inset} y={inset} width={disc} height={disc} fill={`url(#${id}-glare)`} />
          </G>
          {/* The clear hub, and the hole in it. */}
          <Circle cx={c} cy={c} r={hub / 2} fill={`url(#${id}-hub)`} stroke="rgba(255,255,255,0.55)" strokeWidth={1} />
          {/* The disc's own edge. */}
          <Circle cx={c} cy={c} r={r - 0.5} fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth={1} />
        </G>
        {notched ? (
          <>
            <Path d={notchPath(44, 0.5)} fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth={1} />
            {NOTCH_DOTS.map((cx) => (
              <Circle key={cx} cx={cx} cy={39.5} r={1.5} fill="#ffffff" />
            ))}
          </>
        ) : (
          // border border-white/15
          <Rect x={0.5} y={0.5} width={43} height={43} rx={SLEEVE_R} ry={SLEEVE_R} fill="none" stroke="rgba(255,255,255,0.15)" strokeWidth={1} />
        )}
      </Svg>
      {!track.artwork && (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.centre]}>
          <Music size={Math.round(size * 0.3)} color="#ffffff" />
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressed: { transform: [{ scale: 0.9 }] },
  centre: { alignItems: "center", justifyContent: "center" },
});
