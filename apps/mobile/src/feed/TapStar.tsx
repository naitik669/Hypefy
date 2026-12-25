import { StyleSheet, View } from "react-native";
import { useReducedMotion } from "@/motion/reduce";
import { HypeParticles, HypePop } from "./HypeFx";

/** The big star over a picture tapped twice, and the stars that fly from it. `n` counts the pairs of taps; 0 is none yet. */
export function TapStar({ n, size }: { n: number; size?: number }) {
  const still = useReducedMotion();
  if (n === 0 || still) return null;
  return (
    <View key={n} pointerEvents="none" style={styles.over}>
      <HypePop size={size} />
      <HypeParticles size={16} />
    </View>
  );
}

const styles = StyleSheet.create({
  over: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
});
