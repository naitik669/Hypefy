import { useState } from "react";
import { PanResponder, StyleSheet, View, useWindowDimensions } from "react-native";
import { CommentsView } from "@/comments/CommentsView";
import { SheetModal, type useSheet } from "@/motion/SheetModal";
import { TALK, TALK_TALL } from "@/shots/stage";
import { palette } from "@/theme";

/** Pulled up this far, it goes to its tall height. */
const PULL = 24;

/**
 * A Shot's comments, over the Shot, which goes on playing above them: the
 * web's CommentsSheet as its reel opens it. The page behind is not dimmed,
 * because it is being watched. The Shot owns `sheet`, and shrinks by how far
 * up it has come (shots/stage).
 *
 * Forced by the platform: pulling the grip up jumps to the tall height when
 * you have pulled far enough, where the web's follows the finger, because
 * the panel's height cannot be moved by the native driver.
 */
export function CommentsSheet({
  sheet,
  shotId,
  ownerId,
  onCount,
}: {
  sheet: ReturnType<typeof useSheet>;
  shotId: string;
  ownerId: string;
  onCount: (n: number) => void;
}) {
  const { height } = useWindowDimensions();
  const [tall, setTall] = useState(false);
  if (tall && !sheet.showing) setTall(false);
  const [pull] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => g.dy < -4 && -g.dy > Math.abs(g.dx),
      onPanResponderRelease: (_, g) => {
        if (g.dy < -PULL) setTall(true);
      },
    }),
  );
  return (
    <SheetModal sheet={sheet} dim={0}>
      <View {...sheet.panel} style={[styles.panel, { height: height * (tall ? TALK_TALL : TALK) }]}>
        <CommentsView
          id={shotId}
          owner={ownerId}
          target="shot"
          onCount={onCount}
          sheet={{ onLeave: sheet.dismiss, handle: { ...sheet.handle }, pull: pull.panHandlers }}
        />
      </View>
    </SheetModal>
  );
}

const styles = StyleSheet.create({
  panel: {
    overflow: "hidden",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.elevated,
  },
});
