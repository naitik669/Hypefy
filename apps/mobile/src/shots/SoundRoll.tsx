import { useEffect, useState } from "react";
import { Animated, Easing, StyleSheet, Text, View } from "react-native";
import type { Track } from "@hypefy/core/track";
import { SoundDisc } from "@/music/SoundDisc";
import { ROLL, rollCue } from "@/shots/sound-roll";
import { family } from "@/theme";

/**
 * The disc at the foot of the reel's rail, and the sound's name unrolling
 * out from behind it: the web's ShotSound. The name comes out once when the
 * Shot arrives, holds, and rolls back; a pause does not play it again.
 *
 * It sits over the disc's own box and under the disc, so the rail never
 * changes width and the ground looks tucked in behind the case.
 *
 * Forced by the platform: the ground is the web's bg-black/55 without its
 * backdrop blur, which Android cannot draw over a playing video.
 */

const EASE = Easing.bezier(0.22, 1, 0.36, 1);

export function SoundRoll({
  track,
  playing,
  active,
  onPress,
  expanded,
}: {
  track: Track;
  /** The Shot is running. The disc turns with it, not with the song. */
  playing: boolean;
  /** This is the Shot being looked at: the cue to introduce the sound. */
  active: boolean;
  onPress: () => void;
  expanded?: boolean;
}) {
  const [ground] = useState(() => new Animated.Value(0));
  const [words] = useState(() => new Animated.Value(0));
  const [slide] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (!active) return;
    const roll = (open: boolean) => {
      const toValue = open ? 1 : 0;
      const delay = open ? ROLL.wordsDelay : 0;
      Animated.parallel([
        Animated.timing(ground, { toValue, duration: ROLL.ground, easing: EASE, useNativeDriver: true }),
        Animated.timing(words, { toValue, delay, duration: ROLL.fade, easing: Easing.ease, useNativeDriver: true }),
        Animated.timing(slide, { toValue, delay, duration: ROLL.slide, easing: EASE, useNativeDriver: true }),
      ]).start();
    };
    const stop = rollCue(roll);
    return () => {
      stop();
      for (const v of [ground, words, slide]) {
        v.stopAnimation();
        v.setValue(0);
      }
    };
    // The song's id, not the object: a re-render must not play it again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, track.id, ground, words, slide]);

  return (
    <View>
      <View pointerEvents="none" style={styles.room}>
        <View style={styles.pill}>
          <Animated.View style={[styles.ground, { transform: [{ scaleX: ground }] }]} />
          <Animated.View
            style={{ flexShrink: 1, opacity: words, transform: [{ translateX: slide.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] }}
          >
            <Text numberOfLines={1} style={styles.title}>
              {track.title}
              {track.artist ? <Text style={styles.artist}> · {track.artist}</Text> : null}
            </Text>
          </Animated.View>
        </View>
      </View>
      <SoundDisc track={track} spinning={playing} onPress={onPress} expanded={expanded} />
    </View>
  );
}

const styles = StyleSheet.create({
  // absolute right-0 top-1/2 -translate-y-1/2. The room is the pill's
  // widest, because an absolute child here is measured against the 44px rail.
  room: { position: "absolute", right: 0, top: 6, width: 216, height: 32, flexDirection: "row", justifyContent: "flex-end" },
  // h-8 max-w-[216px] pl-3 pr-12
  pill: { height: 32, maxWidth: 216, flexDirection: "row", alignItems: "center", paddingLeft: 12, paddingRight: 48 },
  // rounded-[11px] border border-white/20 bg-black/55
  ground: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.2)",
    backgroundColor: "rgba(0,0,0,0.55)",
    transformOrigin: "right center",
  },
  title: { color: "#ffffff", fontFamily: family.semibold, fontSize: 11 },
  artist: { color: "rgba(255,255,255,0.7)", fontFamily: family.normal, fontSize: 11 },
});
