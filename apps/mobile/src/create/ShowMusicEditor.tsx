import { useEffect, useMemo, useRef, useState } from "react";
import { PanResponder, Pressable, StyleSheet, Text, View, type PanResponderInstance } from "react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import { clampStart, soundGraph } from "@hypefy/core/music-window";
import { MUSIC_LENGTHS, SONG_SPAN, type MusicPayload, type MusicStyle, type ShowLayer } from "@hypefy/core/show-layers";
import { lookFor } from "@hypefy/core/show-looks";
import { family, palette } from "@/theme";
import { StyleCarousel } from "@/create/StyleCarousel";
import { LayerBody, type LiveState } from "@/shows/LayerStack";
import { WHEEL, discWedges, wedge } from "@/shows/layers";
import { preview } from "@/music/preview";
import { grabOffset, startAt, tunedTrack } from "@/music/tune";

/**
 * A song on a Show, being arranged: the web's MusicEditor
 * (src/components/shows/MusicEditor.tsx). Its styles on the icon carousel,
 * and one line under it — how long it plays, as a squircle that opens to
 * 5–30 seconds, and the song as a sound graph with a window on it; drag the
 * window to the part that plays. The part plays while it is chosen.
 *
 * Forced by the platform: no arrow keys on the strip (there are none), and
 * the wheel's conic gradient is cut into wedges as everywhere else on the
 * phone. The backdrop blur behind the squircle and the strip is a plain
 * translucent fill: React Native has no backdrop-filter.
 */

/** The web's STYLE_NAME. */
export const MUSIC_STYLE_NAME: Record<MusicStyle, string> = {
  only: "Music only",
  type: "Type",
  banner: "Banner",
  cd: "CD",
  waves: "Waves",
  cover: "Cover",
};

/** The carousel's order: Music only first, Banner where the eye lands (web ORDER). */
export const MUSIC_STYLE_ORDER: MusicStyle[] = ["only", "type", "banner", "cd", "waves", "cover"];

/** How many bars the sound graph has (web: soundGraph(music.id, 52)). */
export const GRAPH_BARS = 52;

function StyleIcon({ style }: { style: MusicStyle }) {
  const c = "#ffffff";
  const cut = "#1f1f1f";
  switch (style) {
    case "only":
      return (
        <Svg width={26} height={26} viewBox="0 0 24 24">
          <Path fill={c} d="M8.5 6.2V16a3.5 3.5 0 1 1-2-3.2V4.8L21 2.5v4z" />
          <Path d="M2.5 3.5l18 18" stroke={c} strokeWidth={2.6} strokeLinecap="round" />
        </Svg>
      );
    case "type":
      return <Text style={styles.typeIcon}>Aa</Text>;
    case "banner":
      return (
        <Svg width={30} height={24} viewBox="0 0 30 24">
          <Rect x={1} y={4} width={28} height={16} rx={6} fill={c} />
          <Circle cx={9} cy={12} r={5.5} fill={cut} />
          <Circle cx={9} cy={12} r={1.6} fill={c} />
          <Rect x={17} y={9} width={8} height={2.4} rx={1.2} fill={cut} />
          <Rect x={17} y={13} width={5} height={2.4} rx={1.2} fill={cut} />
        </Svg>
      );
    case "cd":
      return (
        <Svg width={26} height={26} viewBox="0 0 24 24">
          <Circle cx={12} cy={12} r={10.5} fill={c} />
          <Circle cx={12} cy={12} r={3.2} fill={cut} />
          <Circle cx={12} cy={12} r={1.1} fill={c} />
        </Svg>
      );
    case "waves":
      return (
        <Svg width={26} height={24} viewBox="0 0 26 24">
          <Rect x={1} y={9} width={3.4} height={6} rx={1.7} fill={c} />
          <Rect x={6.2} y={5} width={3.4} height={14} rx={1.7} fill={c} />
          <Rect x={11.3} y={1.5} width={3.4} height={21} rx={1.7} fill={c} />
          <Rect x={16.4} y={6} width={3.4} height={12} rx={1.7} fill={c} />
          <Rect x={21.6} y={9} width={3.4} height={6} rx={1.7} fill={c} />
        </Svg>
      );
    case "cover":
      return (
        <Svg width={24} height={26} viewBox="0 0 24 26">
          <Rect x={2} y={1} width={20} height={24} rx={5} fill={c} />
          <Rect x={5} y={4} width={14} height={12} rx={3} fill={cut} />
          <Rect x={5} y={19} width={9} height={2.6} rx={1.3} fill={cut} />
        </Svg>
      );
  }
}

type StripNow = { start: number; length: number; width: number; music: MusicPayload; onChange: (payload: MusicPayload) => void };

/** The strip's gesture, made once; it reads the box when a finger moves, never during render. */
function useStripPan(now: { current: StripNow }): PanResponderInstance {
  const [pan] = useState(() => makeStripPan(now));
  return pan;
}

function makeStripPan(now: { current: StripNow }): PanResponderInstance {
  let offset = 0;
  let from = 0;
  const move = (x: number) => {
    const n = now.current;
    if (n.width <= 0) return;
    n.onChange({ ...n.music, start: startAt(x, offset, n.length, n.width) });
  };
  return PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => {
      const n = now.current;
      from = e.nativeEvent.locationX;
      offset = grabOffset(from, n.start, n.length, n.width);
      move(from);
    },
    onPanResponderMove: (_e, g) => move(from + g.dx),
  });
}

export function ShowMusicEditor({
  layer,
  live,
  onChange,
  onColour,
  onCancel,
  onDone,
  topInset,
  bottomInset,
}: {
  layer: ShowLayer;
  live: LiveState;
  onChange: (payload: MusicPayload) => void;
  onColour: () => void;
  onCancel: () => void;
  onDone: () => void;
  topInset: number;
  bottomInset: number;
}) {
  const music = layer.payload as MusicPayload;
  const style = music.style ?? "banner";
  const length = music.length ?? 15;
  const start = clampStart(music.start ?? 0, length);
  const [lengths, setLengths] = useState(false);
  const [width, setWidth] = useState(0);
  const bars = useMemo(() => soundGraph(music.id, GRAPH_BARS), [music.id]);

  const set = (patch: Partial<MusicPayload>) => onChange({ ...music, ...patch });

  // The part plays while it is being chosen, and stops when this closes.
  const trackKey = `${music.id}:${start}:${length}`;
  useEffect(() => {
    const track = tunedTrack({ ...music, start, length });
    if (track) preview.ensurePlaying(track, { loop: true, restart: true });
    // Only when the part changes, as the web's effect keys on it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackKey]);
  useEffect(() => () => preview.stop(), []);

  // The finger reads the latest values when it moves, never during render.
  const now = useRef<StripNow>({ start, length, width, music, onChange });
  useEffect(() => {
    now.current = { start, length, width, music, onChange };
  });
  const strip = useStripPan(now);

  return (
    <View style={styles.editor}>
      <View style={[styles.top, { top: topInset + 12 }]}>
        <Pressable accessibilityRole="button" onPress={onCancel} style={styles.cancel}>
          <Text style={styles.cancelText}>Cancel</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Change colour" onPress={onColour} style={({ pressed }) => [styles.wheel, pressed && styles.pressed]}>
          <Svg width={38} height={38} style={StyleSheet.absoluteFill}>
            {discWedges(42, WHEEL, 0).map((w) => (
              <Path key={w.from} d={wedge(19, w.from, w.to + 0.5)} fill={w.color} />
            ))}
          </Svg>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={onDone} style={({ pressed }) => [styles.done, pressed && styles.pressed]}>
          <Text style={styles.doneText}>Done</Text>
        </Pressable>
      </View>

      <View style={styles.stage} pointerEvents="none">
        {style === "only" ? (
          <View style={styles.onlyBox}>
            <Text style={styles.onlyTitle}>Music only</Text>
            <Text numberOfLines={1} style={styles.onlySub}>
              {music.title} plays · nothing on the picture
            </Text>
          </View>
        ) : (
          <View style={{ transform: [{ rotate: `${layer.rotation}deg` }, { scale: 1.15 }] }}>
            <LayerBody layer={layer} look={lookFor(layer.type, layer.look, layer.tint)} live={live} />
          </View>
        )}
      </View>

      <View style={[styles.carousel, { bottom: 120 + Math.max(28, bottomInset) }]}>
        <StyleCarousel
          label="Music sticker style"
          options={MUSIC_STYLE_ORDER.map((s) => ({ key: s, name: MUSIC_STYLE_NAME[s], icon: <StyleIcon style={s} /> }))}
          value={style}
          onChange={(next) => set({ style: next })}
        />
      </View>

      <View style={[styles.line, { bottom: Math.max(28, bottomInset) }]}>
        <View>
          {lengths && (
            <View accessibilityLabel="How long it plays" style={styles.lengths}>
              {MUSIC_LENGTHS.map((n) => (
                <Pressable
                  key={n}
                  accessibilityRole="button"
                  accessibilityState={{ selected: n === length }}
                  onPress={() => {
                    set({ length: n, start: clampStart(start, n) });
                    setLengths(false);
                  }}
                  style={[styles.lengthOption, n === length && styles.lengthOn]}
                >
                  <Text style={[styles.lengthText, n === length && styles.lengthTextOn]}>{n}s</Text>
                </Pressable>
              ))}
            </View>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Plays for ${length} seconds`}
            accessibilityState={{ expanded: lengths }}
            onPress={() => setLengths((o) => !o)}
            style={({ pressed }) => [styles.squircle, lengths && styles.squircleOn, pressed && styles.pressed]}
          >
            <Text style={[styles.squircleText, lengths && styles.squircleTextOn]}>{length}s</Text>
          </Pressable>
        </View>
        <View
          accessibilityRole="adjustable"
          accessibilityLabel="The part that plays"
          accessibilityValue={{ min: 0, max: SONG_SPAN - length, now: start, text: `From ${start} seconds` }}
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          style={styles.strip}
          {...strip.panHandlers}
        >
          <View pointerEvents="none" style={styles.bars}>
            {bars.map((h, i) => {
              const t = (i / bars.length) * SONG_SPAN;
              const inside = t >= start && t < start + length;
              return <View key={i} style={[styles.bar, { height: Math.round(h * 62), backgroundColor: inside ? "#ffffff" : "rgba(255,255,255,0.45)" }]} />;
            })}
          </View>
          <View
            pointerEvents="none"
            style={[styles.window, { left: `${(start / SONG_SPAN) * 100}%`, width: `${(length / SONG_SPAN) * 100}%` }]}
          />
        </View>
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
  // absolute inset-0 z-40 bg-black/25
  editor: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, zIndex: 40, backgroundColor: "rgba(0, 0, 0, 0.25)" },
  // absolute inset-x-2.5 top-3 flex items-center justify-between
  top: { position: "absolute", left: 10, right: 10, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  cancel: { height: 44, paddingHorizontal: 8, justifyContent: "center" },
  cancelText: { fontSize: 15, fontFamily: family.extrabold, color: "#fff", ...SHADOW },
  // h-11 w-11 rounded-[15px] border-[3px] border-white
  wheel: { width: 44, height: 44, borderRadius: 15, borderWidth: 3, borderColor: "#fff", overflow: "hidden" },
  done: { height: 40, borderRadius: 14, backgroundColor: palette.accent, paddingHorizontal: 18, alignItems: "center", justifyContent: "center" },
  doneText: { fontSize: 15, fontFamily: family.extrabold, color: palette.accentInk },
  pressed: { transform: [{ scale: 0.92 }] },
  // absolute inset-x-0 top-[34%] flex justify-center
  stage: { position: "absolute", left: 0, right: 0, top: "34%", alignItems: "center" },
  onlyBox: { alignItems: "center", gap: 8 },
  onlyTitle: { fontSize: 26, fontFamily: family.extrabold, color: "#fff", ...SHADOW },
  onlySub: { maxWidth: 300, fontSize: 13, fontFamily: family.bold, color: "rgba(255,255,255,0.85)", ...SHADOW },
  typeIcon: { fontSize: 21, fontFamily: family.extrabold, letterSpacing: -1.26, color: "#fff" },
  carousel: { position: "absolute", left: 0, right: 0 },
  // absolute inset-x-3.5 flex items-center gap-2.5
  line: { position: "absolute", left: 14, right: 14, flexDirection: "row", alignItems: "center", gap: 10 },
  // absolute bottom-[86px] left-0 w-[72px] flex-col gap-0.5 rounded-[18px] bg-neutral-900/80 p-1.5
  lengths: { position: "absolute", bottom: 86, left: 0, width: 72, gap: 2, borderRadius: 18, backgroundColor: "rgba(23,23,23,0.8)", padding: 6 },
  // h-10 rounded-xl text-sm font-extrabold
  lengthOption: { height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  lengthOn: { backgroundColor: "#fff" },
  lengthText: { fontSize: 14, fontFamily: family.extrabold, color: "#fff" },
  lengthTextOn: { color: "#000" },
  // h-[76px] w-[58px] rounded-[20px] bg-white/20
  squircle: { width: 58, height: 76, borderRadius: 20, backgroundColor: "rgba(255,255,255,0.2)", alignItems: "center", justifyContent: "center" },
  squircleOn: { backgroundColor: "#fff" },
  squircleText: { fontSize: 14, fontFamily: family.extrabold, color: "#fff" },
  squircleTextOn: { color: "#000" },
  // relative h-[76px] flex-1 overflow-hidden rounded-[20px] bg-white/[0.14]
  strip: { flex: 1, height: 76, borderRadius: 20, overflow: "hidden", backgroundColor: "rgba(255,255,255,0.14)" },
  // absolute inset-0 flex items-center justify-between px-2
  bars: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8 },
  bar: { width: 3, borderRadius: 2 },
  // absolute bottom-[5px] top-[5px] rounded-[15px] border-[3px] border-accent
  window: { position: "absolute", top: 5, bottom: 5, borderRadius: 15, borderWidth: 3, borderColor: palette.accent },
});
