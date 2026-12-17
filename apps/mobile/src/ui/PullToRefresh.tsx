import { useCallback, useEffect, useRef, useState } from "react";
import { Animated, Easing, PanResponder, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { palette } from "@/theme";
import { REST, SETTLE_MS, SPRING_MS, TURN_MS, armed, pullFor, startsPull } from "@/ui/pull";

/**
 * Pull to refresh, the web's (src/components/ui/PullToRefresh.tsx): the
 * page comes down under the finger with the web's resistance, and the
 * loading mark (HypefyMark, a dashed ring round a dot, 28px) sits in the
 * gap, grey until the pull would refresh, then lime and turning once every
 * eight seconds while the refresh runs.
 *
 * Replaces RefreshControl, which draws Android's own spinner in a white
 * disc and looks nothing like the web (Naitik, 17 Dec 2026).
 *
 * Forced differences, by platform:
 * - Android lists do not move past their top, so the pull is a gesture on
 *   a box round the list rather than the page's own overscroll, and the
 *   list's overscroll glow is turned off where it is used.
 * - Not ported: the web's hold-at-full-stretch to open the Vault (Messages),
 *   which the phone does not have.
 */

/** The web's HypefyMark: viewBox 40, ring r14 dashed 2/4.2, core r3.2. */
export function LoadingMark({ size = 28, color, turning }: { size?: number; color: string; turning: boolean }) {
  const [turn] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!turning) {
      turn.stopAnimation();
      return;
    }
    const loop = Animated.loop(
      Animated.timing(turn, { toValue: 1, duration: TURN_MS, easing: Easing.linear, useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [turning, turn]);
  const rotate = turn.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] });
  return (
    <Animated.View style={{ width: size, height: size, transform: [{ rotate }] }}>
      <Svg width={size} height={size} viewBox="0 0 40 40" fill="none">
        <Circle cx={20} cy={20} r={14} stroke={color} strokeWidth={2} strokeLinecap="round" strokeDasharray="2 4.2" />
        <Circle cx={20} cy={20} r={3.2} fill={color} />
      </Svg>
    </Animated.View>
  );
}

/**
 * The pull for one list. Spread `panHandlers` on the box round the list,
 * draw `indicator` above it inside that box, and call `track` from the
 * list's onScroll so the pull knows when the list is at its top.
 */
type Lit = { armed: boolean; refreshing: boolean };
type Box<T> = { current: T };
type PullRefs = { scrollY: Box<number>; pulled: Box<number>; busy: Box<boolean>; run: Box<() => Promise<unknown> | void> };

/** The gesture, made once; its callbacks read the boxes when a finger moves, never during render. */
function usePullPan(
  scrollY: Box<number>,
  pulled: Box<number>,
  busy: Box<boolean>,
  run: Box<() => Promise<unknown> | void>,
  height: Animated.Value,
  setLit: (next: (was: Lit) => Lit) => void,
) {
  const [pan] = useState(() => makePan({ scrollY, pulled, busy, run }, height, setLit));
  return pan;
}

function makePan(refs: PullRefs, height: Animated.Value, setLit: (next: (was: Lit) => Lit) => void) {
  const spring = (to: number) =>
    Animated.timing(height, { toValue: to, duration: SPRING_MS, easing: Easing.out(Easing.quad), useNativeDriver: false }).start();
  const settle = () => {
    refs.busy.current = false;
    refs.pulled.current = 0;
    setLit(() => ({ armed: false, refreshing: false }));
    spring(0);
  };
  const release = () => {
    const p = refs.pulled.current;
    if (armed(p) && !refs.busy.current) {
      refs.busy.current = true;
      setLit(() => ({ armed: true, refreshing: true }));
      spring(REST);
      Promise.resolve()
        .then(() => refs.run.current())
        .catch(() => undefined)
        .finally(() => setTimeout(settle, SETTLE_MS));
    } else {
      refs.pulled.current = 0;
      setLit((s) => (s.armed ? { ...s, armed: false } : s));
      spring(0);
    }
  };
  return PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_e, g) => !refs.busy.current && startsPull(refs.scrollY.current, g.dx, g.dy),
    onPanResponderMove: (_e, g) => {
      const p = pullFor(g.dy);
      refs.pulled.current = p;
      height.setValue(p);
      const on = armed(p);
      setLit((s) => (s.armed === on ? s : { ...s, armed: on }));
    },
    onPanResponderRelease: release,
    onPanResponderTerminate: release,
  });
}

/**
 * The pull for one list. Spread `panHandlers` on the box round the list,
 * draw `indicator` above it inside that box, and call `track` from the
 * list's onScroll so the pull knows when the list is at its top.
 */
export function usePullToRefresh(onRefresh: () => Promise<unknown> | void) {
  const [height] = useState(() => new Animated.Value(0));
  const [lit, setLit] = useState<Lit>({ armed: false, refreshing: false });
  const scrollY = useRef(0);
  const pulled = useRef(0);
  const busy = useRef(false);
  const run = useRef(onRefresh);
  useEffect(() => {
    run.current = onRefresh;
  });
  const pan = usePullPan(scrollY, pulled, busy, run, height, setLit);

  const track = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollY.current = e.nativeEvent.contentOffset.y;
  }, []);

  const on = lit.armed || lit.refreshing;
  const indicator = (
    <Animated.View pointerEvents="none" style={[styles.gap, { height }]}>
      <View style={styles.mark}>
        <LoadingMark color={on ? palette.accent : palette.faint} turning={on} />
      </View>
    </Animated.View>
  );

  return { panHandlers: pan.panHandlers, track, indicator, refreshing: lit.refreshing };
}

const styles = StyleSheet.create({
  // flex items-end justify-center overflow-hidden, the mark pb-3.
  gap: { overflow: "hidden", alignItems: "center", justifyContent: "flex-end" },
  mark: { paddingBottom: 12 },
});
