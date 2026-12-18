import { useEffect, useMemo, useRef, useState } from "react";
import { PanResponder, Pressable, StyleSheet, Text, View, type PanResponderInstance } from "react-native";
import Svg, { Path, SvgXml } from "react-native-svg";
import { Undo2 } from "lucide-react-native";
import { BRUSHES, INKS, type Brush, type Stroke } from "@hypefy/core/draw-brushes";
import { drawingSvg, strokeMarks } from "@hypefy/core/draw-svg";
import { family, palette } from "@/theme";
import { WEDGE, keptStroke, knob, liveLook, sizeAt } from "@/create/draw";

/**
 * Drawing on a Show: the web's DrawCanvas and DrawTools
 * (src/components/shows/DrawPad.tsx).
 *
 * What was drawn is drawn from the same SVG the site paints into the photo
 * when it is posted (core draw-svg), sized to the frame, so what you see
 * here is what goes up. The stroke under your finger is drawn as plain
 * paths while it moves, without the neon glow: a blur re-run on every
 * finger move would stutter, and the glow appears the moment it lifts.
 *
 * Forced by the platform: the size wedge is dragged rather than a hidden
 * range input, and the drop shadows behind the tools are text shadows and
 * a translucent fill (React Native has no CSS filter).
 */

type Frame = { width: number; height: number };

/** What was drawn, on the photo, under every sticker (web DrawCanvas). */
export function DrawLayer({ strokes, frame }: { strokes: Stroke[]; frame: Frame }) {
  const xml = useMemo(() => (strokes.length ? drawingSvg({ strokes, frame }, frame) : null), [strokes, frame]);
  if (!xml) return null;
  return (
    <View pointerEvents="none" style={[styles.layer, { width: frame.width, height: frame.height }]}>
      <SvgXml xml={xml} width={frame.width} height={frame.height} />
    </View>
  );
}

const BRUSH_NAME: Record<Brush, string> = {
  pen: "Pen",
  marker: "Marker",
  highlighter: "Highlight",
  neon: "Neon",
  arrow: "Arrow",
  eraser: "Eraser",
};

const BRUSH_ICON: Record<Brush, string[]> = {
  pen: ["M4 20l4-1 11-11a2.1 2.1 0 0 0-3-3L5 16z"],
  marker: ["M14 4l6 6-8 8H6v-6z", "M4 20h6"],
  highlighter: ["M9 11l6-6 4 4-6 6", "M9 11l-3 3v3h3l4-2", "M4 21h16"],
  neon: ["M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"],
  arrow: ["M5 19L19 5", "M10 5h9v9"],
  eraser: ["M16 4l5 5-10 10H6l-3-3z", "M9 11l5 5"],
};

type Live = { brush: Brush; color: string; size: number; points: Stroke["points"] };
type DrawNow = { brush: Brush; color: string; size: number; onStroke: (stroke: Stroke) => void; setLive: (live: Live | null) => void };

/** The finger on the picture, made once; it reads the box when a finger moves, never during render. */
function useDrawPan(now: { current: DrawNow }): PanResponderInstance {
  const [pan] = useState(() => makeDrawPan(now));
  return pan;
}

function makeDrawPan(now: { current: DrawNow }): PanResponderInstance {
  let live: Live | null = null;
  const at = (e: { nativeEvent: { locationX: number; locationY: number } }) => ({ x: e.nativeEvent.locationX, y: e.nativeEvent.locationY });
  const end = () => {
    if (!live) return;
    const done = live;
    live = null;
    now.current.setLive(null);
    now.current.onStroke(keptStroke(done.brush, done.color, done.size, done.points));
  };
  return PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => {
      const n = now.current;
      live = { brush: n.brush, color: n.color, size: n.size, points: [at(e)] };
      n.setLive(live);
    },
    onPanResponderMove: (e) => {
      if (!live) return;
      live = { ...live, points: [...live.points, at(e)] };
      now.current.setLive(live);
    },
    onPanResponderRelease: end,
    onPanResponderTerminate: end,
  });
}

/** Size: a wedge down the left edge, thin at the bottom, thick at the top. */
function useWedgePan(onSize: { current: (size: number) => void }): PanResponderInstance {
  const [pan] = useState(() => {
    let from = 0;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        from = e.nativeEvent.locationY;
        onSize.current(sizeAt(from));
      },
      onPanResponderMove: (_e, g) => onSize.current(sizeAt(from + g.dy)),
    });
  });
  return pan;
}

export function DrawTools({
  frame,
  onStroke,
  canUndo,
  onUndo,
  onClear,
  onDone,
  topInset,
  bottomInset,
}: {
  frame: Frame;
  onStroke: (stroke: Stroke) => void;
  canUndo: boolean;
  onUndo: () => void;
  onClear: () => void;
  onDone: () => void;
  topInset: number;
  bottomInset: number;
}) {
  const [brush, setBrush] = useState<Brush>("pen");
  const [color, setColor] = useState(INKS[0]);
  const [size, setSize] = useState(7);
  const [live, setLive] = useState<Live | null>(null);

  const now = useRef<DrawNow>({ brush, color, size, onStroke, setLive });
  useEffect(() => {
    now.current = { brush, color, size, onStroke, setLive };
  }, [brush, color, size, onStroke]);
  const pan = useDrawPan(now);
  const sized = useRef(setSize);
  const wedge = useWedgePan(sized);

  const k = knob(size);
  const liveMarks = live ? strokeMarks(liveLook(live)).filter((m) => m.blur === 0) : [];

  const foot = Math.max(24, bottomInset);
  const brushesAt = foot + 50;

  return (
    <View style={styles.tools}>
      <View accessibilityLabel="Drawing surface" style={[styles.surface, { width: frame.width, height: frame.height }]} {...pan.panHandlers}>
        {liveMarks.length > 0 && (
          <Svg width={frame.width} height={frame.height} pointerEvents="none">
            {liveMarks.map((m, i) => (
              <Path
                key={i}
                d={m.d}
                fill="none"
                stroke={m.color}
                strokeWidth={m.width}
                strokeLinecap={m.cap}
                strokeLinejoin="round"
                opacity={m.opacity}
              />
            ))}
          </Svg>
        )}
      </View>

      <View style={[styles.top, { top: topInset + 12 }]} pointerEvents="box-none">
        <View style={styles.row}>
          <Pressable accessibilityRole="button" accessibilityLabel="Undo stroke" disabled={!canUndo} onPress={onUndo} style={[styles.undo, !canUndo && styles.off]}>
            <Undo2 size={25} strokeWidth={2.5} color="#fff" />
          </Pressable>
          <Pressable accessibilityRole="button" disabled={!canUndo} onPress={onClear} style={[styles.clear, !canUndo && styles.off]}>
            <Text style={styles.clearText}>Clear</Text>
          </Pressable>
        </View>
        <Pressable accessibilityRole="button" onPress={onDone} style={({ pressed }) => [styles.done, pressed && styles.pressed]}>
          <Text style={styles.doneText}>Done</Text>
        </Pressable>
      </View>

      <View
        accessibilityRole="adjustable"
        accessibilityLabel="Brush size"
        accessibilityValue={{ now: size }}
        style={[styles.wedge, { top: frame.height / 2 - WEDGE / 2 }]}
        {...wedge.panHandlers}
      >
        <View pointerEvents="none" style={styles.wedgeShape} />
        <View pointerEvents="none" style={[styles.knob, { width: k.side, height: k.side, borderRadius: k.side / 2, top: k.top - k.side / 2 }]} />
      </View>

      <View accessibilityRole="radiogroup" accessibilityLabel="Brush" style={[styles.brushes, { bottom: brushesAt }]}>
        {BRUSHES.map((b) => {
          const on = b === brush;
          return (
            <Pressable
              key={b}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={BRUSH_NAME[b]}
              onPress={() => setBrush(b)}
              style={[styles.brush, on && styles.brushOn]}
            >
              <Svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
                {BRUSH_ICON[b].map((d) => (
                  <Path key={d} d={d} />
                ))}
              </Svg>
              <Text style={[styles.brushName, on && styles.brushNameOn]}>{BRUSH_NAME[b]}</Text>
            </Pressable>
          );
        })}
      </View>

      <View accessibilityRole="radiogroup" accessibilityLabel="Ink" style={[styles.inks, { bottom: foot }]}>
        {INKS.map((ink) => {
          const on = ink === color && brush !== "eraser";
          return (
            <Pressable
              key={ink}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={`Ink ${ink}`}
              onPress={() => {
                setColor(ink);
                if (brush === "eraser") setBrush("pen");
              }}
              style={[styles.ink, { backgroundColor: ink }, on ? styles.inkOn : styles.inkOff]}
            />
          );
        })}
      </View>
    </View>
  );
}

const SHADOW = {
  textShadowColor: "rgba(0, 0, 0, 0.6)",
  textShadowOffset: { width: 0, height: 1 },
  textShadowRadius: 3,
} as const;

const styles = StyleSheet.create({
  layer: { position: "absolute", left: 0, top: 0 },
  // absolute inset-0 z-40
  tools: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, zIndex: 40 },
  surface: { position: "absolute", left: 0, top: 0 },
  // absolute inset-x-2.5 top-3 flex items-center justify-between
  top: { position: "absolute", left: 10, right: 10, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  row: { flexDirection: "row", alignItems: "center" },
  undo: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  // h-11 px-2.5 text-[15px] font-extrabold
  clear: { height: 44, paddingHorizontal: 10, justifyContent: "center" },
  clearText: { fontSize: 15, fontFamily: family.extrabold, color: "#fff", ...SHADOW },
  off: { opacity: 0.4 },
  // h-10 rounded-[14px] bg-accent px-5
  done: { height: 40, borderRadius: 14, backgroundColor: palette.accent, paddingHorizontal: 20, alignItems: "center", justifyContent: "center" },
  doneText: { fontSize: 15, fontFamily: family.extrabold, color: palette.accentInk },
  pressed: { transform: [{ scale: 0.95 }] },
  // absolute left-3 top-1/2 h-[260px] w-9
  wedge: { position: "absolute", left: 12, width: 36, height: WEDGE, alignItems: "center" },
  // border-x-[10px] border-t-[260px] border-x-transparent border-t-white/75
  wedgeShape: {
    position: "absolute",
    top: 0,
    width: 0,
    height: 0,
    borderLeftWidth: 10,
    borderRightWidth: 10,
    borderTopWidth: WEDGE,
    borderLeftColor: "transparent",
    borderRightColor: "transparent",
    borderTopColor: "rgba(255,255,255,0.75)",
  },
  // rounded-full border-2 border-black/30 bg-white
  knob: { position: "absolute", borderWidth: 2, borderColor: "rgba(0,0,0,0.3)", backgroundColor: "#fff" },
  // absolute inset-x-0 flex justify-center gap-1
  brushes: { position: "absolute", left: 0, right: 0, flexDirection: "row", justifyContent: "center", gap: 4 },
  // h-16 w-[54px] flex-col items-center justify-center gap-1 rounded-2xl
  brush: { width: 54, height: 64, borderRadius: 16, alignItems: "center", justifyContent: "center", gap: 4 },
  brushOn: { backgroundColor: "rgba(255,255,255,0.25)" },
  brushName: { fontSize: 11, fontFamily: family.bold, color: "#fff", ...SHADOW },
  brushNameOn: { fontFamily: family.extrabold },
  // absolute inset-x-0 flex justify-center gap-2
  inks: { position: "absolute", left: 0, right: 0, flexDirection: "row", justifyContent: "center", gap: 8 },
  // h-9 w-9 rounded-xl shadow-[0_2px_8px_rgba(0,0,0,0.35)]
  ink: {
    width: 36,
    height: 36,
    borderRadius: 12,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 4,
  },
  inkOn: { borderWidth: 3, borderColor: palette.accent },
  inkOff: { borderWidth: 2, borderColor: "#fff" },
});
