import { useEffect, useState } from "react";
import { Animated, Easing, PanResponder, StyleSheet, View, useWindowDimensions } from "react-native";
import { STAGE_FULL, STAGE_REST_PHOTO, STAGE_REST_WORDS } from "@hypefy/core/comment-stage";
import { CommentsView } from "@/comments/CommentsView";
import { CommentStage, StageCard, type StagePost } from "@/feed/CommentStage";
import { SheetModal, type useSheet } from "@/motion/SheetModal";
import { useReducedMotion } from "@/motion/reduce";
import { palette } from "@/theme";

/** Pulled up this far, it goes to its tall height (shots/CommentsSheet). */
const PULL = 24;
/** How long the post takes to shrink into the sheet, or to stand up again. */
const SHIFT_MS = 260;

/**
 * A post's comments, with the post standing above them (his notes 3 and 7).
 *
 * The website's CommentsSheet with its CommentStage. The sheet rests low
 * enough to leave the post room — more for a photo than for words alone —
 * and pulling it up hands the post over to a card at the top of the sheet
 * rather than hiding it, so what is being talked about is never off the
 * screen and never on top of the comments either.
 *
 * Forced by the platform: the sheet has TWO heights and snaps between them
 * on a pull, where the website's follows the finger, because a panel's
 * height cannot be moved by the native driver. The reason is written out in
 * feed/CommentStage.tsx, which is what shrinks with it.
 */
export function PostCommentsSheet({
  sheet,
  post,
  stage,
  owner,
  onCount,
  target = "post",
}: {
  sheet: ReturnType<typeof useSheet>;
  post: string;
  stage: StagePost;
  owner: string;
  onCount: (n: number) => void;
  /** A Shot in the feed opens the same sheet, with its poster on the stage. */
  target?: "post" | "shot";
}) {
  const { height, width } = useWindowDimensions();
  const reduce = useReducedMotion();
  const [tall, setTall] = useState(false);
  if (tall && !sheet.showing) setTall(false);
  const rest = stage.thumb ? STAGE_REST_PHOTO : STAGE_REST_WORDS;
  /** 1 while it rests, 0 at the tall height: what the post is drawn from. */
  const [t] = useState(() => new Animated.Value(1));
  useEffect(() => {
    const to = tall ? 0 : 1;
    if (reduce) {
      t.setValue(to);
      return;
    }
    Animated.timing(t, { toValue: to, duration: SHIFT_MS, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [tall, reduce, t]);
  const [pull] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => g.dy < -4 && -g.dy > Math.abs(g.dx),
      onPanResponderRelease: (_, g) => {
        if (g.dy < -PULL) setTall(true);
      },
    }),
  );
  const panel = t.interpolate({
    inputRange: [0, 1],
    outputRange: [height * STAGE_FULL, height * rest],
    extrapolate: "clamp",
  });
  return (
    <SheetModal sheet={sheet} dim={0.6}>
      <CommentStage post={stage} t={t} width={width} height={height} />
      <Animated.View {...sheet.panel} style={[styles.panel, { height: panel }]}>
        <View style={styles.fill}>
          <CommentsView
            id={post}
            owner={owner}
            target={target}
            onCount={onCount}
            pinned={<StageCard post={stage} t={t} />}
            sheet={{ onLeave: sheet.dismiss, handle: { ...sheet.handle }, pull: pull.panHandlers }}
          />
        </View>
      </Animated.View>
    </SheetModal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  panel: {
    overflow: "hidden",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.elevated,
  },
});
