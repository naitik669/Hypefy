import { useCallback, useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from "react-native";
import { HypeIcon } from "../glyphs";
import { sampled } from "../ui/keyframes";
import { FX, SPRAY } from "./hype-fx";
import { palette } from "../theme";

/**
 * The web's hype effects (globals.css hype-pop, hype-burst, hype-particle,
 * hype-break and hype-crack; HypeParticles and HypeBreak).
 *
 * They answer a TAP, never the state. Call `play` where the person hyped or
 * took it back, and hand what it returns to HypeStar: a star that arrives
 * hyped, or is put back because the write was refused, draws no effect.
 *
 *   const { fx, play } = useHypeFx();
 *   onPress={() => { play(hyped ? "down" : "up"); hype.toggle(); }}
 *   <HypeStar size={29} hyped={hyped} color="#fff" fx={fx} />
 */

/** One tap's effect. `n` is new every time, so two in a row both play. */
export type HypeMoment = { n: number; kind: "up" | "down" };

let moments = 0;

export function useHypeFx(): { fx: HypeMoment | null; play: (kind: HypeMoment["kind"]) => void } {
  const [fx, setFx] = useState<HypeMoment | null>(null);
  const [still, setStill] = useState(false);
  useEffect(() => {
    let live = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((on) => live && setStill(on));
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    if (!fx) return;
    const t = setTimeout(() => setFx(null), fx.kind === "up" ? FX.particle.shown : FX.breaks.shown);
    return () => clearTimeout(t);
  }, [fx]);
  const play = useCallback(
    (kind: HypeMoment["kind"]) => {
      if (!still) setFx({ n: ++moments, kind });
    },
    [still],
  );
  return { fx, play };
}

/** The hype button's star, at any size, with the tap's effect round it. */
export function HypeStar({
  size,
  hyped,
  color,
  fx,
  spray,
}: {
  size: number;
  hyped: boolean;
  color: string;
  fx: HypeMoment | null;
  /** How big the flying stars are, where the web says other than 10. */
  spray?: number;
}) {
  return (
    // Each its own key: two siblings sharing one are both kept, and stars pile up.
    <View>
      <HypeFlinch key={`star${fx?.n ?? 0}`} kind={fx ? (fx.kind === "up" ? "burst" : "crack") : null}>
        <HypeIcon size={size} color={hyped ? palette.hype : color} fill={hyped ? palette.hype : "none"} />
      </HypeFlinch>
      {fx?.kind === "up" && <HypeParticles key={`up${fx.n}`} size={spray} />}
      {fx?.kind === "down" && <HypeBreak key={`down${fx.n}`} size={size} />}
    </View>
  );
}

const POP = Easing.bezier(0.16, 1, 0.3, 1);
const OUT = Easing.bezier(0, 0, 0.58, 1);
const FALL = Easing.bezier(0.36, 0, 0.66, -0.2);

function useRun(ms: number): Animated.Value {
  const [at] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const run = Animated.timing(at, { toValue: 1, duration: ms, easing: Easing.linear, useNativeDriver: true });
    run.start();
    return () => run.stop();
  }, [at, ms]);
  return at;
}

/** The big star in the middle of a double-tapped Shot. */
export function HypePop({ size = 88 }: { size?: number }) {
  const at = useRun(FX.pop.ms);
  const [up, setUp] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setUp(false), FX.pop.shown);
    return () => clearTimeout(t);
  }, []);
  if (!up) return null;
  return (
    <Animated.View
      style={{ opacity: at.interpolate(sampled(FX.pop.opacity, POP)), transform: [{ scale: at.interpolate(sampled(FX.pop.scale, POP)) }] }}
    >
      <HypeIcon size={size} color={palette.hype} fill={palette.hype} />
    </Animated.View>
  );
}

/** Five small stars flying out of the star you pressed. */
export function HypeParticles({ size = 10 }: { size?: number }) {
  const at = useRun(FX.particle.ms);
  const opacity = at.interpolate(sampled(FX.particle.opacity, OUT));
  const scale = at.interpolate(sampled(FX.particle.scale, OUT));
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.centre]}>
      {SPRAY.map(([dx, dy]) => (
        <Animated.View
          key={`${dx},${dy}`}
          style={[
            styles.loose,
            {
              opacity,
              transform: [
                { translateX: at.interpolate(sampled([[0, 0], [1, dx]], OUT)) },
                { translateY: at.interpolate(sampled([[0, 0], [1, dy]], OUT)) },
                { scale },
              ],
            },
          ]}
        >
          <HypeIcon size={size} color={palette.hype} fill={palette.hype} />
        </Animated.View>
      ))}
    </View>
  );
}

/** The star snapping in two and falling, when a hype is taken back. */
function HypeBreak({ size }: { size: number }) {
  const at = useRun(FX.breaks.ms);
  const opacity = at.interpolate(sampled([[0, 1], [0.3, 1], [1, 0]], FALL));
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.centre]}>
      {([FX.breaks.left, FX.breaks.right] as const).map((half, i) => (
        <Animated.View
          key={i}
          style={[
            styles.loose,
            {
              width: size,
              height: size,
              opacity,
              transform: [
                { translateX: at.interpolate(sampled(half.x, FALL)) },
                { translateY: at.interpolate(sampled(half.y, FALL)) },
                { rotate: at.interpolate({ ...sampled(half.turn, FALL), outputRange: sampled(half.turn, FALL).outputRange.map((d) => `${d}deg`) }) },
              ],
            },
          ]}
        >
          <View style={[styles.half, { left: i * (size / 2), width: size / 2, height: size }]}>
            <View style={{ marginLeft: -i * (size / 2), width: size }}>
              <HypeIcon size={size} color={palette.hype} fill={palette.hype} strokeWidth={2.2} />
            </View>
          </View>
        </Animated.View>
      ))}
    </View>
  );
}

/** The pressed star's own swell (hyped) or flinch (taken back). */
function HypeFlinch({ kind, children }: { kind: "burst" | "crack" | null; children: React.ReactNode }) {
  const [at] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!kind) return;
    at.setValue(0);
    const run = Animated.timing(at, { toValue: 1, duration: FX[kind].ms, easing: Easing.linear, useNativeDriver: true });
    run.start();
    return () => run.stop();
  }, [at, kind]);
  const scale = kind ? at.interpolate(sampled(FX[kind].scale, OUT)) : 1;
  const rotate = at.interpolate({ inputRange: [0, 0.35, 1], outputRange: ["0deg", "-4deg", "0deg"] });
  return <Animated.View style={{ transform: kind === "crack" ? [{ scale }, { rotate }] : [{ scale }] }}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  centre: { alignItems: "center", justifyContent: "center", overflow: "visible" },
  loose: { position: "absolute" },
  half: { position: "absolute", top: 0, overflow: "hidden" },
});
