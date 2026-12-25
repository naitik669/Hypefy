import { useEffect, useState, type ReactNode } from "react";
import { Animated, type StyleProp, type ViewStyle } from "react-native";
import { ENTRANCES, REACT_POP, type Entrance } from "./figures";
import { keyframes, move } from "./play";
import { useReducedMotion } from "./reduce";

/**
 * Something arriving, once, as it is mounted: the web's animate-* classes
 * (./figures says which). Give it a new `key` to play it again.
 *
 * `play={false}` draws it in place with no entrance, for a row that was
 * there already.
 */
export function Appear({
  as,
  play = true,
  delay = 0,
  style,
  pointerEvents,
  from: origin,
  children,
}: {
  as: keyof typeof ENTRANCES | "pop";
  play?: boolean;
  delay?: number;
  style?: StyleProp<ViewStyle>;
  pointerEvents?: "none" | "box-none" | "auto";
  /** Where it comes from, when only the caller knows (a fan opening from its button). */
  from?: { x: number; y: number };
  children?: ReactNode;
}) {
  const reduce = useReducedMotion();
  // Decided at mount: a row does not start moving because it stopped being new.
  const [go] = useState(play && !reduce);
  const [at] = useState(() => new Animated.Value(go ? 0 : 1));
  const [scale] = useState(() => new Animated.Value(go && as === "pop" ? REACT_POP.steps[0][1] : 1));

  useEffect(() => {
    if (!go) return;
    const run =
      as === "pop"
        ? Animated.sequence([
            Animated.delay(delay),
            Animated.parallel([keyframes(scale, REACT_POP), move(at, 1, REACT_POP.ms * REACT_POP.steps[1][0], REACT_POP.curve)]),
          ])
        : move(at, 1, ENTRANCES[as].ms, ENTRANCES[as].curve, delay);
    run.start();
    return () => run.stop();
    // Plays at mount only; `delay` and `as` are fixed for a mounted element.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const from: Entrance["from"] = as === "pop" ? {} : { ...ENTRANCES[as].from, ...origin };
  return (
    <Animated.View
      pointerEvents={pointerEvents}
      style={[
        style,
        {
          // Held to 1: a curve that overshoots would otherwise ask for more than opaque.
          opacity: at.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: "clamp" }),
          transform: [
            { translateX: at.interpolate({ inputRange: [0, 1], outputRange: [from.x ?? 0, 0] }) },
            { translateY: at.interpolate({ inputRange: [0, 1], outputRange: [from.y ?? 0, 0] }) },
            { scale: as === "pop" ? scale : at.interpolate({ inputRange: [0, 1], outputRange: [from.scale ?? 1, 1] }) },
          ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}
