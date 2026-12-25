import { useEffect, useState } from "react";
import { Animated, Easing, PanResponder, StyleSheet, Text, View } from "react-native";
import type { VideoPlayer } from "expo-video";
import { reelProgress } from "@/shots/load";
import { clockLine, lineAhead, seekAt } from "@/shots/reel-play";
import { palette, family } from "@/theme";

/**
 * The playback line at the foot of a Shot, and how you move through it: the
 * web's 3px accent line on white/15 with a 28px strip over it for the thumb.
 * Held, the line grows to 9px, the time appears above it and the clip stops,
 * then carries on if it was playing.
 *
 * The player is read four times a second and the line glides to where it
 * will be at the next read, on the native driver. The web repaints it every
 * frame; that here would be a frame loop on the JS thread for a 3px line.
 */

export const READ_MS = 250;
const LINE = 3;

export function ReelLine({
  player,
  active,
  running,
  start,
  end,
  width,
  onHold,
}: {
  player: VideoPlayer;
  active: boolean;
  /** Playing: the line glides. Paused, it only sits where the clip is. */
  running: boolean;
  start: number;
  /** The trim's end, or null for the file's. */
  end: number | null;
  width: number;
  /** A finger is on it: the reel holds the clip still. */
  onHold: (held: boolean) => void;
}) {
  const [at] = useState(() => new Animated.Value(0));
  const [held, setHeld] = useState(false);
  const [time, setTime] = useState("");

  useEffect(() => {
    if (!active || held) return;
    const read = () => {
      const to = end ?? player.duration;
      const p = reelProgress(player.currentTime, start, to);
      at.setValue(p);
      if (running) Animated.timing(at, { toValue: lineAhead(p, READ_MS, start, to), duration: READ_MS, easing: Easing.linear, useNativeDriver: true }).start();
    };
    read();
    const timer = setInterval(read, READ_MS);
    return () => {
      clearInterval(timer);
      at.stopAnimation();
    };
  }, [active, held, running, player, start, end, at]);

  const move = (x: number) => {
    const to = end ?? player.duration;
    const next = seekAt(x, width, start, to);
    if (!next) return;
    at.setValue(next.p);
    setTime(clockLine(next.p, to - start));
    seek(player, next.time);
  };
  const letGo = () => {
    setHeld(false);
    onHold(false);
  };
  const pan = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    // The strip keeps the touch: the reel must not turn under a scrub.
    onPanResponderTerminationRequest: () => false,
    onShouldBlockNativeResponder: () => true,
    onPanResponderGrant: (e) => {
      setHeld(true);
      onHold(true);
      move(e.nativeEvent.pageX);
    },
    onPanResponderMove: (_, g) => move(g.moveX),
    onPanResponderRelease: letGo,
    onPanResponderTerminate: letGo,
  });

  const height = held ? LINE * 3 : LINE;
  return (
    <View style={styles.strip} {...pan.panHandlers}>
      {held && (
        <View pointerEvents="none" style={styles.timeRow}>
          <Text style={styles.time}>{time}</Text>
        </View>
      )}
      <View pointerEvents="none" style={[styles.track, { height }, held && styles.trackHeld]}>
        {/* Full width, slid in from the left, so the moving end keeps its round cap. */}
        <Animated.View style={[styles.fill, { transform: [{ translateX: at.interpolate({ inputRange: [0, 1], outputRange: [-width, 0] }) }] }]} />
      </View>
    </View>
  );
}

/** A seek, outside the component: the compiler forbids writing to a hook's value. */
function seek(player: VideoPlayer, t: number) {
  player.currentTime = t;
}

const styles = StyleSheet.create({
  // h-7, bottom-aligned on the line; z-30
  strip: { position: "absolute", left: 0, right: 0, bottom: 0, height: 28, zIndex: 30 },
  track: { position: "absolute", left: 0, right: 0, bottom: 0, borderRadius: 999, overflow: "hidden", backgroundColor: "rgba(255, 255, 255, 0.15)" },
  trackHeld: { backgroundColor: "rgba(255, 255, 255, 0.3)" },
  fill: { width: "100%", height: "100%", borderRadius: 999, backgroundColor: palette.accent },
  // bottom-5 left-1/2 rounded-full bg-black/80 px-2.5 py-1 text-[11px] font-bold
  timeRow: { position: "absolute", left: 0, right: 0, bottom: 20, alignItems: "center" },
  time: {
    overflow: "hidden",
    borderRadius: 999,
    backgroundColor: "rgba(0, 0, 0, 0.8)",
    paddingHorizontal: 10,
    paddingVertical: 4,
    color: "#ffffff",
    fontFamily: family.bold,
    fontSize: 11,
    fontVariant: ["tabular-nums"],
  },
});
