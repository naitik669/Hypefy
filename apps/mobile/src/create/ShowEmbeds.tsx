import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import { Film, Image as ImageIcon, Repeat2, X } from "lucide-react-native";
import type { EmbedStyle, PostPayload, ShotPayload, ShowLayer } from "@hypefy/core/show-layers";
import { lookFor } from "@hypefy/core/show-looks";
import { supabase } from "@/supabase";
import { family, palette, type } from "@/theme";
import { EmptyNote } from "@/settings/controls";
import { StyleCarousel } from "@/create/StyleCarousel";
import { EmbedSticker } from "@/shows/EmbedSticker";
import { loadMine, type EmbedChoice, type EmbedState } from "@/shows/embeds";

/**
 * Embedding one of your own posts or Shots on a Show: the web's EmbedSheet
 * (src/components/shows/ShowWidgetPickers.tsx) and EmbedEditor
 * (src/components/shows/EmbedEditor.tsx).
 *
 * Forced by the platform: the sheet closes from its X or a tap above it
 * (the web's BottomSheet also drags). Not on the phone: your Spotlight
 * page, first in the web's list, because the phone has no Spotlight.
 */

export function EmbedSheet({
  onClose,
  onPick,
  bottomInset,
}: {
  onClose: () => void;
  onPick: (choice: EmbedChoice) => void;
  bottomInset: number;
}) {
  const [mine, setMine] = useState<EmbedChoice[] | null>(null);

  useEffect(() => {
    let dropped = false;
    void (async () => {
      const auth = await supabase.auth.getUser();
      const me = auth.data.user?.id ?? null;
      const found = await loadMine(supabase as never, me);
      if (!dropped) setMine(found);
    })();
    return () => {
      dropped = true;
    };
  }, []);

  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable accessibilityLabel="Close" onPress={onClose} style={styles.veil} />
      <View style={[styles.sheet, { paddingBottom: Math.max(12, bottomInset) + 12 }]}>
        <View style={styles.handle}>
          <View style={styles.grip} />
          <View style={styles.titleRow}>
            <Text style={styles.title}>Embed something of yours</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.x}>
              <X size={18} color={palette.muted} />
            </Pressable>
          </View>
        </View>
        <ScrollView>
          <Text style={styles.note}>One per Show — picking another swaps it.</Text>
          <View style={styles.body}>
            {mine === null && <Text style={styles.finding}>Finding them…</Text>}
            {mine !== null && mine.length === 0 && (
              <EmptyNote full icon={ImageIcon} title="Nothing to embed yet" text="Post something or shoot a Shot, then it can go on a Show." />
            )}
            {mine !== null && mine.length > 0 && (
              <View style={styles.grid}>
                {mine.map((item) => (
                  <View key={`${item.kind}-${item.id}`} style={styles.cell}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={item.caption || (item.kind === "shot" ? "Shot" : "Post")}
                      onPress={() => {
                        onPick(item);
                        onClose();
                      }}
                      style={({ pressed }) => [styles.tile, pressed && styles.pressed]}
                    >
                      {item.thumb ? (
                        <Image alt="" source={{ uri: item.thumb }} style={StyleSheet.absoluteFill} contentFit="cover" />
                      ) : (
                        <View style={styles.noThumb}>
                          {item.kind === "shot" ? <Film size={20} color={palette.muted} /> : <ImageIcon size={20} color={palette.muted} />}
                        </View>
                      )}
                      {item.kind === "shot" && (
                        <View style={styles.badge}>
                          <Text style={styles.badgeText}>SHOT</Text>
                        </View>
                      )}
                    </Pressable>
                  </View>
                ))}
              </View>
            )}
          </View>
        </ScrollView>
      </View>
    </View>
  );
}

/** The web's four style icons, drawn in white with the dark cut-outs. */
function StyleIcon({ style }: { style: EmbedStyle }) {
  const c = "#ffffff";
  const cut = "#1f1f1f";
  if (style === "card")
    return (
      <Svg width={24} height={26} viewBox="0 0 24 26">
        <Rect x={2} y={1} width={20} height={24} rx={5} fill={c} />
        <Rect x={5} y={6} width={14} height={12} rx={3} fill={cut} />
        <Rect x={5} y={2.8} width={7} height={2} rx={1} fill={cut} />
      </Svg>
    );
  if (style === "tall")
    return (
      <Svg width={20} height={28} viewBox="0 0 20 28">
        <Rect x={1} y={1} width={18} height={26} rx={5} fill={c} />
        <Path d="M8 10v8l6-4z" fill={cut} />
      </Svg>
    );
  if (style === "compact")
    return (
      <Svg width={28} height={20} viewBox="0 0 28 20">
        <Rect x={1} y={2} width={26} height={16} rx={6} fill={c} />
        <Rect x={4} y={5} width={10} height={10} rx={3} fill={cut} />
        <Rect x={16} y={7} width={8} height={2.4} rx={1.2} fill={cut} />
        <Rect x={16} y={11} width={5} height={2.4} rx={1.2} fill={cut} />
      </Svg>
    );
  return (
    <Svg width={26} height={26} viewBox="0 0 24 24">
      <Circle cx={12} cy={12} r={10.5} fill={c} />
      <Path d="M10 8.5v7l5.5-3.5z" fill={cut} />
    </Svg>
  );
}

/** The web's STYLES, in its order and with its names. */
export const EMBED_STYLE_OPTIONS: { key: EmbedStyle; name: string }[] = [
  { key: "card", name: "Card" },
  { key: "tall", name: "Tall · plays like a reel" },
  { key: "compact", name: "Compact" },
  { key: "bubble", name: "Bubble" },
];

/**
 * A post or Shot on a Show, being styled: its styles on the icon carousel,
 * and Swap for a different one — a Show carries one, so picking another
 * replaces it.
 */
export function EmbedEditor({
  layer,
  embeds,
  onStyle,
  onSwap,
  onCancel,
  onDone,
  topInset,
  bottomInset,
}: {
  layer: ShowLayer;
  embeds: Record<string, EmbedState>;
  onStyle: (style: EmbedStyle) => void;
  onSwap: () => void;
  onCancel: () => void;
  onDone: () => void;
  topInset: number;
  bottomInset: number;
}) {
  const payload = layer.payload as PostPayload | ShotPayload;
  const style = payload.style ?? (layer.type === "shot" ? "tall" : "card");
  return (
    <View style={styles.editor}>
      <View style={[styles.editorTop, { top: topInset + 12 }]}>
        <Pressable accessibilityRole="button" onPress={onCancel} style={styles.cancel}>
          <Text style={styles.cancelText}>Cancel</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={onSwap} style={styles.swap}>
          <Repeat2 size={18} strokeWidth={2.6} color="#fff" />
          <Text style={styles.swapText}>Swap</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={onDone} style={({ pressed }) => [styles.done, pressed && styles.pressed]}>
          <Text style={styles.doneText}>Done</Text>
        </Pressable>
      </View>

      <View style={styles.editorStage} pointerEvents="none">
        <View style={{ transform: [{ rotate: `${layer.rotation}deg` }] }}>
          <EmbedSticker layer={layer} look={lookFor(layer.type, layer.look, layer.tint)} embed={embeds[layer.id]} editing />
        </View>
      </View>

      <View style={[styles.editorFoot, { bottom: Math.max(32, bottomInset) }]}>
        <StyleCarousel
          label="Embed style"
          options={EMBED_STYLE_OPTIONS.map((o) => ({ ...o, icon: <StyleIcon style={o.key} /> }))}
          value={style}
          onChange={onStyle}
        />
        <Text style={styles.editorNote}>One post or Shot per Show. Picking another swaps this one.</Text>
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
  veil: { flex: 1, backgroundColor: "rgba(0, 0, 0, 0.7)" },
  // size="tall": most of the screen
  sheet: { maxHeight: "88%", borderTopLeftRadius: 24, borderTopRightRadius: 24, borderTopWidth: 1, borderColor: palette.border, backgroundColor: palette.elevated },
  handle: { paddingHorizontal: 20, paddingBottom: 8, paddingTop: 12 },
  grip: { alignSelf: "center", width: 40, height: 6, borderRadius: 3, backgroundColor: palette.border, marginBottom: 12 },
  titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  title: { fontSize: type.base, fontFamily: family.bold, color: palette.foreground },
  x: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  // px-4 pb-3 text-xs text-muted
  note: { paddingHorizontal: 16, paddingBottom: 12, fontSize: type.xs, fontFamily: family.normal, color: palette.muted },
  body: { paddingHorizontal: 16, paddingBottom: 16 },
  // py-10 text-center text-sm text-muted
  finding: { paddingVertical: 40, textAlign: "center", fontSize: type.sm, fontFamily: family.normal, color: palette.muted },
  // grid grid-cols-3 gap-2
  grid: { flexDirection: "row", flexWrap: "wrap", marginHorizontal: -4, rowGap: 8 },
  cell: { width: "33.333%", paddingHorizontal: 4 },
  // aspect-square overflow-hidden rounded-xl bg-surface
  tile: { aspectRatio: 1, borderRadius: 12, overflow: "hidden", backgroundColor: palette.surface },
  noThumb: { flex: 1, alignItems: "center", justifyContent: "center" },
  // absolute right-1.5 top-1.5 rounded-pill bg-black/60 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider
  badge: { position: "absolute", right: 6, top: 6, borderRadius: 999, backgroundColor: "rgba(0, 0, 0, 0.6)", paddingHorizontal: 6, paddingVertical: 2 },
  badgeText: { fontSize: 9, fontFamily: family.bold, letterSpacing: 0.45, color: "#fff" },
  pressed: { transform: [{ scale: 0.95 }] },
  // absolute inset-0 z-40 bg-black/25
  editor: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, zIndex: 40, backgroundColor: "rgba(0, 0, 0, 0.25)" },
  // absolute inset-x-2.5 top-3 flex items-center justify-between
  editorTop: { position: "absolute", left: 10, right: 10, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  // h-11 px-2 text-[15px] font-extrabold
  cancel: { height: 44, paddingHorizontal: 8, justifyContent: "center" },
  cancelText: { fontSize: 15, fontFamily: family.extrabold, color: "#fff", ...SHADOW },
  // h-10 gap-1.5 px-2 text-[14px] font-extrabold
  swap: { height: 40, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 8 },
  swapText: { fontSize: 14, fontFamily: family.extrabold, color: "#fff", ...SHADOW },
  // h-10 rounded-[14px] bg-accent px-[18px] text-[15px] font-extrabold text-accent-ink
  done: { height: 40, borderRadius: 14, backgroundColor: palette.accent, paddingHorizontal: 18, alignItems: "center", justifyContent: "center" },
  doneText: { fontSize: 15, fontFamily: family.extrabold, color: palette.accentInk },
  // absolute inset-x-0 top-[16%] flex justify-center
  editorStage: { position: "absolute", left: 0, right: 0, top: "16%", alignItems: "center" },
  editorFoot: { position: "absolute", left: 0, right: 0 },
  // mt-2 text-center text-xs font-semibold text-white/85
  editorNote: { marginTop: 8, textAlign: "center", fontSize: 12, fontFamily: family.semibold, color: "rgba(255,255,255,0.85)", ...SHADOW },
});
