import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Defs, RadialGradient, Rect, Stop } from "react-native-svg";
import { Check } from "lucide-react-native";
import { PACK_CARD_BUTTON, packCardLine, type PackCard, type PackCardState } from "@hypefy/core/sticker-packs";
import type { Sticker } from "@hypefy/core/stickers";
import { family, palette } from "@/theme";
import { StickerPicture } from "@/messages/MessageMedia";

/**
 * A sticker pack, drawn: the web's PackCardBubble (a pack card in a thread)
 * and PackCover (its page's cover). Three of the pack's own stickers fanned
 * on dark art, the chosen one in front.
 *
 * Forced by the platform, and so different here: the art's radial gradient
 * is SVG (React Native has no CSS gradients).
 */

/** radial-gradient(120% 100% at 50% 0%, #262626, #141414) */
function Art({ id, width, height }: { id: string; width: number; height: number }) {
  return (
    <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
      <Defs>
        <RadialGradient id={id} cx={width / 2} cy={0} fx={width / 2} fy={0} rx={width * 1.2} ry={height} gradientUnits="userSpaceOnUse">
          <Stop offset={0} stopColor="#262626" />
          <Stop offset={1} stopColor="#141414" />
        </RadialGradient>
      </Defs>
      <Rect width={width} height={height} fill={`url(#${id})`} />
    </Svg>
  );
}

/** Front, left and right, fanned: the web's -8deg / 7deg / -1deg. */
function Fan({ stickers, box, inset }: { stickers: Sticker[]; box: number; inset: { bottom: number; left: number; right: number } }) {
  const [front, left, right] = stickers;
  const size = { width: box, height: box };
  return (
    <>
      {left && (
        <View style={[styles.slot, { bottom: inset.bottom, left: inset.left, transform: [{ rotate: "-8deg" }] }]}>
          <StickerPicture sticker={left} box={size} />
        </View>
      )}
      {right && (
        <View style={[styles.slot, { bottom: inset.bottom, right: inset.right, transform: [{ rotate: "7deg" }] }]}>
          <StickerPicture sticker={right} box={size} />
        </View>
      )}
      {front && (
        <View style={[styles.front, { bottom: inset.bottom }]} pointerEvents="none">
          <View style={{ transform: [{ rotate: "-1deg" }] }}>
            <StickerPicture sticker={front} box={size} />
          </View>
        </View>
      )}
    </>
  );
}

/** The web's PackCover: rounded 22%, stickers at 80% of the tile. */
export function PackCoverArt({ stickers, size, id }: { stickers: Sticker[]; size: number; id: string }) {
  const inset = { bottom: Math.round(size * 0.04), left: Math.round(size * 0.02), right: Math.round(size * 0.02) };
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.22, overflow: "hidden" }}>
      <Art id={id} width={size} height={size} />
      <Fan stickers={stickers} box={Math.round(size * 0.8)} inset={inset} />
    </View>
  );
}

const CARD_W = 252;
const ART_H = 130;

export function PackCardBubble({
  card,
  state,
  by,
  mine,
  busy,
  error,
  onAdd,
  onOpen,
  onHold,
}: {
  card: PackCard;
  state: PackCardState;
  by: string | null;
  mine: boolean;
  busy: boolean;
  error: string | null;
  onAdd: () => void;
  onOpen: () => void;
  onHold?: () => void;
}) {
  return (
    <View style={[styles.card, mine ? styles.cardMine : styles.cardTheirs]}>
      <Pressable
        onPress={onOpen}
        onLongPress={onHold}
        accessibilityRole="link"
        accessibilityLabel={`Open ${card.name}`}
        style={{ height: ART_H }}
      >
        <Art id={`pk${card.packId.replace(/[^a-z0-9]/gi, "")}`} width={CARD_W} height={ART_H} />
        <Fan stickers={card.cover} box={106} inset={{ bottom: 6, left: 20, right: 16 }} />
      </Pressable>
      <View style={styles.body}>
        <Text numberOfLines={1} style={styles.name}>
          {card.name}
        </Text>
        <Text style={styles.line}>{packCardLine(card.count, by)}</Text>
        {state === "add" ? (
          <Pressable
            accessibilityRole="button"
            onPress={onAdd}
            disabled={busy}
            style={({ pressed }) => [styles.add, busy && styles.busy, pressed && styles.pressed]}
          >
            {busy ? (
              <ActivityIndicator size="small" color="#0a0a0a" accessibilityLabel="Adding" />
            ) : (
              <Text style={styles.addText}>{PACK_CARD_BUTTON.add}</Text>
            )}
          </Pressable>
        ) : (
          <View style={styles.done}>
            <Check size={14} color="#8a8a8a" />
            <Text style={styles.doneText}>{PACK_CARD_BUTTON[state]}</Text>
          </View>
        )}
        {error ? (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  slot: { position: "absolute" },
  front: { position: "absolute", left: 0, right: 0, alignItems: "center", zIndex: 1 },
  card: {
    width: CARD_W,
    overflow: "hidden",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#2a2a2a",
    backgroundColor: "#141414",
  },
  cardMine: { borderBottomRightRadius: 6 },
  cardTheirs: { borderBottomLeftRadius: 6 },
  body: { gap: 3, paddingHorizontal: 14, paddingBottom: 14, paddingTop: 12 },
  name: { fontSize: 15, fontFamily: family.extrabold, color: "#fff" },
  line: { fontSize: 11.5, fontFamily: family.semibold, color: "#8a8a8a" },
  add: { marginTop: 10, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: "#a3e635" },
  busy: { opacity: 0.7 },
  pressed: { transform: [{ scale: 0.99 }] },
  addText: { fontSize: 13, fontFamily: family.extrabold, color: "#0a0a0a" },
  done: {
    marginTop: 10,
    height: 38,
    borderRadius: 12,
    flexDirection: "row",
    gap: 6,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#1e1e1e",
  },
  doneText: { fontSize: 13, fontFamily: family.bold, color: "#8a8a8a" },
  error: { paddingTop: 6, fontSize: 11.5, fontFamily: family.normal, color: palette.danger },
});
