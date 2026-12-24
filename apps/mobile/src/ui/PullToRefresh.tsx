import { useCallback, useEffect, useRef, useState } from "react";
import { Animated, Easing, PanResponder, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { Lock } from "lucide-react-native";
import { VAULT_HOLD_MS } from "@hypefy/core/chat-lock";
import { palette } from "@/theme";
import { ANNOUNCE_AT, REST, SETTLE_MS, SPRING_MS, TURN_MS, armed, createPullHold, pullFor, startsPull } from "@/ui/pull";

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
 *
 * `onHold` gives the pull its second meaning, as on the web: kept at (nearly)
 * full stretch it opens the Vault from Messages. Without it nothing changes.
 */

/**
 * A ring that fills over the length of the hold, round a lock: the only time
 * the Vault shows itself, and only to the thumb already holding the list down.
 */
function HoldRing() {
  const [fill] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const run = Animated.timing(fill, { toValue: 1, duration: VAULT_HOLD_MS, easing: Easing.linear, useNativeDriver: false });
    run.start();
    return () => run.stop();
  }, [fill]);
  const round = 2 * Math.PI * 14.5;
  return (
    <View style={styles.ring}>
      <Svg width={32} height={32} style={StyleSheet.absoluteFill}>
        <Circle cx={16} cy={16} r={14.5} stroke={palette.border} strokeWidth={3} fill="none" />
        <AnimatedCircle
          cx={16}
          cy={16}
          r={14.5}
          stroke={palette.accent}
          strokeWidth={3}
          fill="none"
          transform="rotate(-90 16 16)"
          strokeDasharray={`${round} ${round}`}
          strokeDashoffset={fill.interpolate({ inputRange: [0, 1], outputRange: [round, 0] })}
        />
      </Svg>
      <Lock size={13} strokeWidth={2.6} color={palette.accent} />
    </View>
  );
}
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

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
type Lit = { armed: boolean; refreshing: boolean; holding: boolean };
type Extra = { onHold?: () => void; onPull?: () => void };
type Box<T> = { current: T };
type PullRefs = { scrollY: Box<number>; pulled: Box<number>; busy: Box<boolean>; run: Box<() => Promise<unknown> | void>; extra: Box<Extra> };

/** The gesture, made once; its callbacks read the boxes when a finger moves, never during render. */
function usePullPan(
  scrollY: Box<number>,
  pulled: Box<number>,
  busy: Box<boolean>,
  run: Box<() => Promise<unknown> | void>,
  extra: Box<Extra>,
  height: Animated.Value,
  setLit: (next: (was: Lit) => Lit) => void,
) {
  const [pan] = useState(() => makePan({ scrollY, pulled, busy, run, extra }, height, setLit));
  return pan;
}

function makePan(refs: PullRefs, height: Animated.Value, setLit: (next: (was: Lit) => Lit) => void) {
  const spring = (to: number) =>
    Animated.timing(height, { toValue: to, duration: SPRING_MS, easing: Easing.out(Easing.quad), useNativeDriver: false }).start();
  const hold = createPullHold(VAULT_HOLD_MS, {
    counting: (holding) => setLit((s) => (s.holding === holding ? s : { ...s, holding })),
    fire: () => refs.extra.current.onHold?.(),
  });
  let told = false;
  const settle = () => {
    refs.busy.current = false;
    refs.pulled.current = 0;
    setLit(() => ({ armed: false, refreshing: false, holding: false }));
    spring(0);
  };
  const release = () => {
    const p = refs.pulled.current;
    told = false;
    if (!hold.end() && armed(p) && !refs.busy.current) {
      refs.busy.current = true;
      setLit(() => ({ armed: true, refreshing: true, holding: false }));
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
      if (!told && p > ANNOUNCE_AT) {
        told = true;
        refs.extra.current.onPull?.();
      }
      if (refs.extra.current.onHold) hold.move(p);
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
export function usePullToRefresh(
  onRefresh: () => Promise<unknown> | void,
  /** `onHold`: held at full stretch. `onPull`: told once per pull, as soon as it clearly is one. */
  { onHold, onPull }: Extra = {},
) {
  const [height] = useState(() => new Animated.Value(0));
  const [lit, setLit] = useState<Lit>({ armed: false, refreshing: false, holding: false });
  const scrollY = useRef(0);
  const pulled = useRef(0);
  const busy = useRef(false);
  const run = useRef(onRefresh);
  const extra = useRef<Extra>({});
  useEffect(() => {
    run.current = onRefresh;
    extra.current = { onHold, onPull };
  });
  const pan = usePullPan(scrollY, pulled, busy, run, extra, height, setLit);

  const track = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollY.current = e.nativeEvent.contentOffset.y;
  }, []);

  const on = lit.armed || lit.refreshing;
  const indicator = (
    <Animated.View pointerEvents="none" style={[styles.gap, { height }]}>
      <View style={styles.mark}>
        {lit.holding ? <HoldRing /> : <LoadingMark color={on ? palette.accent : palette.faint} turning={on} />}
      </View>
    </Animated.View>
  );

  return { panHandlers: pan.panHandlers, track, indicator, refreshing: lit.refreshing };
}

const styles = StyleSheet.create({
  // flex items-end justify-center overflow-hidden, the mark pb-3.
  gap: { overflow: "hidden", alignItems: "center", justifyContent: "flex-end" },
  mark: { paddingBottom: 12 },
  ring: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
});
