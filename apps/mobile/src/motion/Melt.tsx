import { useEffect, useState, type ReactNode } from "react";
import { Animated, Easing, type StyleProp, type ViewStyle } from "react-native";
import { MELT_GONE, MELT_MS, MELT_TINT } from "@hypefy/core/comment-melt";
import { useReducedMotion } from "./reduce";

/**
 * The web's animate-comment-melt: a lime wash that drains to nothing over
 * MELT_MS, for the comment you just left. Nothing moves and nothing changes
 * size — only the colour goes — so the thread does not shift when it ends.
 */
export function Melt({
  play = true,
  style,
  children,
}: {
  play?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}) {
  const reduce = useReducedMotion();
  // Decided at mount, as Appear does: a row does not start washing because
  // it stopped being new.
  const [go] = useState(play && !reduce);
  const [at] = useState(() => new Animated.Value(go ? 0 : 1));

  useEffect(() => {
    if (!go) return;
    const run = Animated.timing(at, {
      toValue: 1,
      duration: MELT_MS,
      easing: Easing.out(Easing.ease),
      // A colour cannot be driven off the main thread.
      useNativeDriver: false,
    });
    run.start();
    return () => run.stop();
    // Plays at mount only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!play) return <>{children}</>;
  return (
    <Animated.View
      style={[
        style,
        {
          borderRadius: 12,
          backgroundColor: at.interpolate({ inputRange: [0, 1], outputRange: [MELT_TINT, MELT_GONE] }),
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}
