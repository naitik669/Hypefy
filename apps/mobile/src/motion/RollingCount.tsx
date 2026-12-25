import { useEffect, useRef, useState } from "react";
import { Animated, type StyleProp, type TextStyle } from "react-native";
import { formatCount } from "@hypefy/core/format";
import { ENTRANCES } from "./figures";
import { move } from "./play";
import { useReducedMotion } from "./reduce";

/**
 * The web's RehypeCount: the number rolls up into place when it grows and
 * down when it shrinks, and is still when first drawn.
 */
export function RollingCount({ value, style }: { value: number; style?: StyleProp<TextStyle> }) {
  const reduce = useReducedMotion();
  const [y] = useState(() => new Animated.Value(0));
  const [opacity] = useState(() => new Animated.Value(1));
  const was = useRef(value);
  useEffect(() => {
    const before = was.current;
    was.current = value;
    if (before === value || reduce) return;
    const { from, ms, curve } = value > before ? ENTRANCES.countUp : ENTRANCES.countDown;
    y.setValue(from.y);
    opacity.setValue(0);
    const run = Animated.parallel([move(y, 0, ms, curve), move(opacity, 1, ms, curve)]);
    run.start();
    return () => {
      run.stop();
      y.setValue(0);
      opacity.setValue(1);
    };
  }, [value, reduce, y, opacity]);
  return <Animated.Text style={[style, { opacity, transform: [{ translateY: y }] }]}>{formatCount(value)}</Animated.Text>;
}
