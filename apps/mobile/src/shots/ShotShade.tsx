import { StyleSheet, View } from "react-native";
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from "react-native-svg";
import { SHADE } from "@hypefy/core/shot-look";

/**
 * What darkens a Shot so its words and buttons can be read: the web's
 * data-shot-shade. Four layers, measured in core: the clip's own foot
 * melting into its tone, the top, the side the buttons are on, and the foot.
 */
export function ShotShade({ clip, tone, open }: { clip: number; tone: string; /** The caption is open, so the foot is taller. */ open: boolean }) {
  const { foot, top, side, melt } = SHADE;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Fade style={{ left: 0, right: 0, top: clip - melt, height: melt }} color={tone} id="melt" stops={[[0, 1], [1, 0]]} />
      <Fade style={{ left: 0, right: 0, top: 0, height: top.height }} id="top" stops={[[0, 0], [1, top.from]]} />
      {/* A circle on a 1:2 sheet, stretched: an ellipse without rx and ry, which only the native drawing knows. */}
      <Svg style={[styles.at, { right: 0, bottom: 0, width: side.width, height: side.height }]} width={side.width} height={side.height} viewBox="0 0 100 200" preserveAspectRatio="none">
        <Defs>
          <RadialGradient id="side" gradientUnits="userSpaceOnUse" cx="100" cy="100" r="100" fx="100" fy="100">
            <Stop offset="0" stopColor="#000000" stopOpacity={side.from} />
            <Stop offset="1" stopColor="#000000" stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100" height="200" fill="url(#side)" />
      </Svg>
      <Fade style={{ left: 0, right: 0, bottom: 0, height: open ? foot.openHeight : foot.height }} id="foot" stops={foot.stops} />
    </View>
  );
}

/** From the foot of its box up. */
function Fade({ style, color = "#000000", stops, id }: { style: object; color?: string; stops: readonly (readonly [number, number])[]; id: string }) {
  return (
    <Svg style={[styles.at, style]} width="100%" preserveAspectRatio="none">
      <Defs>
        <LinearGradient id={id} x1="0" y1="1" x2="0" y2="0">
          {stops.map(([at, a]) => (
            <Stop key={at} offset={at} stopColor={color} stopOpacity={a} />
          ))}
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  );
}

const styles = StyleSheet.create({ at: { position: "absolute" } });
