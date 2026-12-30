import { Animated, Image, StyleSheet, Text, View } from "react-native";
import { STAGE_BAND, STAGE_HANDOVER, STAGE_THUMB, STAGE_THUMB_X, STAGE_THUMB_Y, stageFrames } from "@hypefy/core/comment-stage";
import { Avatar } from "@/avatar";
import { palette } from "@/theme";

/**
 * The post, above the comments it opened: the web's CommentStage.
 *
 * His notes 3 and 7. The numbers are shared (@hypefy/core/comment-stage), so
 * the post stands in the same place on both clients; what differs is what
 * drives them. The website reads the sheet's own drag through two CSS custom
 * properties; here one Animated.Value does it, `t`, which is 1 while the
 * sheet rests and 0 when it has gone to its tall height.
 *
 * Forced by the platform: a panel's HEIGHT cannot be moved by the native
 * driver, so the phone's sheets snap between two heights (motion/SheetModal)
 * rather than following the finger. The post therefore shrinks over that
 * snap, on a timing, where the website's shrinks under the finger. Driving
 * it from JavaScript every frame of a real drag is the stutter
 * BottomSheet and SheetModal both exist to avoid.
 */
export type StagePost = {
  /** The photo on screen when the comments were opened; null for words only. */
  thumb: string | null;
  name: string;
  caption: string | null;
  avatarHue: number | null;
  avatarSrc: string | null;
};

export function CommentStage({
  post,
  t,
  width,
  height,
}: {
  post: StagePost;
  /** 1 resting, 0 pulled all the way up. */
  t: Animated.Value;
  width: number;
  height: number;
}) {
  const { restTop, tallTop, standing, thumbnail } = stageFrames(width, height, !!post.thumb);
  const between = (from: number, to: number) =>
    t.interpolate({ inputRange: [0, 1], outputRange: [from, to], extrapolate: "clamp" });
  /** In as the sheet rises, out as it comes back: the two never overlap. */
  const fadeIn = t.interpolate({ inputRange: [0, STAGE_HANDOVER, 1], outputRange: [1, 0, 0], extrapolate: "clamp" });
  const fadeOut = t.interpolate({
    inputRange: [0, STAGE_HANDOVER, STAGE_HANDOVER * 2, 1],
    outputRange: [0, 0, 1, 1],
    extrapolate: "clamp",
  });
  // From the thumbnail it sits in to the post standing above the sheet. Its
  // standing height is the room between it and the resting sheet, which is
  // what the design's 330 is on the screen it was drawn on (core/stageFrames).
  const photo = {
    left: between(thumbnail.left, standing.left),
    top: between(thumbnail.top, standing.top),
    width: between(thumbnail.width, standing.width),
    height: between(thumbnail.height, standing.height),
    borderRadius: between(thumbnail.radius, standing.radius),
  };

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {/* The band the post ends up on: a dark wash of the photo itself. */}
      <Animated.View style={[styles.band, { top: between(tallTop, restTop), opacity: fadeIn }]}>
        {post.thumb && <Image source={{ uri: post.thumb }} style={styles.wash} blurRadius={24} />}
        <View style={styles.dark} />
      </Animated.View>

      {/* The name over the post while the sheet rests. */}
      <Animated.View style={[styles.name, { opacity: fadeOut }]}>
        <Avatar name={post.name} hue={post.avatarHue ?? 280} src={post.avatarSrc} size={34} />
        <Text style={styles.big}>{post.name}</Text>
      </Animated.View>

      {/* The post itself: its photo, or its words when it has none. */}
      {post.thumb ? (
        <Animated.Image source={{ uri: post.thumb }} style={[styles.photo, photo]} />
      ) : (
        <Animated.View style={[styles.words, { top: standing.top, opacity: fadeOut }]}>
          <Text numberOfLines={12} style={styles.caption}>
            {post.caption}
          </Text>
        </Animated.View>
      )}

      {/* Who said it and what they said, beside the thumbnail. */}
      <Animated.View
        style={[styles.line, { top: between(tallTop + STAGE_THUMB_Y, restTop + STAGE_THUMB_Y), opacity: fadeIn }]}
      >
        <Text numberOfLines={1} style={styles.lineName}>
          {post.name}
        </Text>
        {post.caption ? (
          <Text numberOfLines={2} style={styles.lineWords}>
            {post.caption}
          </Text>
        ) : null}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  band: { position: "absolute", left: 0, right: 0, height: STAGE_BAND, overflow: "hidden" },
  wash: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, transform: [{ scale: 1.5 }] },
  dark: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: "rgba(0, 0, 0, 0.7)" },
  name: { position: "absolute", left: 16, top: 14, flexDirection: "row", alignItems: "center", gap: 10 },
  big: { color: "#fff", fontSize: 14, fontWeight: "700" },
  photo: { position: "absolute", resizeMode: "cover" },
  words: { position: "absolute", left: 16, right: 16 },
  caption: { color: "rgba(255, 255, 255, 0.9)", fontSize: 17, lineHeight: 26 },
  line: {
    position: "absolute",
    left: STAGE_THUMB_X + STAGE_THUMB + 12,
    right: 16,
    height: STAGE_THUMB,
    justifyContent: "center",
  },
  lineName: { color: palette.foreground, fontSize: 14, fontWeight: "700" },
  lineWords: { color: palette.muted, fontSize: 13 },
});
