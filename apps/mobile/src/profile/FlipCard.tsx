import { useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Easing, PanResponder, StyleSheet, type LayoutChangeEvent } from "react-native";
import { AXIS_LOCK_PX, EASE, FLIP_MS, LIFT_SCALE, dragTurn, facing, releaseTurn } from "./flip";

/**
 * The web's FlipCard: a card with two faces, turned over on its vertical
 * axis, in perspective, dipping through the middle of the turn, and
 * following a finger dragged across it.
 *
 * Both faces are mounted the whole time, as on the web. The front sets the
 * card's height; the back is laid over it at the same size, so the code on
 * the back takes whatever room the front leaves it, which is what the
 * web's flex-1 well does.
 *
 * Platform difference, and why: the web hides the face turned away with
 * backface-visibility. React Native on Android does not honour that
 * reliably on a View, so each face fades out at the edge-on moment
 * instead. At exactly 90 degrees a face has no width, so the swap cannot
 * be seen either way.
 */
export function FlipCard({
  half,
  onTurn,
  front,
  back,
  label,
}: {
  /** Half-turns taken: a turn to the left is +1, to the right -1. */
  half: number;
  onTurn: (dir: 1 | -1) => void;
  front: ReactNode;
  back: ReactNode;
  label: string;
}) {
  const [turn] = useState(() => new Animated.Value(half));
  const [lift] = useState(() => new Animated.Value(1));
  const [height, setHeight] = useState<number | null>(null);
  const live = useRef<Live>({ half, onTurn, width: 1, byFinger: false, started: 0 });

  useEffect(() => {
    Animated.timing(turn, {
      toValue: half,
      duration: FLIP_MS,
      easing: Easing.bezier(...EASE),
      useNativeDriver: true,
    }).start();
    // The lift sits out a turn the finger made: the card never left the hand.
    if (live.current.byFinger) {
      live.current.byFinger = false;
      return;
    }
    lift.setValue(1);
    Animated.sequence([
      Animated.timing(lift, { toValue: LIFT_SCALE, duration: FLIP_MS / 2, easing: Easing.bezier(...EASE), useNativeDriver: true }),
      Animated.timing(lift, { toValue: 1, duration: FLIP_MS / 2, easing: Easing.bezier(...EASE), useNativeDriver: true }),
    ]).start();
  }, [half, turn, lift]);

  useEffect(() => {
    live.current.half = half;
    live.current.onTurn = onTurn;
  });
  const pan = useTurnGesture(turn, live);

  // Kept positive before the modulo, so a card turned the other way lands on the same parity.
  const phase = Animated.modulo(Animated.add(turn, 1000), 2);
  const frontOpacity = phase.interpolate({ inputRange: [0, 0.5, 0.5001, 1.5, 1.5001, 2], outputRange: [1, 1, 0, 0, 1, 1] });
  const backOpacity = phase.interpolate({ inputRange: [0, 0.5, 0.5001, 1.5, 1.5001, 2], outputRange: [0, 0, 1, 1, 0, 0] });
  const frontSpin = turn.interpolate({ inputRange: [-1000, 1000], outputRange: ["-180000deg", "180000deg"] });
  const backSpin = turn.interpolate({ inputRange: [-1000, 1000], outputRange: ["-179820deg", "180180deg"] });
  const showing = facing(half);

  return (
    <Animated.View
      accessibilityLabel={label}
      style={[styles.card, { transform: [{ scale: lift }] }]}
      onLayout={(e: LayoutChangeEvent) => {
        live.current.width = e.nativeEvent.layout.width || 1;
      }}
      {...pan}
    >
      <Animated.View
        pointerEvents={showing === "front" ? "auto" : "none"}
        importantForAccessibility={showing === "front" ? "auto" : "no-hide-descendants"}
        onLayout={(e) => setHeight(e.nativeEvent.layout.height)}
        style={{ opacity: frontOpacity, transform: [{ perspective: 1900 }, { rotateY: frontSpin }] }}
      >
        {front}
      </Animated.View>
      <Animated.View
        pointerEvents={showing === "back" ? "auto" : "none"}
        importantForAccessibility={showing === "back" ? "auto" : "no-hide-descendants"}
        style={[
          styles.back,
          height !== null && { height },
          { opacity: backOpacity, transform: [{ perspective: 1900 }, { rotateY: backSpin }] },
        ]}
      >
        {back}
      </Animated.View>
    </Animated.View>
  );
}

/** What the gesture reads at touch time, never during render. */
type Live = { half: number; onTurn: (dir: 1 | -1) => void; width: number; byFinger: boolean; started: number };

/** A drag across the card turns it by as much as the finger has travelled. */
function useTurnGesture(turn: Animated.Value, live: React.RefObject<Live>) {
  const [responder] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) >= AXIS_LOCK_PX && Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderGrant: () => {
        live.current.started = Date.now();
      },
      onPanResponderMove: (_e, g) => {
        turn.setValue(live.current.half + dragTurn(g.dx, live.current.width));
      },
      onPanResponderRelease: (_e, g) => {
        const drag = dragTurn(g.dx, live.current.width);
        const dir = releaseTurn(drag, Date.now() - live.current.started);
        if (dir === 0) {
          Animated.timing(turn, { toValue: live.current.half, duration: FLIP_MS / 2, easing: Easing.bezier(...EASE), useNativeDriver: true }).start();
          return;
        }
        live.current.byFinger = true;
        live.current.onTurn(dir);
      },
      onPanResponderTerminate: () => {
        Animated.timing(turn, { toValue: live.current.half, duration: FLIP_MS / 2, useNativeDriver: true }).start();
      },
    }),
  );
  return responder.panHandlers;
}

const styles = StyleSheet.create({
  card: { width: "100%" },
  back: { position: "absolute", top: 0, left: 0, right: 0 },
});
