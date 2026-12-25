import { memo, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Animated,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
} from "react-native";
import { EASE_IN, EASE_OUT, OUT, SHEET, closes, dragTo } from "./figures";
import { move } from "./play";
import { useReducedMotion } from "./reduce";

/**
 * How every sheet in the app comes, goes and is held: the movement of the
 * web's BottomSheet (src/components/ui/BottomSheet.tsx).
 *
 * React Native's own animationType="slide" moves the dimmed page and the
 * panel as one piece, so a black edge ran up the screen, and it could not be
 * dragged. Here the page dims where it stands, the panel slides over it, and
 * the top of the panel can be pulled down and let go to close it.
 *
 * Different from the web, and why:
 * - The drag starts on the grip and title only, not on the contents: a list
 *   inside owns its own vertical drags on Android and does not hand them back.
 * - It does not grow taller when pulled up; the phone's sheets have one height.
 * - On iOS a sheet closed by a choice inside it goes at once: iOS will not
 *   show a second Modal while the first is still leaving, and a choice often
 *   opens one.
 */
export function useSheet(open: boolean, onClose: () => void, /** Busy: it can't be put away. */ locked = false) {
  const { height: screen } = useWindowDimensions();
  const reduce = useReducedMotion();
  /** On screen, which outlives `open` by the length of the way out. */
  const [showing, setShowing] = useState(open);
  if (open && !showing) setShowing(true);

  // Off the foot of the screen until the panel's own height is known.
  const [y] = useState(() => new Animated.Value(screen));
  const [veil] = useState(() => new Animated.Value(0));
  const height = useRef(0);
  const phase = useRef<"waiting" | "in" | "leaving" | "gone">("waiting");
  const now = useRef({ open, onClose, locked, reduce, screen });
  useEffect(() => {
    now.current = { open, onClose, locked, reduce, screen };
  });

  const settle = useCallback(() => {
    phase.current = "in";
    const ms = now.current.reduce ? 0 : SHEET.settleMs;
    // Apart, not in parallel(): catching the panel early must not stop the page dimming.
    move(y, 0, ms, OUT).start();
    move(veil, 1, ms, EASE_OUT).start();
  }, [y, veil]);

  const leave = useCallback(
    (then: () => void) => {
      phase.current = "leaving";
      const ms = now.current.reduce ? 0 : SHEET.leaveMs;
      Animated.parallel([move(y, height.current || now.current.screen, ms, EASE_IN), move(veil, 0, ms, EASE_IN)]).start(
        // Stopped halfway means it was opened again: leave it up.
        ({ finished }) => finished && then(),
      );
    },
    [y, veil],
  );

  const finish = useCallback(() => {
    phase.current = "waiting";
    y.setValue(now.current.screen);
    veil.setValue(0);
    setShowing(false);
  }, [y, veil]);

  /** Put away by hand: out first, then the caller is told. */
  const dismiss = useCallback(() => {
    if (now.current.locked || phase.current !== "in") return;
    leave(() => {
      phase.current = "gone";
      now.current.onClose();
      // A caller that would not close it must get its sheet back, or an
      // invisible Modal would sit over the app taking every touch.
      setTimeout(() => {
        if (phase.current === "gone" && now.current.open) settle();
      }, 80);
    });
  }, [leave, settle]);

  // `open` changed from outside: a choice was made, or it was opened again.
  const was = useRef(open);
  useEffect(() => {
    if (open === was.current) return;
    was.current = open;
    if (open) {
      if (phase.current === "leaving" || phase.current === "gone") settle();
      return;
    }
    if (phase.current === "gone" || phase.current === "waiting" || Platform.OS === "ios") finish();
    else leave(finish);
  }, [open, settle, leave, finish]);

  /** On the panel: its height is how far it has to come. */
  const onLayout = useCallback(
    (e: LayoutChangeEvent) => {
      height.current = e.nativeEvent.layout.height;
      if (phase.current !== "waiting" || !now.current.open) return;
      if (!now.current.reduce) y.setValue(height.current);
      settle();
    },
    [settle, y],
  );

  const pan = useDrag(y, height, phase, now, dismiss, settle);

  return { open, showing, y, veil, dismiss, panel: { onLayout }, handle: pan.panHandlers };
}

type Phase = "waiting" | "in" | "leaving" | "gone";
type Now = { locked: boolean; screen: number };

function useDrag(
  y: Animated.Value,
  height: React.RefObject<number>,
  phase: React.RefObject<Phase>,
  now: React.RefObject<Now>,
  dismiss: () => void,
  settle: () => void,
) {
  const [pan] = useState(() => createDrag(y, height, phase, now, dismiss, settle));
  return pan;
}

/** Outside the hook: the refs are read by the finger, never by a render. */
function createDrag(
  y: Animated.Value,
  height: React.RefObject<number>,
  phase: React.RefObject<Phase>,
  now: React.RefObject<Now>,
  dismiss: () => void,
  settle: () => void,
) {
  let since = 0;
  return PanResponder.create({
    // Not at touch-down, so the Close button in the title row still takes its tap.
    onMoveShouldSetPanResponder: (_e, g) => phase.current === "in" && g.dy > 4 && g.dy > Math.abs(g.dx),
    onPanResponderGrant: () => {
      since = Date.now();
      y.stopAnimation();
    },
    onPanResponderMove: (_e, g) => y.setValue(dragTo(g.dy)),
    onPanResponderRelease: (_e, g) => {
      if (!now.current.locked && closes(g.dy, Date.now() - since, height.current, now.current.screen)) dismiss();
      else settle();
    },
    onPanResponderTerminate: settle,
    onPanResponderTerminationRequest: () => false,
  });
}

/** What was drawn stays drawn on the way out, whatever the caller clears as it closes. */
const Held = memo(
  function Held({ children }: { frozen: boolean; children: ReactNode }) {
    return children;
  },
  (_before, after) => after.frozen,
);

/**
 * The dimmed page and the moving layer. The caller draws the panel inside,
 * with `sheet.panel` on it and `sheet.handle` round its grip and title.
 */
export function SheetModal({
  sheet,
  dim = 0.6,
  statusBarTranslucent = true,
  children,
}: {
  sheet: ReturnType<typeof useSheet>;
  /** How dark the page behind goes. */
  dim?: number;
  statusBarTranslucent?: boolean;
  children: ReactNode;
}) {
  return (
    <Modal visible={sheet.showing} transparent animationType="none" statusBarTranslucent={statusBarTranslucent} onRequestClose={sheet.dismiss}>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: `rgba(0, 0, 0, ${dim})`, opacity: sheet.veil }]} />
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" style={StyleSheet.absoluteFill} onPress={sheet.dismiss} />
        <Animated.View pointerEvents="box-none" style={[styles.layer, { transform: [{ translateY: sheet.y }] }]}>
          <Held frozen={!sheet.open}>
            <View pointerEvents="box-none" style={styles.layer}>
              {children}
            </View>
          </Held>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  layer: { flex: 1, justifyContent: "flex-end" },
});
