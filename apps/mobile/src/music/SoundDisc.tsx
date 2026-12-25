import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Image, Pressable, StyleSheet, View } from "react-native";
import Svg, { Circle, ClipPath, Defs, G, LinearGradient, Path, RadialGradient, Rect, Stop } from "react-native-svg";
import { Music } from "lucide-react-native";
import { notchPath, NOTCH_DOTS } from "@hypefy/core/sound-disc";
import type { Track } from "@hypefy/core/track";
import { discGeometry, notchSlices, restOfTurn, SPIN_MS, type Slice } from "@/music/disc";
import { palette } from "@/theme";

/**
 * What a Shot sounds like: the web's SoundBox, the CD on its black sleeve.
 * On the reel's rail the sleeve is notched and opens the Shot's sound card
 * (shots/SoundCard); on that card it is plain and opens the sound's page.
 *
 * Three layers, as on the web: the sleeve; the artwork, printed edge to edge
 * and turning with the Shot (not with the song: a Shot on its own audio has
 * no song playing); and the light on the plastic, which stays still over it.
 * That stillness is what makes it read as a disc and not a spinning picture.
 *
 * Forced by the platform, and so different here:
 *  - **The turning artwork is up to three clipped views** (disc.ts
 *    notchSlices), because React Native cannot clip a view to the notch's
 *    path. They share one turn, so they read as one disc; the notch's two
 *    small inner corners are sleeve rather than artwork.
 *  - **The sheen is a picture** of the web's own conic gradient
 *    (assets/shots/disc-sheen.png, drawn from SoundBox's CSS), which
 *    neither React Native nor SVG can paint. It is laid over the art
 *    rather than screened into it.
 */

// eslint-disable-next-line @typescript-eslint/no-require-imports
const SHEEN = require("../../assets/shots/disc-sheen.png") as number;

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
   * plain rounded sleeve the web draws everywhere else.
   */
  notched?: boolean;
}) {
  const { radius, inset, hub, disc } = discGeometry(size);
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
    let live = true;
    turn.stopAnimation((v) => {
      if (!live) return;
      const rest = restOfTurn(v);
      turn.setValue(rest.from);
      Animated.timing(turn, { toValue: 1, duration: rest.ms, easing: Easing.linear, useNativeDriver: true }).start(({ finished }) => {
        if (!finished || !live) return;
        turn.setValue(0);
        Animated.loop(Animated.timing(turn, { toValue: 1, duration: SPIN_MS, easing: Easing.linear, useNativeDriver: true })).start();
      });
    });
    return () => {
      live = false;
      turn.stopAnimation();
    };
  }, [spinning, still, turn]);

  const rotate = turn.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] });
  const name = `Sound: ${track.title}${track.artist ? ` by ${track.artist}` : ""}`;
  const slices: Slice[] = notched ? notchSlices(size) : [{ left: 0, top: 0, width: size, height: size }];
  const c = size / 2;
  const r = disc / 2;
  // ids are looked up inside their own SVG, and there is one disc per SVG.
  const id = "sd";

  return (
    <Pressable
      accessibilityRole={notched ? "button" : "link"}
      accessibilityLabel={notched ? `${name}. More options` : name}
      accessibilityState={notched ? { expanded: !!expanded } : undefined}
      onPress={onPress}
      style={({ pressed }) => [{ width: size, height: size }, pressed && styles.pressed]}
    >
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {/* drop-shadow-[0_2px_8px_rgba(0,0,0,0.55)]; the plain sleeve's is 0_2px_10px. */}
        <View style={[StyleSheet.absoluteFill, { borderRadius: notched ? size / 4 : radius }, notched ? styles.notchedShadow : styles.plainShadow]} />

        {/* The sleeve. */}
        {notched ? (
          <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
            <Path d={notchPath(size)} fill="#000000" />
          </Svg>
        ) : (
          <View style={[StyleSheet.absoluteFill, { borderRadius: radius, backgroundColor: "#000000" }]} />
        )}

        {/* The artwork, turning. */}
        {slices.map((s) => (
          <View key={`${s.left}-${s.top}`} style={[styles.slice, s]}>
            <Animated.View
              style={[
                styles.art,
                { left: inset - s.left, top: inset - s.top, width: disc, height: disc, borderRadius: r, transform: [{ rotate }] },
              ]}
            >
              {track.artwork ? (
                <Image source={{ uri: track.artwork }} style={{ width: disc, height: disc, borderRadius: r }} resizeMode="cover" alt="" />
              ) : (
                <Music size={Math.round(size * 0.3)} color="#ffffff" />
              )}
            </Animated.View>
          </View>
        ))}

        {/* The light on the plastic: still. The sheen is sliced like the art, or it would sit over the notch. */}
        {slices.map((s) => (
          <View key={`light-${s.left}-${s.top}`} style={[styles.slice, s]}>
            <Image source={SHEEN} style={[styles.sheen, { left: inset - s.left, top: inset - s.top, width: disc, height: disc }]} alt="" />
          </View>
        ))}
        <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
          <Defs>
            <ClipPath id={`${id}-notch`}>
              {notched ? <Path d={notchPath(size)} /> : <Rect x={0} y={0} width={size} height={size} />}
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
            <Circle cx={c} cy={c} r={r} fill={`url(#${id}-glare)`} />
            {/* The clear hub, and the hole in it. */}
            <Circle cx={c} cy={c} r={hub / 2} fill={`url(#${id}-hub)`} />
            <Circle cx={c} cy={c} r={hub / 2 - 0.5} fill="none" stroke="#ffffff" strokeOpacity={0.55} strokeWidth={1} />
            {/* The disc's own edge. */}
            <Circle cx={c} cy={c} r={r - 0.5} fill="none" stroke="#ffffff" strokeOpacity={0.55} strokeWidth={1} />
          </G>
          {notched ? (
            <>
              <Path d={notchPath(size, 0.5)} fill="none" stroke="#ffffff" strokeOpacity={0.18} strokeWidth={size / 44} />
              {NOTCH_DOTS.map((cx) => (
                <Circle key={cx} cx={(cx * size) / 44} cy={(39.5 * size) / 44} r={(1.5 * size) / 44} fill="#ffffff" />
              ))}
            </>
          ) : (
            // border border-white/15
            <Rect x={0.5} y={0.5} width={size - 1} height={size - 1} rx={radius - 0.5} ry={radius - 0.5} fill="none" stroke="#ffffff" strokeOpacity={0.15} strokeWidth={1} />
          )}
        </Svg>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressed: { transform: [{ scale: 0.9 }] },
  notchedShadow: { boxShadow: "0 2px 8px rgba(0, 0, 0, 0.55)" },
  plainShadow: { boxShadow: "0 2px 10px rgba(0, 0, 0, 0.55)" },
  slice: { position: "absolute", overflow: "hidden" },
  art: { position: "absolute", overflow: "hidden", alignItems: "center", justifyContent: "center", backgroundColor: palette.elevated },
  sheen: { position: "absolute" },
});
