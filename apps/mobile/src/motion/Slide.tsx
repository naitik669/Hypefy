import { useEffect, useState, type ReactNode } from "react";
import { Animated, type StyleProp, type ViewStyle } from "react-native";
import { SWITCH_MS, TAILWIND } from "./figures";
import { move } from "./play";
import { useReducedMotion } from "./reduce";

/** A value that eases to `to` whenever it changes, and starts there: a CSS transition. */
export function useGlide(to: number, ms: number): Animated.Value {
  const reduce = useReducedMotion();
  const [value] = useState(() => new Animated.Value(to));
  useEffect(() => {
    const run = move(value, to, reduce ? 0 : ms, TAILWIND);
    run.start();
    return () => run.stop();
  }, [value, to, ms, reduce]);
  return value;
}

/** Slides across to `x` when it changes: a switch's knob, the slab under a chosen third. */
export function Slide({ x, style, children }: { x: number; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const at = useGlide(x, SWITCH_MS);
  return (
    <Animated.View pointerEvents="none" style={[style, { left: 0, transform: [{ translateX: at }] }]}>
      {children}
    </Animated.View>
  );
}

/** Fades in and out in place: the lime of a switch that is on. */
export function Fade({ on, style }: { on: boolean; style?: StyleProp<ViewStyle> }) {
  const opacity = useGlide(on ? 1 : 0, SWITCH_MS);
  return <Animated.View pointerEvents="none" style={[style, { opacity }]} />;
}
