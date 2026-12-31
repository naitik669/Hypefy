import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Image } from "expo-image";
import { Gradient } from "@/onboarding/motion";
import adaPfp from "../../../../../public/onboarding/ada-pfp.webp";
import disc3 from "../../../../../public/onboarding/disc3.webp";
import disc5 from "../../../../../public/onboarding/disc5.webp";
import disc7 from "../../../../../public/onboarding/disc7.webp";
import disc9 from "../../../../../public/onboarding/disc9.webp";
import jayPost from "../../../../../public/onboarding/jay-post.jpg";
import leoPost from "../../../../../public/onboarding/leo-post.jpg";
import maya from "../../../../../public/onboarding/maya.webp";
import niaPost from "../../../../../public/onboarding/nia-post.jpg";
import postSample from "../../../../../public/onboarding/post-sample.jpg";

type Tile = [src: number, h: number, pos?: string];

/** The web's leaning wall of photos (flow/PhotoWall.tsx): same files, same order. No cats: his call, 23 Dec. */
const COLUMNS: { drop: number; tiles: Tile[] }[] = [
  { drop: 0, tiles: [[jayPost, 150], [maya, 220, "25%"], [disc5, 170], [disc3, 160]] },
  { drop: -50, tiles: [[niaPost, 190], [disc7, 230], [leoPost, 170], [disc3, 160]] },
  { drop: 20, tiles: [[disc9, 160], [postSample, 170], [adaPfp, 220, "30%"], [disc5, 190]] },
];

/** The wall behind the top of the screen, fading into it: FlowScreen's `top`. */
export function WallTop() {
  return (
    <View style={styles.top}>
      <PhotoWall style={styles.topWall} />
      <Gradient
        x2={0}
        y2={1}
        stops={[
          { offset: 0, color: "#0a0a0a", opacity: 0.25 },
          { offset: 0.4, color: "#0a0a0a", opacity: 0.3 },
          { offset: 1, color: "#0a0a0a", opacity: 1 },
        ]}
      />
    </View>
  );
}

export function PhotoWall({ scale = 1, style }: { scale?: number; style?: StyleProp<ViewStyle> }) {
  return (
    <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={[styles.wall, style]}>
      {COLUMNS.map((c, i) => (
        <View key={i} style={[styles.column, { marginTop: c.drop }]}>
          {c.tiles.map(([src, h, top], j) => (
            <Image key={j} source={src} contentFit="cover" contentPosition={{ left: "50%", top: (top ?? "40%") as `${number}%` }} style={[styles.tile, { height: h * scale }]} />
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  top: { height: 380, overflow: "hidden" },
  topWall: { left: -50, right: -50, top: -70 },
  wall: { position: "absolute", flexDirection: "row", gap: 10, transform: [{ rotate: "-7deg" }] },
  column: { flex: 1, gap: 10 },
  tile: { width: "100%", borderRadius: 20, backgroundColor: "#1a1a1a" },
});
