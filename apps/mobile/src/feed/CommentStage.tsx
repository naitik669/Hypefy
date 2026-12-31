import { Animated, StyleSheet, Text, View } from "react-native";
import {
  STAGE_CARD,
  STAGE_CARD_PAD,
  STAGE_CARD_PHOTO,
  STAGE_CARD_PHOTO_RADIUS,
  STAGE_CARD_RADIUS,
  STAGE_HANDOVER,
  stageFrames,
} from "@hypefy/core/comment-stage";
import { Avatar } from "@/avatar";
import { family, palette, type as type_ } from "@/theme";

/**
 * The post, above the comments it opened: the web's CommentStage.
 *
 * His notes 3 and 7. The numbers are shared (@hypefy/core/comment-stage), so
 * the post stands in the same place on both clients; what differs is what
 * drives them. The website reads the sheet's own drag through two CSS custom
 * properties; here one Animated.Value does it, `t`, which is 1 while the
 * sheet rests and 0 when it has gone to its tall height.
 *
 * 31 Dec: the post used to travel into a thumbnail drawn OVER the sheet,
 * which at full height sat on the sheet's title and on the first comment.
 * It now fades where it stands, and StageCard below — a real part of the
 * sheet, which the sheet lays out — takes over.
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
  const { standing } = stageFrames(width, height, !!post.thumb);
  /** Out as the sheet rises, in as it comes back: it never meets the card. */
  const fadeOut = t.interpolate({
    inputRange: [0, STAGE_HANDOVER, STAGE_HANDOVER * 2, 1],
    outputRange: [0, 0, 1, 1],
    extrapolate: "clamp",
  });

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {/* The name over the post while the sheet rests. */}
      <Animated.View style={[styles.name, { opacity: fadeOut }]}>
        <Avatar name={post.name} hue={post.avatarHue ?? 280} src={post.avatarSrc} size={34} />
        <Text style={styles.big}>{post.name}</Text>
      </Animated.View>

      {/* The post itself: its photo, or its words when it has none. Its
          height is the room between it and the resting sheet. */}
      {post.thumb ? (
        <Animated.Image
          source={{ uri: post.thumb }}
          style={[
            styles.photo,
            {
              left: standing.left,
              top: standing.top,
              width: standing.width,
              height: standing.height,
              borderRadius: standing.radius,
              opacity: fadeOut,
            },
          ]}
        />
      ) : (
        <Animated.View style={[styles.words, { top: standing.top, opacity: fadeOut }]}>
          <Text numberOfLines={12} style={styles.caption}>
            {post.caption}
          </Text>
        </Animated.View>
      )}
    </View>
  );
}

/**
 * The same post as a card at the top of the sheet, which the sheet lays out.
 *
 * Its height is what makes the room for it, so it grows with the pull rather
 * than appearing over what is already there.
 */
export function StageCard({ post, t }: { post: StagePost; t: Animated.Value }) {
  const grown = t.interpolate({ inputRange: [0, 1], outputRange: [1, 0], extrapolate: "clamp" });
  const fadeIn = t.interpolate({ inputRange: [0, STAGE_HANDOVER, 1], outputRange: [1, 0, 0], extrapolate: "clamp" });
  return (
    <Animated.View
      style={[
        styles.cardRoom,
        { height: Animated.multiply(grown, STAGE_CARD), opacity: fadeIn },
      ]}
    >
      <View style={styles.card}>
        {post.thumb ? (
          <Animated.Image source={{ uri: post.thumb }} style={styles.cardPhoto} />
        ) : (
          <Avatar name={post.name} hue={post.avatarHue ?? 280} src={post.avatarSrc} size={44} />
        )}
        <View style={styles.cardWords}>
          <Text numberOfLines={1} style={styles.cardName}>
            {post.name}
          </Text>
          {post.caption ? (
            <Text numberOfLines={2} style={styles.cardCaption}>
              {post.caption}
            </Text>
          ) : null}
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  name: { position: "absolute", left: 16, top: 14, flexDirection: "row", alignItems: "center", gap: 10 },
  big: { color: "#fff", fontSize: 14, fontWeight: "700" },
  photo: { position: "absolute", resizeMode: "cover" },
  words: { position: "absolute", left: 16, right: 16 },
  caption: { color: "rgba(255, 255, 255, 0.9)", fontSize: 17, lineHeight: 26 },
  cardRoom: { overflow: "hidden", paddingHorizontal: 12 },
  card: {
    flexDirection: "row",
    gap: 12,
    height: STAGE_CARD - 8,
    borderRadius: STAGE_CARD_RADIUS,
    padding: STAGE_CARD_PAD,
    backgroundColor: palette.surface,
  },
  cardPhoto: {
    width: STAGE_CARD_PHOTO,
    height: STAGE_CARD_PHOTO,
    borderRadius: STAGE_CARD_PHOTO_RADIUS,
    resizeMode: "cover",
  },
  cardWords: { flex: 1, minWidth: 0, paddingTop: 2 },
  cardName: { color: palette.foreground, fontFamily: family.bold, fontSize: type_.base },
  cardCaption: { color: palette.muted, fontFamily: family.normal, fontSize: type_.sm, marginTop: 4 },
});
