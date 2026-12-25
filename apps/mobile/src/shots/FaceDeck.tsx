import { useEffect, useMemo, useState } from "react";
import { Animated, Easing, PanResponder, StyleSheet, View } from "react-native";
import Svg, { Defs, LinearGradient, Path, Stop } from "react-native-svg";
import {
  dragLayout,
  fadeDrift,
  FAN,
  GAP,
  GATHER_PX,
  RAISE,
  reconcileFaces,
  TAP_PX,
  TILT,
  type Face,
} from "@hypefy/core/deck-motion";
import type { DeckPerson } from "@hypefy/core/rehype";
import { Avatar } from "../avatar";
import { useReducedMotion } from "../motion/reduce";
import { sampled } from "../ui/keyframes";
import { palette } from "../theme";

/**
 * Who passed this on, as three loose faces floating over the Shot: the web's
 * RehypeDeck. Drag one and the others lean after it; drag it far and they
 * gather round your finger; carry it well clear and let go, and it is gone
 * until the Shot comes round again. A tap that never became a drag picks it.
 *
 * How they sit, lean and leave is core deck-motion, shared with the web.
 *
 * Forced by the platform: a face fades by how far it has gone from its seat
 * and not also by crossing the clip's edge, because here the clip is the
 * whole screen and its edge is where the finger runs out too.
 */
export function FaceDeck({
  seated,
  here,
  size = 34,
  onPick,
}: {
  seated: DeckPerson[];
  /** The Shot is the one on screen. Leaving it brings back the faces you threw away. */
  here: boolean;
  size?: number;
  onPick: (p: DeckPerson) => void;
}) {
  const still = useReducedMotion();
  const [faces, setFaces] = useState<Face[]>([]);
  const [seen, setSeen] = useState<DeckPerson[] | null>(null);
  const [gone, setGone] = useState<ReadonlySet<string>>(() => new Set());
  const [held, setHeld] = useState<{ index: number; gathered: boolean } | null>(null);
  const [offsets] = useState(() => new Map<string, { at: Animated.ValueXY; show: Animated.Value }>());

  // During render, as the web does, so a rehype seats you on the frame of the tap.
  if (seated !== seen) {
    setSeen(seated);
    setFaces((f) => reconcileFaces(f, seated.filter((p) => !gone.has(p.userId)), still ? "idle" : undefined));
  }

  if (!here && gone.size > 0) {
    setGone(new Set());
    setFaces((f) => reconcileFaces(f, seated, still ? "idle" : "pop"));
  }

  const valueOf = (id: string) => {
    let v = offsets.get(id);
    if (!v) offsets.set(id, (v = { at: new Animated.ValueXY({ x: 0, y: 0 }), show: new Animated.Value(1) }));
    return v;
  };
  // With every face thrown away the box stays, empty, so the words below do not jump.
  if (faces.length === 0 && gone.size === 0) return null;

  const step = size * (1 + GAP);
  const lift = (seat: number) => (RAISE[seat] ?? 0) * size;
  const seats = faces.map((f) => ({ x: f.seat * step, y: -lift(f.seat) }));
  const columns = Math.max(0, ...faces.map((f) => f.seat)) + 1;
  const names = seated.map((p) => (p.isMe ? "you" : p.name));

  const drag = (index: number, dx: number, dy: number) => {
    const { gathered, offsets: to } = dragLayout(seats, index, { x: dx, y: dy }, GATHER_PX, size * FAN);
    faces.forEach((f, i) => {
      const v = valueOf(f.person.userId);
      // The face in your hand tracks it exactly; the others glide after it.
      if (i === index) v.at.setValue(to[i]);
      else Animated.timing(v.at, { toValue: to[i], duration: 240, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
      v.show.setValue(fadeDrift(to[i], size));
    });
    setHeld((h) => (h?.index === index && h.gathered === gathered ? h : { index, gathered }));
  };
  const letGo = (index: number, dx: number, dy: number) => {
    const { offsets: to } = dragLayout(seats, index, { x: dx, y: dy }, GATHER_PX, size * FAN);
    const left = faces.filter((_, i) => fadeDrift(to[i], size) === 0).map((f) => f.person.userId);
    if (left.length > 0) {
      setGone((g) => new Set([...g, ...left]));
      setFaces((all) => all.filter((f) => !left.includes(f.person.userId)));
    }
    home();
  };
  const home = () => {
    faces.forEach((f) => {
      const v = valueOf(f.person.userId);
      Animated.timing(v.at, { toValue: { x: 0, y: 0 }, duration: 550, easing: Easing.bezier(0.22, 1.1, 0.36, 1), useNativeDriver: true }).start();
      Animated.timing(v.show, { toValue: 1, duration: 300, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
    });
    setHeld(null);
  };
  const settle = (face: Face) =>
    setFaces((all) =>
      face.motion === "leave"
        ? all.filter((f) => !(f.motion === "leave" && f.person.userId === face.person.userId))
        : all.map((f) => (f.person.userId === face.person.userId && f.motion !== "leave" ? { ...f, motion: "idle" } : f)),
    );

  return (
    <View accessibilityLabel={`Rehyped by ${names.join(", ")}`} style={{ width: size + (columns - 1) * step, height: size * (1 + RAISE[1]) }}>
      {faces.map((f, i) => {
        const v = valueOf(f.person.userId);
        const leaving = f.motion === "leave";
        return (
          <Animated.View
            key={leaving ? `${f.person.userId}-leaving` : f.person.userId}
            pointerEvents={leaving ? "none" : "auto"}
            style={{
              position: "absolute",
              left: seats[i].x,
              bottom: lift(f.seat),
              zIndex: held?.index === i ? 2 : 1,
              opacity: v.show,
              transform: v.at.getTranslateTransform(),
            }}
          >
            <FaceTouch person={f.person} onDrag={(x, y) => drag(i, x, y)} onDrop={(x, y) => letGo(i, x, y)} onCancel={home} onTap={() => onPick(f.person)}>
              <Moving face={f} drifting={!held && !still} onDone={() => settle(f)}>
                <View style={{ transform: [{ rotate: `${TILT[f.seat] ?? 0}deg` }, { scale: held?.gathered && held.index !== i ? 0.88 : 1 }] }}>
                  <Avatar name={f.person.name} hue={f.person.hue} size={size} src={f.person.avatarUrl} />
                  {!leaving && <Mark size={Math.round(size * 0.5)} mark={f.person.mark ?? "rehype"} />}
                </View>
              </Moving>
            </FaceTouch>
          </Animated.View>
        );
      })}
    </View>
  );
}

type Answers = { onDrag: (x: number, y: number) => void; onDrop: (x: number, y: number) => void; onCancel: () => void; onTap: () => void };

function faceTouch(first: Answers) {
  let on = first;
  const pan = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onShouldBlockNativeResponder: () => true,
    onPanResponderMove: (_, g) => {
      if (Math.hypot(g.dx, g.dy) > TAP_PX) on.onDrag(g.dx, g.dy);
    },
    onPanResponderRelease: (_, g) => {
      if (Math.hypot(g.dx, g.dy) > TAP_PX) on.onDrop(g.dx, g.dy);
      else {
        on.onCancel();
        on.onTap();
      }
    },
    // Taken away is not a decision: everyone comes home.
    onPanResponderTerminate: () => on.onCancel(),
  });
  return {
    handlers: pan.panHandlers,
    answer(next: Answers) {
      on = next;
    },
  };
}

/** One face's finger. It keeps the touch, so the reel does not turn under a drag. */
function FaceTouch({
  person,
  onDrag,
  onDrop,
  onCancel,
  onTap,
  children,
}: Answers & { person: DeckPerson; children: React.ReactNode }) {
  // One responder for the face's whole life: a new one mid-drag would forget
  // where the finger started.
  const [touch] = useState(() => faceTouch({ onDrag, onDrop, onCancel, onTap }));
  useEffect(() => touch.answer({ onDrag, onDrop, onCancel, onTap }));
  return (
    <View
      accessible
      accessibilityRole="button"
      accessibilityLabel={
        person.mark === "hype" ? `${person.isMe ? "You" : person.name} hyped this. See everyone who did` : `${person.isMe ? "You" : person.name} rehyped this. Reply to it`
      }
      onAccessibilityTap={onTap}
      {...touch.handlers}
    >
      {children}
    </View>
  );
}

/** globals.css deck-rise, deck-pop-in, deck-pop-out and deck-float. */
export const DECK_MOVES = {
  rise: { ms: 360, stagger: 60, curve: [0.2, 0.8, 0.2, 1], y: [[0, 8], [1, 0]], scale: [[0, 0.92], [1, 1]], opacity: [[0, 0], [1, 1]] },
  pop: { ms: 320, stagger: 0, curve: [0.34, 1.56, 0.64, 1], y: [[0, 0], [1, 0]], scale: [[0, 0.4], [0.65, 1.08], [1, 1]], opacity: [[0, 0], [0.65, 1], [1, 1]] },
  leave: { ms: 180, stagger: 0, curve: [0.42, 0, 1, 1], y: [[0, 0], [1, 0]], scale: [[0, 1], [1, 0.4]], opacity: [[0, 1], [1, 0]] },
  float: { up: -4, ms: (seat: number) => (8.6 + seat * 1.4) * 1000, wait: (seat: number) => seat * 1100 },
} as const;

function Moving({ face, drifting, onDone, children }: { face: Face; drifting: boolean; onDone: () => void; children: React.ReactNode }) {
  const [at] = useState(() => new Animated.Value(0));
  const [y] = useState(() => new Animated.Value(0));
  const { motion, seat } = face;
  useEffect(() => {
    if (motion === "idle") return;
    const m = DECK_MOVES[motion];
    at.setValue(0);
    const run = Animated.timing(at, { toValue: 1, duration: m.ms, delay: seat * m.stagger, easing: Easing.linear, useNativeDriver: true });
    run.start(({ finished }) => finished && onDone());
    return () => run.stop();
    // Once per arrival or exit: a re-render must not play it again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [motion, seat, at]);
  useEffect(() => {
    if (motion !== "idle" || !drifting) return;
    const { up, ms, wait } = DECK_MOVES.float;
    const half = { duration: ms(seat) / 2, easing: Easing.inOut(Easing.ease), useNativeDriver: true };
    const run = Animated.sequence([
      Animated.delay(wait(seat)),
      Animated.loop(Animated.sequence([Animated.timing(y, { ...half, toValue: up }), Animated.timing(y, { ...half, toValue: 0 })])),
    ]);
    run.start();
    return () => {
      run.stop();
      Animated.timing(y, { toValue: 0, duration: 200, useNativeDriver: true }).start();
    };
  }, [motion, drifting, seat, y]);
  const moving = useMemo(() => {
    if (motion === "idle") return null;
    const m = DECK_MOVES[motion];
    const curve = Easing.bezier(m.curve[0], m.curve[1], m.curve[2], m.curve[3]);
    return {
      opacity: at.interpolate(sampled(m.opacity, curve)),
      transform: [{ translateY: at.interpolate(sampled(m.y, curve)) }, { scale: at.interpolate(sampled(m.scale, curve)) }],
    };
  }, [motion, at]);
  return <Animated.View style={moving ?? { transform: [{ translateY: y }] }}>{children}</Animated.View>;
}

/** Why a face is here: the white loop of a rehype, or the gold star of a hype. */
function Mark({ size, mark }: { size: number; mark: "rehype" | "hype" }) {
  return (
    <View pointerEvents="none" style={[styles.mark, mark === "rehype" && styles.loop]}>
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        {mark === "hype" ? (
          <>
            <Defs>
              <LinearGradient id="deck-star" x1="0" y1="0" x2="1" y2="1">
                <Stop offset="0" stopColor={palette.hypePale} />
                <Stop offset="0.55" stopColor={palette.hype} />
                <Stop offset="1" stopColor={palette.hypeDeep} />
              </LinearGradient>
            </Defs>
            <Path
              d="M12 2.4 L14.94 7.96 L21.13 9.03 L16.76 13.55 L17.64 19.77 L12 17 L6.36 19.77 L7.24 13.55 L2.87 9.03 L9.06 7.96 Z"
              fill="url(#deck-star)"
              stroke="url(#deck-star)"
              strokeWidth={2.2}
              strokeLinejoin="round"
            />
          </>
        ) : (
          ["M13 18H7a2 2 0 0 1-2-2V6", "m2 9 3-3 3 3", "M11 6h6a2 2 0 0 1 2 2v10", "m22 15-3 3-3-3"].map((d) => (
            <Path key={d} d={d} stroke="#ffffff" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
          ))
        )}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  mark: { position: "absolute", right: -6, bottom: -6 },
  // drop-shadow-[0_1px_2.5px_rgba(0,0,0,0.95)]
  loop: { filter: [{ dropShadow: { offsetX: 0, offsetY: 1, standardDeviation: 1.25, color: "rgba(0,0,0,0.95)" } }] },
});
