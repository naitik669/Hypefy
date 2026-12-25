import { useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Easing, Modal, Pressable, StyleSheet, Text, View, useWindowDimensions, type GestureResponderEvent } from "react-native";
import { Image } from "expo-image";
import * as Haptics from "expo-haptics";
import { useVideoPlayer, VideoView } from "expo-video";
import { Bookmark, Volume2, VolumeX } from "lucide-react-native";
import { formatCount } from "@hypefy/core/format";
import type { HypeState } from "@hypefy/core/hype";
import { CommentIcon, HypeIcon, RehypeIcon, ShareIcon } from "@/glyphs";
import { Pulse } from "@/motion/Pulse";
import { family, palette, type } from "@/theme";
import { ARM_MS, peekBox, type PeekKind } from "./peek";

/**
 * Hold a post or a Shot to lift it out of wherever it is: the web's
 * PostPeek. The thing itself, whole, and the five things you can do with
 * it spread under it. It stays once opened; a tap outside or Back closes it.
 *
 * Different from the web, and why:
 * - Comments are a screen of their own here, which a Modal would cover, so
 *   the peek closes as they open.
 * - No particles or cracking star, as on the feed card (feed/FeedCard.tsx),
 *   and holding Share does not fan out people, which the phone has nowhere yet.
 */
export function PostPeek({
  kind,
  image,
  video,
  ratio,
  caption,
  hype,
  onHype,
  commentCount,
  onComment,
  onShare,
  rehyped,
  rehypeCount,
  onRehype,
  saved,
  onSave,
  onClose,
  children,
}: {
  kind: PeekKind;
  image: string | null;
  video?: string | null;
  ratio: number | null | undefined;
  caption?: string | null;
  hype: HypeState;
  onHype: () => void;
  commentCount: number;
  onComment: () => void;
  onShare: () => void;
  rehyped: boolean;
  rehypeCount: number;
  onRehype: () => void;
  saved: boolean;
  onSave: () => void;
  onClose: () => void;
  /** Drawn over the peek: the share sheet, a notice. */
  children?: ReactNode;
}) {
  const box = peekBox(ratio, useWindowDimensions());
  const [entrance] = useState(() => new Animated.Value(0));
  const [star] = useState(() => new Animated.Value(0));
  const armedAt = useRef<number | null>(null);
  const lastTap = useRef({ at: 0, x: 0, y: 0 });

  useEffect(() => {
    armedAt.current = Date.now() + ARM_MS;
    const move = Animated.timing(entrance, { toValue: 1, duration: 200, easing: Easing.bezier(0.16, 1, 0.3, 1), useNativeDriver: true });
    move.start();
    return () => move.stop();
  }, [entrance]);

  /** Double-tap hypes and never takes a hype back, as on the web. */
  function tapped(e: GestureResponderEvent) {
    const { pageX: x, pageY: y } = e.nativeEvent;
    const now = Date.now();
    const last = lastTap.current;
    if (now - last.at >= 300 || Math.hypot(x - last.x, y - last.y) >= 40) {
      lastTap.current = { at: now, x, y };
      return;
    }
    lastTap.current = { at: 0, x: 0, y: 0 };
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    star.setValue(0);
    Animated.sequence([
      Animated.spring(star, { toValue: 1, useNativeDriver: true, speed: 24, bounciness: 14 }),
      Animated.timing(star, { toValue: 0, delay: 250, duration: 200, useNativeDriver: true }),
    ]).start();
    if (!hype.hyped) onHype();
  }

  return (
    <Modal
      visible
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      animationType="none"
      onRequestClose={onClose}
      accessibilityLabel={kind === "shot" ? "Shot preview" : "Post preview"}
    >
      <Animated.View style={[styles.dim, { opacity: entrance }]} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close"
        style={StyleSheet.absoluteFill}
        onPress={() => {
          if (armedAt.current !== null && Date.now() >= armedAt.current) onClose();
        }}
      />
      <View style={styles.centre} pointerEvents="box-none">
        <Animated.View
          style={{
            width: box.width,
            gap: 12,
            opacity: entrance,
            transform: [{ scale: entrance.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) }],
          }}
        >
          <Pressable accessible={false} onPress={tapped} style={[styles.media, { height: box.height }]}>
            {image && <Image source={{ uri: image }} alt={caption ?? (kind === "shot" ? "Shot" : "Post")} contentFit="cover" style={StyleSheet.absoluteFill} />}
            {video && <Clip url={video} />}
            <Animated.View pointerEvents="none" style={[styles.star, { opacity: star, transform: [{ scale: star }] }]}>
              <HypeIcon size={96} color={palette.hype} fill={palette.hype} />
            </Animated.View>
          </Pressable>

          <View style={styles.row}>
            <Action label={hype.hyped ? "Remove hype" : "Hype"} count={hype.count} tint={hype.hyped ? palette.hype : null} onPress={onHype}>
              <HypeIcon size={24} color={hype.hyped ? palette.hype : "#ffffff"} fill={hype.hyped ? palette.hype : "none"} />
            </Action>
            <Action label="Comments" count={commentCount} onPress={onComment}>
              <CommentIcon size={23} color="#ffffff" strokeWidth={2.2} />
            </Action>
            <Action label="Share" onPress={onShare}>
              <ShareIcon size={22} color="#ffffff" />
            </Action>
            <Action label={rehyped ? "Rehyped. Tap to undo" : "Rehype"} count={rehypeCount} tint={rehyped ? palette.accent : null} onPress={onRehype}>
              <RehypeIcon size={24} active={rehyped} color="#ffffff" />
            </Action>
            <Action label={saved ? "Remove from Library" : "Save"} onPress={onSave}>
              <Pulse on={saved} as="fill">
                <Bookmark size={22} strokeWidth={2.2} color={saved ? palette.accent : "#ffffff"} fill={saved ? palette.accent : "none"} />
              </Pulse>
            </Action>
          </View>
        </Animated.View>
      </View>
      {children}
    </Modal>
  );
}

/** A Shot plays, silent until you ask: the card behind may be the same clip. */
function Clip({ url }: { url: string }) {
  const [muted, setMuted] = useState(true);
  const player = useVideoPlayer(url, (p) => {
    p.loop = true;
    p.muted = true;
    p.play();
  });
  return (
    <>
      <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} pointerEvents="none" />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={muted ? "Unmute" : "Mute"}
        onPress={() => {
          silence(player, !muted);
          setMuted(!muted);
        }}
        style={({ pressed }) => [styles.mute, pressed && styles.pressed]}
      >
        {muted ? <VolumeX size={17} strokeWidth={2.2} color="#fff" /> : <Volume2 size={17} strokeWidth={2.2} color="#fff" />}
      </Pressable>
    </>
  );
}

/** Outside the component: the compiler forbids writing to a hook's value. */
function silence(player: { muted: boolean }, muted: boolean) {
  player.muted = muted;
}

function Action({ label, count, tint, onPress, children }: { label: string; count?: number; tint?: string | null; onPress: () => void; children: ReactNode }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!tint }}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [styles.action, pressed && styles.pressed]}
    >
      {children}
      {!!count && <Text style={[styles.count, tint ? { color: tint } : null]}>{formatCount(count)}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  dim: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(0,0,0,0.72)" },
  centre: { flex: 1, alignItems: "center", justifyContent: "center", padding: 12 },
  media: { width: "100%", borderRadius: 20, overflow: "hidden", backgroundColor: "#000" },
  star: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
  // right-2.5 top-2.5 h-9 w-9 rounded-full bg-black/55
  mute: { position: "absolute", right: 10, top: 10, width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.55)" },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 10 },
  action: { flexDirection: "row", alignItems: "center", gap: 6 },
  // White whatever the theme: it sits on the dimmed screen.
  count: { color: "#ffffff", fontFamily: family.bold, fontSize: type.sm, fontVariant: ["tabular-nums"] },
  pressed: { transform: [{ scale: 0.9 }] },
});
