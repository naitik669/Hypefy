import { useEffect, useRef, useState, type ReactNode } from "react";
import { Animated } from "react-native";
import { BULGE, BURST } from "./figures";
import { keyframes } from "./play";
import { useReducedMotion } from "./reduce";

const SHAPES = { fill: BURST, bulge: BULGE };

/**
 * A swell and back when `on` goes from off to on (or a number goes up), and
 * nothing at mount: the bookmark filling, the star in the top bar.
 */
export function Pulse({ on, as, children }: { on: boolean | number; as: keyof typeof SHAPES; children: ReactNode }) {
  const reduce = useReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));
  const was = useRef(Number(on));
  useEffect(() => {
    const up = Number(on) > was.current;
    was.current = Number(on);
    if (!up || reduce) return;
    const run = keyframes(scale, SHAPES[as]);
    run.start();
    return () => {
      run.stop();
      scale.setValue(1);
    };
  }, [on, as, reduce, scale]);
  return <Animated.View style={{ transform: [{ scale }] }}>{children}</Animated.View>;
}
