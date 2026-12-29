import { useEffect, useRef, useState } from "react";
import { Animated, Easing } from "react-native";
import { sampled, type Stop } from "@/ui/keyframes";
import type { Curve } from "./figures";
import { ease } from "./play";
import { useReducedMotion } from "./reduce";

/**
 * One clock for a long scene, run on the native side: a value that counts
 * milliseconds, which every part of the scene reads its own place from. That
 * is how a CSS scene of many delays works, and it makes "skip to the end" one
 * line. A phone set to less movement starts at the end.
 */
export function useClock(ms: number, run = true) {
  const [clock] = useState(() => new Animated.Value(0));
  const [over, setOver] = useState(false);
  const reduced = useReducedMotion();
  const ended = useRef(false);

  useEffect(() => {
    if (!run || ended.current) return;
    if (reduced) {
      clock.setValue(ms);
      return;
    }
    const anim = Animated.timing(clock, { toValue: ms, duration: ms, easing: Easing.linear, useNativeDriver: true });
    anim.start(({ finished }) => {
      if (!finished) return;
      ended.current = true;
      setOver(true);
    });
    return () => anim.stop();
  }, [clock, ms, run, reduced]);

  function skip() {
    ended.current = true;
    clock.stopAnimation(() => clock.setValue(ms));
    setOver(true);
  }

  return { clock, playing: !over && !reduced, skip };
}

const linear = (t: number) => t;

/** One CSS animation on the clock: its delay and length in ms, its stops as 0 to 1, and its curve. */
export function during(clock: Animated.Value, delay: number, ms: number, stops: readonly Stop[], curve?: Curve) {
  const { inputRange, outputRange } = sampled(stops, curve ? ease(curve) : linear);
  return clock.interpolate({ inputRange: inputRange.map((at) => delay + at * ms), outputRange, extrapolate: "clamp" });
}
