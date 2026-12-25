import { Animated, Easing } from "react-native";
import type { Curve } from "./figures";

/** Runs the figures in ./figures on the native side, so a busy JS thread cannot stutter them. */

export const ease = (c: Curve) => Easing.bezier(c[0], c[1], c[2], c[3]);

export function move(value: Animated.Value, toValue: number, ms: number, curve: Curve, delay = 0) {
  return Animated.timing(value, { toValue, duration: ms, delay, easing: ease(curve), useNativeDriver: true });
}

type Steps = { ms: number; curve: Curve; steps: readonly (readonly [number, number])[] };

/** A keyframe animation: from each step to the next, each on the curve, as CSS does. */
export function keyframes(value: Animated.Value, { ms, curve, steps }: Steps) {
  value.setValue(steps[0][1]);
  return Animated.sequence(steps.slice(1).map(([at, to], i) => move(value, to, (at - steps[i][0]) * ms, curve)));
}
