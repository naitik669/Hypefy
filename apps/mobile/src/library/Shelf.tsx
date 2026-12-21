import { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  LayoutAnimation,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type GestureResponderEvent,
  type PanResponderGestureState,
} from "react-native";
import { router } from "expo-router";
import * as Haptics from "expo-haptics";
import { Plus, Users } from "lucide-react-native";
import type { Folder, FolderCover } from "@hypefy/core/folders";
import { FolderArt } from "@/library/FolderArt";
import { shareFoot } from "@/library/shelf";
import { HOLD_MS, LIFT_SCALE, WIGGLE_DEG, WIGGLE_MS, brokeHold, dragStep, orderChanged, slotXY, type ShelfGrid } from "@/library/arrange";
import { palette, family } from "@/theme";

/**
 * Your playlists, three to a row, with "Everything" first: the web's
 * FolderShelf.
 *
 * While you have none, a dashed "New playlist" tile opens the editor.
 *
 * Hold a playlist and the grid is picked up: the tiles rock, and the one
 * under your finger follows it; the others make way as it passes. Let go
 * to drop it; Done puts the grid down. The new order is saved on drop
 * (src/library/arrange.ts has the gesture's numbers and rules).
 *
 * Forced by the platform: the tiles that make way slide by LayoutAnimation
 * rather than the web's FLIP (React Native has no element.animate), and
 * the list stops scrolling while a tile is lifted through `onLift`, where
 * the web stops a non-passive touchmove.
 */

type Drag = { id: string; order: string[]; from: string[]; start: { x: number; y: number }; slot0: number };
type TileHandlers = {
  grant: (id: string, e: GestureResponderEvent) => void;
  move: (g: PanResponderGestureState) => void;
  release: (id: string) => void;
  terminate: () => void;
  canLetGo: () => boolean;
};

/** One tile's touch, through the shelf's current handlers (read at touch time, never during render). */
function useTileTouch(id: string, handlers: React.RefObject<TileHandlers | null>) {
  const [responder] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => handlers.current?.grant(id, e),
      onPanResponderMove: (_, g) => handlers.current?.move(g),
      onPanResponderRelease: () => handlers.current?.release(id),
      onPanResponderTerminate: () => handlers.current?.terminate(),
      // Before the hold fires, a scroll may take the touch; a lifted tile keeps it.
      onPanResponderTerminationRequest: () => handlers.current?.canLetGo() ?? true,
    }),
  );
  return responder.panHandlers;
}

function Tile({ id, handlers, children, style }: { id: string; handlers: React.RefObject<TileHandlers | null>; children: React.ReactNode; style: object }) {
  const touch = useTileTouch(id, handlers);
  return (
    <Animated.View {...touch} accessibilityRole="link" style={style}>
      {children}
    </Animated.View>
  );
}
export function Shelf({
  folders,
  all,
  onOpenAll,
  onNew,
  onReorder,
  onLift,
}: {
  folders: Folder[];
  all: { count: number | null; covers: FolderCover[] };
  onOpenAll: () => void;
  onNew: () => void;
  /** The order after a drop that changed it. */
  onReorder: (ids: string[]) => void;
  /** A tile lifted or put down: the list stops scrolling while one is up. */
  onLift: (lifted: boolean) => void;
}) {
  const { width } = useWindowDimensions();
  // px-4, grid-cols-3 gap-x-3
  const size = (width - 16 * 2 - 12 * 2) / 3;
  const [arranging, setArranging] = useState(false);
  const [order, setOrder] = useState<string[]>([]);
  const [lifted, setLifted] = useState<string | null>(null);
  /** A whole tile's height with its words, measured; the art's size until then. */
  const [rowH, setRowH] = useState(0);
  const grid: ShelfGrid = { size, rowH: rowH || size + 40, gapX: 12, gapY: 16, cols: 3 };
  const [offset] = useState(() => new Animated.ValueXY({ x: 0, y: 0 }));
  const [scale] = useState(() => new Animated.Value(1));
  const [rock] = useState(() => new Animated.Value(0));
  const [still, setStill] = useState(false);
  const drag = useRef<Drag | null>(null);
  const hold = useRef<{ timer: ReturnType<typeof setTimeout>; local: { x: number; y: number } } | null>(null);
  const handlers = useRef<TileHandlers | null>(null);

  const ids = arranging ? order : folders.map((f) => f.id);
  const byId = new Map(folders.map((f) => [f.id, f]));
  const shown = ids.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));

  // motion-reduce:animate-none
  useEffect(() => {
    let live = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((on) => {
      if (live) setStill(on);
    });
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setStill);
    return () => {
      live = false;
      sub.remove();
    };
  }, []);

  // The rock: the web's folder-wiggle, rotate ±1.2deg every 0.34s.
  useEffect(() => {
    if (!arranging || still) return;
    rock.setValue(0);
    const loop = Animated.loop(Animated.timing(rock, { toValue: 1, duration: WIGGLE_MS, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [arranging, still, rock]);

  /** Tile i's rock, each column a third of a beat behind (the web's (i % 3) * -0.11s). */
  const rockFor = (i: number) => {
    const phase = Animated.modulo(Animated.add(rock, ((i % 3) * 0.11) / (WIGGLE_MS / 1000)), 1);
    return phase.interpolate({ inputRange: [0, 0.5, 1], outputRange: [`${-WIGGLE_DEG}deg`, `${WIGGLE_DEG}deg`, `${-WIGGLE_DEG}deg`] });
  };

  useEffect(() => {
    function lift(id: string, local: { x: number; y: number }, from: string[]) {
      const slot0 = from.indexOf(id) + 1;
      const at = slotXY(slot0, grid);
      drag.current = { id, order: from, from, start: { x: at.x + local.x, y: at.y + local.y }, slot0 };
      offset.setValue({ x: 0, y: 0 });
      Animated.spring(scale, { toValue: LIFT_SCALE, useNativeDriver: true, speed: 30 }).start();
      setLifted(id);
      onLift(true);
    }
    function drop() {
      const d = drag.current;
      if (!d) return;
      drag.current = null;
      Animated.parallel([
        Animated.timing(offset, { toValue: { x: 0, y: 0 }, duration: 260, easing: Easing.bezier(0.22, 1, 0.36, 1), useNativeDriver: true }),
        Animated.timing(scale, { toValue: 1, duration: 260, easing: Easing.bezier(0.22, 1, 0.36, 1), useNativeDriver: true }),
      ]).start(() => setLifted(null));
      onLift(false);
      if (orderChanged(d.from, d.order)) onReorder(d.order);
    }
    function cancelHold() {
      if (hold.current) clearTimeout(hold.current.timer);
      hold.current = null;
    }
    handlers.current = {
      grant: (id, e) => {
        const local = { x: e.nativeEvent.locationX, y: e.nativeEvent.locationY };
        if (arranging) {
          lift(id, local, order);
          return;
        }
        const start = folders.map((f) => f.id);
        hold.current = {
          local,
          timer: setTimeout(() => {
            const h = hold.current;
            hold.current = null;
            if (!h) return;
            void Haptics.selectionAsync().catch(() => {});
            setOrder(start);
            setArranging(true);
            lift(id, h.local, start);
          }, HOLD_MS),
        };
      },
      move: (g) => {
        if (hold.current) {
          if (brokeHold({ x: 0, y: 0 }, { x: g.dx, y: g.dy })) cancelHold();
          return;
        }
        const d = drag.current;
        if (!d) return;
        const step = dragStep(d, { x: d.start.x + g.dx, y: d.start.y + g.dy }, grid);
        if (step.order !== d.order) {
          d.order = [...step.order];
          void Haptics.selectionAsync().catch(() => {});
          LayoutAnimation.configureNext(LayoutAnimation.create(260, "easeInEaseOut", "scaleXY"));
          setOrder(d.order);
        }
        offset.setValue({ x: step.dx, y: step.dy });
      },
      release: (id) => {
        if (hold.current) {
          // A tap: the hold never fired, so it opens, as the link does on the web.
          cancelHold();
          router.push({ pathname: "/collections/[collectionId]", params: { collectionId: id } });
          return;
        }
        drop();
      },
      terminate: () => {
        cancelHold();
        drop();
      },
      canLetGo: () => !drag.current,
    };
  });

  // Leaving with the timer running must not lift a tile on a screen that has gone.
  useEffect(() => () => {
    if (hold.current) clearTimeout(hold.current.timer);
  }, []);
  return (
    <View style={styles.section}>
      <View style={styles.head}>
        <Text style={styles.heading} accessibilityRole="header">
          Playlists
        </Text>
        {arranging && (
          <Pressable accessibilityRole="button" onPress={() => setArranging(false)} style={styles.done}>
            <Text style={styles.doneText}>Done</Text>
          </Pressable>
        )}
      </View>
      <View style={styles.grid}>
        <Pressable accessibilityRole="button" onPress={onOpenAll} disabled={arranging} style={[{ width: size }, arranging && styles.dim]}>
          <FolderArt folder={{ id: "all", emoji: null, color: "all", coverUrl: null, covers: all.covers }} size={size} />
          <Text style={styles.name} numberOfLines={1}>
            Everything
          </Text>
          <Text style={styles.count}>{all.count ?? " "}</Text>
        </Pressable>
        {shown.map((f, i) => {
          const foot = shareFoot(f);
          const up = lifted === f.id;
          return (
            <Tile
              key={f.id}
              id={f.id}
              handlers={handlers}
              style={[
                { width: size },
                up && styles.lifted,
                up && { transform: [{ translateX: offset.x }, { translateY: offset.y }, { scale }] },
              ]}
            >
              <View onLayout={i === 0 ? (e) => setRowH(e.nativeEvent.layout.height) : undefined}>
                <Animated.View style={arranging && !up && !still ? { transform: [{ rotate: rockFor(i) }] } : undefined}>
                  <View style={up ? styles.liftShadow : undefined}>
                    <FolderArt folder={f} size={size} />
                  </View>
                </Animated.View>
              <View style={styles.nameRow}>
                {f.emoji ? <Text style={styles.emoji}>{f.emoji}</Text> : null}
                <Text style={[styles.name, styles.shrink]} numberOfLines={1}>
                  {f.name}
                </Text>
              </View>
              <View style={styles.footRow}>
                <Text style={styles.count}>{f.itemCount}</Text>
                {foot !== null ? (
                  <>
                    <Users size={11} color={palette.muted} style={styles.users} />
                    <Text style={[styles.count, styles.shrink]} numberOfLines={1}>
                      {foot}
                    </Text>
                  </>
                ) : null}
              </View>
              </View>
            </Tile>
          );
        })}
        {folders.length === 0 ? (
          <Pressable accessibilityRole="button" onPress={onNew} style={{ width: size }}>
            <View style={[styles.dashed, { width: size, height: size }]}>
              <Plus size={24} color={palette.muted} />
            </View>
            <Text style={[styles.name, styles.muted]}>New playlist</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { paddingHorizontal: 16, paddingTop: 16 },
  // mb-3 h-7, text-[13px] extrabold tracking-tight text-muted
  head: { height: 28, marginBottom: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  // rounded-pill bg-accent px-3.5 py-1 text-xs font-extrabold text-accent-ink
  done: { borderRadius: 999, backgroundColor: palette.accent, paddingHorizontal: 14, paddingVertical: 4 },
  doneText: { color: palette.accentInk, fontFamily: family.extrabold, fontSize: 12 },
  dim: { opacity: 0.6 },
  lifted: { zIndex: 20, elevation: 20 },
  // shadow-[0_24px_40px_-14px_rgb(0_0_0/0.9)]
  liftShadow: { borderRadius: 22, shadowColor: "#000000", shadowOffset: { width: 0, height: 24 }, shadowOpacity: 0.9, shadowRadius: 20, elevation: 16 },
  heading: { color: palette.muted, fontFamily: family.extrabold, fontSize: 13, letterSpacing: -0.33 },
  grid: { flexDirection: "row", flexWrap: "wrap", columnGap: 12, rowGap: 16 },
  // mt-2 text-[13px] bold
  nameRow: { marginTop: 8, flexDirection: "row", alignItems: "center", gap: 4, minWidth: 0 },
  name: { marginTop: 8, color: palette.foreground, fontFamily: family.bold, fontSize: 13 },
  shrink: { flexShrink: 1, marginTop: 0 },
  emoji: { fontSize: 13 },
  footRow: { flexDirection: "row", alignItems: "center", gap: 4, minWidth: 0 },
  users: { marginLeft: 2 },
  // aspect-square rounded-[22px] border-2 border-dashed border-border
  dashed: { borderRadius: 22, borderWidth: 2, borderStyle: "dashed", borderColor: palette.border, alignItems: "center", justifyContent: "center" },
  muted: { color: palette.muted },
  // text-[11px] tabular-nums text-muted
  count: { color: palette.muted, fontFamily: family.normal, fontSize: 11, fontVariant: ["tabular-nums"] },
});
