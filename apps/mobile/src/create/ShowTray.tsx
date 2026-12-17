import { useState, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View, type LayoutChangeEvent } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { AMBIENT_LOOK, MAX_LAYERS, type LayerType, type ShowLayer } from "@hypefy/core/show-layers";
import { lookFor } from "@hypefy/core/show-looks";
import { EMPTY_STICKER_STATE } from "@hypefy/core/show-stickers";
import { LayerBody, type LiveState } from "@/shows/LayerStack";
import { EMOJI, type CardKey } from "@/create/arrange";
import { family } from "@/theme";

/**
 * Everything that can go on a Show, as a pinboard on glass: the web's
 * StickerTray (src/components/shows/StickerTray.tsx). The photo stays in
 * view behind it, and tapping the photo puts it away.
 *
 * Each tile is the sticker itself, drawn by the same LayerBody that draws
 * it on the Show, shrunk and tilted, with its name under it.
 *
 * Not on the phone yet, and so not on this tray: Music, with the songs
 * step. The web's "Post, Shot or page" tile is "Post or Shot" here: the
 * phone has no Spotlight page to embed. The Recent row
 * waits on a place to keep it: the web keeps it in localStorage and the
 * phone has no synchronous store.
 *
 * Forced by the platform:
 * - The sheet is a dark fill, not the web's backdrop blur: Android's blur
 *   view is not proven on a device here, and a sheet that might not blur
 *   is better as one that reads the same everywhere.
 * - CSS zoom shrinks a tile and lays out around what is seen; here the
 *   sticker is measured at full size and drawn scaled inside a box of the
 *   shrunk size (Shrunk), which is the same picture.
 */

/** The tags a tile can place now. */
export type TagKey = "time" | "mention" | "link" | "location" | "hashtag" | "sticker";
/** The board's own two: one of your posts or Shots, and your Hype card. */
export type YoursKey = "embed" | "hypecard";
/** Anything a tile on this tray places. */
export type TrayKey = TagKey | CardKey | YoursKey;

type Tile<K extends TrayKey = TrayKey> = { key: K; label: string; layer: ShowLayer; zoom: number; tilt: number };

function sample(type: LayerType, payload: ShowLayer["payload"], look = 0, id = `tray-${type}`): ShowLayer {
  // Never Ambient here: there is no photo behind the tray to take it from.
  return { id, type, x: 0.5, y: 0.5, scale: 1, rotation: 0, look: look === AMBIENT_LOOK ? 0 : look, payload } as ShowLayer;
}

const SOON = new Date(Date.now() + (2 * 24 + 4) * 3600_000).toISOString();

/** The web's ASK_AND_PLAY and HYPE_AND_PLAN, with their samples, colours, sizes and tilts. */
const CARDS: Tile<CardKey>[] = [
  { key: "poll", label: "Poll", layer: sample("poll", { question: "Which one?", options: ["This", "That"] }, 3), zoom: 0.6, tilt: -4 },
  { key: "quiz", label: "Quiz", layer: sample("quiz", { question: "Guess my age?", options: ["19", "22"], answer: 0 }, 0), zoom: 0.6, tilt: 3 },
  { key: "question", label: "Question", layer: sample("question", { prompt: "Ask me anything" }, 7), zoom: 0.6, tilt: -3 },
  { key: "slider", label: "Hype slider", layer: sample("slider", { prompt: "How hyped are you?" }, 1), zoom: 0.6, tilt: 3 },
  { key: "countdown", label: "Countdown", layer: sample("countdown", { title: "Trip to Goa", at: SOON }, 6), zoom: 0.58, tilt: -4 },
  { key: "addyours", label: "Add yours", layer: sample("addyours", { prompt: "Your desk setup" }, 3), zoom: 0.62, tilt: 4 },
  {
    key: "hypemeter",
    label: "Hype meter",
    layer: sample("slider", { prompt: "How hyped are you?", hype: true }, 0, "tray-hypemeter"),
    zoom: 0.6,
    tilt: -3,
  },
];

export const SAMPLE_EMBED_ID = "tray-sample-post";

/** The web's YOURS. */
const YOURS: Tile<YoursKey>[] = [
  { key: "embed", label: "Post or Shot", layer: sample("post", { postId: "tray" }, 1, SAMPLE_EMBED_ID), zoom: 0.55, tilt: -3 },
  {
    key: "hypecard",
    label: "Hype card",
    layer: sample("hypecard", { ownerId: "tray" }, 0, "tray-hypecard"),
    zoom: 0.46,
    tilt: 3,
  },
];

/** The big ones, two to a row, in the web's BOARD_ORDER. */
const BOARD_ORDER: (CardKey | YoursKey)[] = ["quiz", "poll", "countdown", "question", "addyours", "slider", "hypemeter", "hypecard", "embed"];
const BIG: Tile<CardKey | YoursKey>[] = [...CARDS, ...YOURS];
export const BOARD: Tile<CardKey | YoursKey>[] = BOARD_ORDER.map((key) => BIG.find((t) => t.key === key)!);

/** The coloured pin a big sticker hangs from. */
export const PINS = ["#a3e635", "#38bdf8", "#f472b6", "#fde047"];

/** The squircle chips, in the web's order (its Music tile comes with songs). */
export const TAGS: Tile<TagKey>[] = [
  { key: "time", label: "Time", layer: sample("time", { at: new Date().toISOString() }, 0), zoom: 0.8, tilt: -4 },
  { key: "mention", label: "Mention", layer: sample("mention", { username: "someone" }, 3), zoom: 0.8, tilt: -5 },
  { key: "link", label: "Link", layer: sample("link", { url: "https://hypefy.chat" }, 6), zoom: 0.8, tilt: 3 },
  { key: "location", label: "Location", layer: sample("location", { place: "Mumbai" }, 3), zoom: 0.8, tilt: -3 },
  { key: "hashtag", label: "Hashtag", layer: sample("hashtag", { tag: "weekend" }, 5), zoom: 0.8, tilt: 4 },
  { key: "sticker", label: "Emoji", layer: sample("sticker", { emoji: "🌙" }, 0), zoom: 0.7, tilt: -4 },
];

/** Drawn, not answered. */
const SHOWN: LiveState = {
  showId: "",
  polls: {},
  answers: {},
  stickers: EMPTY_STICKER_STATE,
  isAuthor: false,
  hyped: false,
  onHype: () => {},
  preview: true,
  // The sample embed's words, as the web's SAMPLE_EMBEDS.
  embeds: { [SAMPLE_EMBED_ID]: { thumb: null, caption: "Something you posted" } },
};

/** The sticker at its real size, scaled down, in a box the size of what is seen. */
function Shrunk({ layer, zoom }: { layer: ShowLayer; zoom: number }) {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const body = <LayerBody layer={layer} look={lookFor(layer.type, layer.look, layer.tint)} live={SHOWN} />;
  return (
    <View
      pointerEvents="none"
      style={size ? { width: size.w * zoom, height: size.h * zoom } : { opacity: 0, position: "absolute" }}
    >
      <View
        onLayout={(e: LayoutChangeEvent) => {
          const { width: w, height: h } = e.nativeEvent.layout;
          setSize((was) => (was && was.w === w && was.h === h ? was : { w, h }));
        }}
        style={[
          styles.natural,
          size && {
            left: (size.w * zoom - size.w) / 2,
            top: (size.h * zoom - size.h) / 2,
            transform: [{ scale: zoom }],
          },
        ]}
      >
        {body}
      </View>
    </View>
  );
}

export function ShowTray({
  onPick,
  onClose,
  full,
  blocked,
  bottomInset,
}: {
  onPick: (key: TrayKey) => void;
  /** Tiles that cannot place anything yet: the Hype card, before we know whose it would be. */
  blocked?: ReadonlySet<TrayKey>;
  onClose: () => void;
  /** Twelve already on the picture: every tile greys out, and says why. */
  full: boolean;
  bottomInset: number;
}) {
  return (
    <View style={StyleSheet.absoluteFill}>
      {/* Tapping the picture puts the tray away. */}
      <Pressable accessibilityLabel="Close stickers" onPress={onClose} style={styles.away}>
        <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
          <Defs>
            <LinearGradient id="trayFade" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor="#000" stopOpacity={0} />
              <Stop offset="1" stopColor="#000" stopOpacity={0.5} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#trayFade)" />
        </Svg>
      </Pressable>

      <View accessibilityLabel="Add to your Show" style={[styles.sheet, { paddingBottom: Math.max(20, bottomInset) }]}>
        <ScrollView>
          <View style={styles.handle} />
          {full && (
            <Text accessibilityRole="text" style={styles.full}>
              {MAX_LAYERS} of {MAX_LAYERS} stickers — take one off to add another.
            </Text>
          )}
          <Text style={styles.heading}>TAGS</Text>
          <View style={styles.grid}>
            {TAGS.map((t) => (
              <TileButton key={t.key} label={t.label} disabled={full} onPress={() => onPick(t.key)}>
                <View style={{ transform: [{ rotate: `${t.tilt}deg` }] }}>
                  <Shrunk layer={t.layer} zoom={t.zoom} />
                </View>
              </TileButton>
            ))}
          </View>

          {/* Then every big sticker, pinned two to a row. */}
          <View style={styles.board}>
            {BOARD.map((t, i) => (
              <View key={t.key} style={BOARD.length % 2 === 1 && i === BOARD.length - 1 ? styles.boardWhole : styles.boardHalf}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Add ${t.label.toLowerCase()}`}
                  disabled={full || blocked?.has(t.key) === true}
                  onPress={() => onPick(t.key)}
                  style={({ pressed }) => [styles.pinned, (full || blocked?.has(t.key) === true) && styles.off, pressed && styles.pressed]}
                >
                  <View style={{ transform: [{ rotate: `${t.tilt}deg` }] }}>
                    <View style={[styles.pin, { backgroundColor: PINS[i % PINS.length] }]} />
                    <Shrunk layer={t.layer} zoom={t.zoom} />
                  </View>
                  <Text style={styles.pinnedLabel}>{t.label}</Text>
                </Pressable>
              </View>
            ))}
          </View>
        </ScrollView>
      </View>
    </View>
  );
}

function TileButton({ label, disabled, onPress, children }: { label: string; disabled: boolean; onPress: () => void; children: ReactNode }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Add ${label.toLowerCase()}`}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.tile, disabled && styles.off, pressed && styles.pressed]}
    >
      {children}
      <Text style={styles.label}>{label}</Text>
    </Pressable>
  );
}

/** Emoji, as a small chosen set rather than a picker (the web's emoji sheet). */
export function EmojiSheet({ onPick, onClose, bottomInset }: { onPick: (emoji: string) => void; onClose: () => void; bottomInset: number }) {
  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable accessibilityLabel="Close" onPress={onClose} style={styles.away} />
      <View accessibilityLabel="Pick an emoji" style={[styles.emojiSheet, { paddingBottom: Math.max(20, bottomInset) }]}>
        <View style={[styles.handle, styles.handleGap]} />
        <View style={styles.emojiGrid}>
          {EMOJI.map((e) => (
            <Pressable
              key={e}
              accessibilityRole="button"
              accessibilityLabel={e}
              onPress={() => onPick(e)}
              style={({ pressed }) => [styles.emoji, pressed && styles.pressedEmoji]}
            >
              <Text style={styles.emojiText}>{e}</Text>
            </Pressable>
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // min-h-[18%] flex-1 bg-gradient-to-b from-transparent to-black/50
  away: { flex: 1, minHeight: "18%" },
  // max-h-[82%] rounded-t-[28px] border-t border-white/10 bg-black/55 pt-2
  sheet: {
    maxHeight: "82%",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    borderColor: "rgba(255,255,255,0.1)",
    backgroundColor: "rgba(10,10,10,0.88)",
    paddingTop: 8,
  },
  // mx-auto mb-1 block h-1 w-10 rounded-full bg-white/30
  handle: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.3)", marginBottom: 4 },
  handleGap: { marginBottom: 12 },
  full: { marginTop: 12, paddingHorizontal: 20, fontSize: 12, fontFamily: family.semibold, color: "rgba(255,255,255,0.7)" },
  // mt-5 px-5 text-[11px] font-bold uppercase tracking-[0.14em] text-white/70
  heading: {
    marginTop: 20,
    paddingHorizontal: 20,
    fontSize: 11,
    fontFamily: family.bold,
    letterSpacing: 11 * 0.14,
    color: "rgba(255,255,255,0.7)",
  },
  // grid grid-cols-3 justify-items-center gap-x-2 gap-y-4 px-3 pt-4
  grid: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 12, paddingTop: 16, rowGap: 16 },
  tile: { width: "33.333%", alignItems: "center", gap: 8 },
  natural: { position: "absolute", alignSelf: "flex-start" },
  // mt-6 grid grid-cols-2 justify-items-center gap-x-3 gap-y-7 px-3 pb-2 pt-3
  board: { marginTop: 24, flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 12, paddingBottom: 8, paddingTop: 12, rowGap: 28 },
  boardHalf: { width: "50%", alignItems: "center" },
  boardWhole: { width: "100%", alignItems: "center" },
  // flex shrink-0 flex-col items-center gap-2.5
  pinned: { alignItems: "center", gap: 10 },
  // absolute -top-2 left-1/2 z-10 h-3.5 w-3.5 -translate-x-1/2 rounded-full, shadowed
  pin: {
    position: "absolute",
    top: -8,
    left: "50%",
    marginLeft: -7,
    width: 14,
    height: 14,
    borderRadius: 7,
    zIndex: 10,
    shadowColor: "#000",
    shadowOpacity: 0.45,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  // text-[13px] font-bold text-white, shadowed
  pinnedLabel: {
    fontSize: 13,
    fontFamily: family.bold,
    color: "#fff",
    textShadowColor: "rgba(0,0,0,0.6)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  label: {
    fontSize: 12,
    fontFamily: family.bold,
    color: "#fff",
    textShadowColor: "rgba(0,0,0,0.6)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  off: { opacity: 0.4 },
  pressed: { transform: [{ scale: 0.95 }] },
  // rounded-t-[28px] border-t border-white/10 bg-black/70 pt-3 backdrop-blur-2xl
  emojiSheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    borderColor: "rgba(255,255,255,0.1)",
    backgroundColor: "rgba(0,0,0,0.85)",
    paddingTop: 12,
  },
  // grid grid-cols-8 gap-1 px-3
  emojiGrid: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 12, rowGap: 4 },
  emoji: { width: "12.5%", height: 44, alignItems: "center", justifyContent: "center", borderRadius: 12 },
  pressedEmoji: { transform: [{ scale: 0.9 }], backgroundColor: "rgba(255,255,255,0.1)" },
  emojiText: { fontSize: 26 },
});
