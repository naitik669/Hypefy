import { useMemo, useState } from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";
import Svg, { Defs, LinearGradient, Pattern, RadialGradient, Rect, Stop } from "react-native-svg";
import { linearLine, readPaint, type GradientStop, type PaintLayer } from "@hypefy/core/css-paint";

/**
 * A CSS background from the chat-look catalogue, drawn behind whatever
 * sits on top of it.
 *
 * Platform difference, kept here: the web hands these strings to CSS
 * `background:`. React Native has no CSS backgrounds, so core css-paint
 * reads the string into layers and this draws them with react-native-svg,
 * last layer first so the first ends up on top, as CSS stacks them.
 * A plain colour needs no SVG and gets a backgroundColor.
 *
 * `clip` is the shape to paint inside (border radii): the painting is
 * clipped to it without clipping the caller, so decorations that hang
 * over a bubble's edge still show.
 */
export function Paint({ css, clip }: { css: string; clip?: ViewStyle }) {
  const layers = useMemo(() => readPaint(css), [css]);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);

  const only = layers.length === 1 ? layers[0] : null;
  if (only?.kind === "color") {
    return (
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, clip, { backgroundColor: only.color, opacity: only.opacity }]}
      />
    );
  }

  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, clip, styles.clip]}
      onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      {size && size.w > 0 && size.h > 0 && (
        <Svg width={size.w} height={size.h}>
          <Defs>{layers.map((l, i) => def(l, `p${i}`, size.w, size.h))}</Defs>
          {[...layers].reverse().map((l, ri) => {
            const i = layers.length - 1 - ri;
            return l.kind === "color" ? (
              <Rect key={i} width={size.w} height={size.h} fill={l.color} fillOpacity={l.opacity} />
            ) : (
              <Rect key={i} width={size.w} height={size.h} fill={`url(#p${i})`} />
            );
          })}
        </Svg>
      )}
    </View>
  );
}

function stops(list: GradientStop[]) {
  return list.map((s, i) => <Stop key={i} offset={s.offset} stopColor={s.color} stopOpacity={s.opacity} />);
}

function def(l: PaintLayer, id: string, w: number, h: number) {
  if (l.kind === "linear") {
    const line = linearLine(l.angle, w, h);
    return (
      <LinearGradient key={id} id={id} gradientUnits="userSpaceOnUse" {...line}>
        {stops(l.stops)}
      </LinearGradient>
    );
  }
  if (l.kind === "radial") {
    const rx = l.rx.unit === "%" ? l.rx.value * w : l.rx.value;
    const ry = l.ry.unit === "%" ? l.ry.value * h : l.ry.value;
    return (
      <RadialGradient key={id} id={id} gradientUnits="userSpaceOnUse" cx={l.cx * w} cy={l.cy * h} fx={l.cx * w} fy={l.cy * h} rx={rx} ry={ry}>
        {stops(l.stops)}
      </RadialGradient>
    );
  }
  if (l.kind === "bands") {
    // One period of bands stacked downward (CSS 180deg), turned to the
    // layer's angle; the pattern repeats it across the whole box.
    return (
      <Pattern
        key={id}
        id={id}
        patternUnits="userSpaceOnUse"
        width={l.period}
        height={l.period}
        patternTransform={`rotate(${l.angle - 180})`}
      >
        {l.bands.map((b, i) => (
          <Rect key={i} x={0} y={b.from} width={l.period} height={b.to - b.from} fill={b.color} fillOpacity={b.opacity} />
        ))}
      </Pattern>
    );
  }
  return null;
}

const styles = StyleSheet.create({
  clip: { overflow: "hidden" },
});
