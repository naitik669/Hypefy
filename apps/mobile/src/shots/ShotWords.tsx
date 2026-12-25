import { StyleSheet, View } from "react-native";
import { shotFrame, shotLayers } from "@hypefy/core/shot-layers";
import { EMPTY_STICKER_STATE } from "@hypefy/core/show-stickers";
import { LayerStack, type LiveState } from "@/shows/LayerStack";

/** Drawn, not answered: a Shot carries only words and emoji. */
const DRAWN_ONLY: LiveState = {
  showId: "",
  polls: {},
  answers: {},
  stickers: EMPTY_STICKER_STATE,
  isAuthor: false,
  hyped: false,
  onHype: () => {},
  preview: true,
};

/**
 * The words and emoji placed on a Shot, over its video: the web's
 * ShotLayers, in the same 9:16 box centred in the page. Never takes a tap.
 */
export function ShotWords({ layers, width, height }: { layers: unknown; width: number; height: number }) {
  const kept = shotLayers(layers);
  if (kept.length === 0) return null;
  const frame = shotFrame(width, height);
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.centre]} aria-hidden>
      <View style={[styles.box, frame]}>
        <LayerStack layers={kept} frame={frame} live={DRAWN_ONLY} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  centre: { alignItems: "center", justifyContent: "center" },
  box: { overflow: "hidden" },
});
