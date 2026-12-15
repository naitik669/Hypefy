import { useId, useState, type ReactNode } from "react";
import { StyleSheet, View, type LayoutChangeEvent } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import type { LookStyle } from "@hypefy/core/show-looks";
import { family } from "@/theme";
import { boxStyle, textStyle } from "@/shows/look-style";

/**
 * A look's plate and words as native views, shared by every Show layer the
 * phone draws (LayerStack, the poll and question stickers). Moved out of
 * LayerStack.tsx unchanged.
 */

const WHITE = "#ffffff";

/** The font for a weight: the family has one face per weight. */
export function face(weight: number | undefined): string {
  if (weight === 800) return family.extrabold;
  if (weight === 700) return family.bold;
  return family.normal;
}

/** A look's words, as native text, white where the look leaves it to the screen. */
export function ink(css: LookStyle, size: number, extra?: object): object {
  return { color: WHITE, fontFamily: face(css.fontWeight), fontSize: size, ...textStyle(css), ...extra };
}

/** A look's box: its fill (or gradient), border, corner, padding and shadow. */
export function Plate({ css, style, children }: { css: LookStyle; style?: object; children: ReactNode }) {
  const native = boxStyle(css);
  const id = useId().replace(/:/g, "");
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const needsSize = native.gradient !== null || native.radiusShare !== null;
  const shared = native.radiusShare !== null && size ? native.radiusShare * Math.min(size.w, size.h) : null;
  const corner = shared ?? (typeof native.style.borderRadius === "number" ? native.style.borderRadius : 0);
  return (
    <View
      onLayout={
        needsSize
          ? (e: LayoutChangeEvent) => {
              const { width: w, height: h } = e.nativeEvent.layout;
              setSize((was) => (was && was.w === w && was.h === h ? was : { w, h }));
            }
          : undefined
      }
      style={[native.style, shared !== null && { borderRadius: shared }, native.gradient && { overflow: "hidden" }, style]}
    >
      {native.gradient && size && (
        <Svg width={size.w} height={size.h} style={StyleSheet.absoluteFill}>
          <Defs>
            <LinearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={native.gradient.from} />
              <Stop offset="1" stopColor={native.gradient.to} />
            </LinearGradient>
          </Defs>
          <Rect width={size.w} height={size.h} rx={corner} fill={`url(#g${id})`} />
        </Svg>
      )}
      {children}
    </View>
  );
}

