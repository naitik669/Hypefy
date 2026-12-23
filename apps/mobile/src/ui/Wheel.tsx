import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Animated,
  Pressable,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
} from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { family, palette } from "@/theme";
import { snapIndex } from "@/ui/snap";

/**
 * The scroll-wheel dates and times are picked on: the web's WheelColumn and
 * WheelFrame (src/components/ui/Wheel.tsx). Whatever row sits under the
 * centre band is the value, so scrolling and tapping are the same gesture,
 * and rows fade and shrink with distance from the centre.
 *
 * Forced by the platform:
 * - The web snaps with CSS scroll-snap and commits 110ms after the last
 *   scroll event; here the ScrollView snaps by itself (snapToInterval) and
 *   the value is committed when the scroll comes to rest.
 * - The falloff is an interpolation on the native scroll position rather
 *   than styles written to each row every frame. The curve is the web's at
 *   whole rows: 1, 0.4, 0.16, then a 0.07 floor; scale 1, 0.9, 0.82.
 */

/** Pixels per row. The band is exactly one row tall. */
export const WHEEL_ITEM_H = 44;
/** Rows visible at once. Odd, so one sits centred. */
export const WHEEL_VISIBLE = 5;

const PAD = ((WHEEL_VISIBLE - 1) / 2) * WHEEL_ITEM_H;

export type WheelOption = { value: number; label: string };

/** The row at a scroll offset, kept inside the list. */
function rowAt(offset: number, count: number): number {
  return snapIndex(offset, WHEEL_ITEM_H, count);
}

export function WheelColumn({
  options,
  value,
  onChange,
  label,
  align = "center",
}: {
  options: WheelOption[];
  value: number;
  onChange: (next: number) => void;
  label: string;
  align?: "center" | "left" | "right";
}) {
  const scroll = useRef<ScrollViewInstance>(null);
  const found = options.findIndex((o) => o.value === value);
  const index = found < 0 ? 0 : found;
  const [y] = useState(() => new Animated.Value(index * WHEEL_ITEM_H));
  const [centred, setCentred] = useState(index);
  /** The row last written or read, so our own scroll is not fed back in. */
  const committed = useRef(index);

  // Re-align only when the value changed from outside (31 clamped to 28).
  useEffect(() => {
    if (index === committed.current) return;
    committed.current = index;
    scroll.current?.scrollTo({ y: index * WHEEL_ITEM_H, animated: false });
  }, [index]);

  function settle(e: NativeSyntheticEvent<NativeScrollEvent>) {
    const i = rowAt(e.nativeEvent.contentOffset.y, options.length);
    setCentred(i);
    if (i === committed.current) return;
    committed.current = i;
    const next = options[i];
    if (next && next.value !== value) onChange(next.value);
  }

  function select(i: number) {
    committed.current = i;
    setCentred(i);
    scroll.current?.scrollTo({ y: i * WHEEL_ITEM_H, animated: true });
    const next = options[i];
    if (next && next.value !== value) onChange(next.value);
  }

  const justify = align === "left" ? styles.left : align === "right" ? styles.right : styles.centre;

  return (
    <Animated.ScrollView
      ref={scroll}
      accessibilityLabel={label}
      style={styles.column}
      contentOffset={{ x: 0, y: index * WHEEL_ITEM_H }}
      // contentOffset can be dropped when it is set before the rows are laid
      // out, which would open the drum on its first row, not on its value.
      onLayout={() => scroll.current?.scrollTo({ y: committed.current * WHEEL_ITEM_H, animated: false })}
      showsVerticalScrollIndicator={false}
      snapToInterval={WHEEL_ITEM_H}
      decelerationRate="fast"
      nestedScrollEnabled
      scrollEventThrottle={16}
      onScroll={Animated.event([{ nativeEvent: { contentOffset: { y } } }], {
        useNativeDriver: true,
        listener: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
          const near = rowAt(e.nativeEvent.contentOffset.y, options.length);
          setCentred((was) => (was === near ? was : near));
        },
      })}
      onMomentumScrollEnd={settle}
      onScrollEndDrag={(e) => {
        // A drag that ends without a fling has no momentum end to wait for.
        if (Math.abs(e.nativeEvent.velocity?.y ?? 0) < 0.05) settle(e);
      }}
    >
      <View style={{ height: PAD }} />
      {options.map((o, i) => {
        const at = i * WHEEL_ITEM_H;
        const span = [at - 3 * WHEEL_ITEM_H, at - 2 * WHEEL_ITEM_H, at - WHEEL_ITEM_H, at, at + WHEEL_ITEM_H, at + 2 * WHEEL_ITEM_H, at + 3 * WHEEL_ITEM_H];
        const opacity = y.interpolate({ inputRange: span, outputRange: [0.07, 0.16, 0.4, 1, 0.4, 0.16, 0.07], extrapolate: "clamp" });
        const scale = y.interpolate({ inputRange: span, outputRange: [0.82, 0.82, 0.9, 1, 0.9, 0.82, 0.82], extrapolate: "clamp" });
        const on = i === centred;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => select(i)}
            style={[styles.row, justify]}
          >
            <Animated.Text style={[on ? styles.on : styles.off, { opacity, transform: [{ scale }] }]}>{o.label}</Animated.Text>
          </Pressable>
        );
      })}
      <View style={{ height: PAD }} />
    </Animated.ScrollView>
  );
}

/** The band that marks the centre row, and the feather above and below. */
export function WheelFrame({ children }: { children: ReactNode }) {
  return (
    <View style={styles.frame}>
      <View pointerEvents="none" style={styles.band} />
      <View style={styles.drums}>{children}</View>
      <Svg pointerEvents="none" style={StyleSheet.absoluteFill} width="100%" height="100%" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id="wheelFeather" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0.02" stopColor={palette.elevated} stopOpacity={1} />
            <Stop offset="0.3" stopColor={palette.elevated} stopOpacity={0} />
            <Stop offset="0.7" stopColor={palette.elevated} stopOpacity={0} />
            <Stop offset="0.98" stopColor={palette.elevated} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#wheelFeather)" />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { position: "relative", marginTop: 4 },
  // absolute inset-x-0 top-1/2 -translate-y-1/2 rounded-xl border border-accent/35 bg-accent/[0.10]
  band: {
    position: "absolute",
    left: 0,
    right: 0,
    top: PAD,
    height: WHEEL_ITEM_H,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(163, 230, 53, 0.35)",
    backgroundColor: "rgba(163, 230, 53, 0.10)",
  },
  drums: { flexDirection: "row" },
  column: { flex: 1, height: WHEEL_VISIBLE * WHEEL_ITEM_H },
  row: { height: WHEEL_ITEM_H, flexDirection: "row", alignItems: "center" },
  centre: { justifyContent: "center" },
  left: { justifyContent: "flex-start", paddingLeft: 20 },
  right: { justifyContent: "flex-end", paddingRight: 20 },
  // text-[19px] font-extrabold text-foreground / text-[17px] font-semibold text-muted
  on: { fontSize: 19, fontFamily: family.extrabold, color: palette.foreground, fontVariant: ["tabular-nums"] },
  off: { fontSize: 17, fontFamily: family.semibold, color: palette.muted, fontVariant: ["tabular-nums"] },
});
