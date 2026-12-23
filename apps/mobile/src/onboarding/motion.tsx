import { StyleSheet } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";

/**
 * A CSS gradient, as SVG.
 *
 * React Native has no gradient of its own, and react-native-svg is already
 * linked for the icons. It fills its parent, so the parent's size is the gradient's size and no
 * dimension is restated here. Each stop carries its own opacity because SVG
 * has no `transparent` keyword stop that interpolates the way CSS's does.
 */
export function Gradient({
  x2,
  y2,
  stops,
}: {
  x2: number;
  y2: number;
  stops: ReadonlyArray<{ offset: number; color: string; opacity: number }>;
}) {
  const id = `g${x2}${y2}${stops.length}${stops[0].color.slice(1)}${stops[0].opacity}`;
  return (
    <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2={String(x2)} y2={String(y2)}>
          {stops.map((s) => (
            <Stop
              key={s.offset}
              offset={String(s.offset)}
              stopColor={s.color}
              stopOpacity={String(s.opacity)}
            />
          ))}
        </LinearGradient>
      </Defs>
      <Rect width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  );
}
