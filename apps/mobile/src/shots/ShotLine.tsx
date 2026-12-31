import { useEffect, useState } from "react";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { Music2 } from "lucide-react-native";
import { soundTurn } from "@hypefy/core/shot-look";
import type { Track } from "@hypefy/core/track";
import { family, type } from "@/theme";

/**
 * The one line under the name on a Shot: its caption, with the sound's name
 * taking the same place for a moment as the Shot arrives. The web's
 * components/shots/ShotLine.
 */
export function ShotLine({
  caption,
  track,
  active,
  open,
  onOpen,
}: {
  caption: string | null;
  track: Track;
  /** The Shot on screen: arriving is what introduces the sound. */
  active: boolean;
  /** The caption is opened in full. */
  open: boolean;
  onOpen: (open: boolean) => void;
}) {
  const [turn, setTurn] = useState(false);
  const [long, setLong] = useState(false);
  const sound = !caption || (turn && !open);
  /** 1 while the sound has the line. */
  const [show] = useState(() => new Animated.Value(caption ? 0 : 1));

  // The song's id, not the object: a re-render must not play it again.
  useEffect(() => {
    if (!active) return;
    const stop = soundTurn(setTurn);
    return () => {
      stop();
      setTurn(false);
    };
  }, [active, track.id]);
  useEffect(() => {
    Animated.timing(show, { toValue: sound ? 1 : 0, duration: 200, useNativeDriver: true }).start();
  }, [sound, show]);

  return (
    <View style={styles.line}>
      {caption ? (
        <Animated.View
          pointerEvents={sound ? "none" : "auto"}
          style={[!open && styles.row, { opacity: show.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }]}
        >
          {/* Measured at full length, unseen, to know whether one line cuts it short: the web's scrollHeight test. */}
          <Text style={[styles.caption, styles.measure]} onTextLayout={(e) => setLong(e.nativeEvent.lines.length > 1)} aria-hidden>
            {caption}
          </Text>
          <Text style={[styles.caption, !open && styles.cut]} numberOfLines={open ? undefined : 1}>
            {caption}
          </Text>
          {(long || open) && (
            <Pressable accessibilityRole="button" hitSlop={{ top: 12, bottom: 12, right: 8 }} onPress={() => onOpen(!open)}>
              <Text style={styles.more}>{open ? "less" : "more"}</Text>
            </Pressable>
          )}
        </Animated.View>
      ) : null}
      <Animated.View pointerEvents={sound ? "auto" : "none"} style={[styles.sound, { opacity: show }]}>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={`Sound: ${track.title}${track.artist ? ` by ${track.artist}` : ""}`}
          accessibilityElementsHidden={!sound}
          importantForAccessibility={sound ? "auto" : "no-hide-descendants"}
          hitSlop={{ top: 12, bottom: 12 }}
          onPress={() => router.push({ pathname: "/sound/[trackId]", params: { trackId: track.id } })}
          style={styles.soundRow}
        >
          <Music2 size={15} strokeWidth={2.4} color="#ffffff" />
          <Text numberOfLines={1} style={styles.title}>
            {track.title}
            {track.artist ? <Text style={styles.artist}> · {track.artist}</Text> : null}
          </Text>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const SHADOW = { textShadowColor: "rgba(0, 0, 0, 0.5)", textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2 };
const styles = StyleSheet.create({
  // min-h-5 leading-5
  line: { minHeight: 20 },
  row: { flexDirection: "row", alignItems: "baseline", gap: 6 },
  caption: { color: "#ffffff", fontFamily: family.medium, fontSize: type.sm, lineHeight: 20, ...SHADOW },
  cut: { flexShrink: 1 },
  measure: { position: "absolute", left: 0, right: 0, opacity: 0 },
  more: { color: "rgba(255, 255, 255, 0.8)", fontFamily: family.bold, fontSize: type.sm, lineHeight: 20 },
  sound: { position: "absolute", left: 0, right: 0, top: 0, height: 20 },
  soundRow: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", maxWidth: "100%" },
  title: { flexShrink: 1, color: "#ffffff", fontFamily: family.bold, fontSize: type.sm, lineHeight: 20, ...SHADOW },
  artist: { color: "rgba(255, 255, 255, 0.8)", fontFamily: family.medium },
});
