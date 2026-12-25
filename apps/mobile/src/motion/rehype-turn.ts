import { useEffect, useRef, useState } from "react";
import { Animated } from "react-native";
import { REHYPE } from "./figures";
import { move } from "./play";
import { useReducedMotion } from "./reduce";

/**
 * The movement of the web's RehypeIcon (.rehype-on and .rehype-off in
 * globals.css): styles for the whole mark and for each arrow. Still at
 * mount; it plays when `active` changes.
 */
export function useRehypeTurn(active: boolean) {
  const reduce = useReducedMotion();
  const [v] = useState(() => ({
    a: new Animated.Value(0),
    b: new Animated.Value(0),
    scale: new Animated.Value(1),
    dim: new Animated.Value(1),
  }));
  const was = useRef(active);
  useEffect(() => {
    if (was.current === active) return;
    was.current = active;
    if (reduce) return;
    const { on, off, peak } = REHYPE;
    /** Out to `far` and home again, furthest at the web's 45%. */
    const there = (value: Animated.Value, far: number, home: number, ms: number, curve: typeof off.curve) =>
      Animated.sequence([move(value, far, ms * peak, curve), move(value, home, ms * (1 - peak), curve)]);
    const run = active
      ? Animated.parallel([
          // The first runs longer by the other's wait, so both finish together.
          move(v.a, on.turn, on.ms + on.lagMs, on.curve),
          move(v.b, on.turn, on.ms, on.curve, on.lagMs),
          there(v.scale, on.swell, 1, on.ms, on.swellCurve),
        ])
      : Animated.parallel([
          there(v.a, off.turn, 0, off.ms, off.curve),
          there(v.b, off.turn, 0, off.ms, off.curve),
          there(v.dim, off.dim, 1, off.ms, off.curve),
          there(v.scale, off.shrink, 1, off.ms, off.curve),
        ]);
    const rest = () => {
      // After a half turn the mark reads the same, so this is not seen.
      v.a.setValue(0);
      v.b.setValue(0);
      v.scale.setValue(1);
      v.dim.setValue(1);
    };
    run.start(({ finished }) => finished && rest());
    return () => {
      run.stop();
      rest();
    };
  }, [active, reduce, v]);

  const turn = (value: Animated.Value) => ({
    opacity: v.dim,
    transform: [{ rotate: value.interpolate({ inputRange: [-360, 360], outputRange: ["-360deg", "360deg"] }) }],
  });
  return { all: { transform: [{ scale: v.scale }] }, a: turn(v.a), b: turn(v.b) };
}
