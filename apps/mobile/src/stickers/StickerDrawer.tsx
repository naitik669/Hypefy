import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Clock, Star, User } from "lucide-react-native";
import {
  FIRST_SHELF,
  SHELF_LABEL,
  activeSection,
  drawerSections,
  sameShelf,
  shelfKey,
  type FixedShelf,
  type Shelf,
} from "@hypefy/core/sticker-rail";
import { packCover, type StickerPack } from "@hypefy/core/sticker-packs";
import type { Sticker } from "@hypefy/core/stickers";
import { StickerPicture } from "@/messages/MessageMedia";
import { family, palette, type } from "@/theme";
import { phoneEmptyText, type Shelves } from "./store";

/**
 * The sticker drawer, as the web's (StickerDrawer, 13 Dec "one scrolling
 * drawer"): one scroll through Recent, Favourites, Yours and each pack,
 * each section under its name; a row of icons above it that jumps to a
 * section and lights the one in view. Selected is light grey, never lime
 * (Naitik, 27 Nov). Tapping a tile sends it.
 *
 * What the web's drawer has and this does not, each because the phone
 * cannot yet do it, not by choice:
 *  - Create, which opens the cutter: the cutter is WASM in the browser and
 *    Expo cannot run it (see the project's cutout notes). So "Yours" here
 *    says to make one on the web instead of pointing at a Create tile.
 *  - The GIFs tab and GIPHY search: both go through the web's /api/gifs,
 *    which this app does not call yet.
 *  - Holding a tile for Favourite / Add to pack, and making or sharing packs.
 */

/** The web's tile grid: four across on a phone. */
const COLUMNS = 4;
const TILE = 72;
const SHELF_ICON: Record<FixedShelf, typeof Clock> = { recent: Clock, favourites: Star, yours: User };

function shelfStickers(shelves: Shelves, shelf: Shelf): Sticker[] {
  if (shelf.kind === "pack") return shelves.packs.find((p) => p.id === shelf.packId)?.stickers ?? [];
  if (shelf.kind === "giphy") return [];
  return shelves[shelf.kind];
}

function shelfTitle(shelves: Shelves, shelf: Shelf): string {
  if (shelf.kind === "pack") return shelves.packs.find((p) => p.id === shelf.packId)?.name ?? "";
  if (shelf.kind === "giphy") return "";
  return SHELF_LABEL[shelf.kind];
}

export function StickerDrawer({
  open,
  shelves,
  error,
  onClose,
  onPick,
}: {
  open: boolean;
  /** Null while loading. */
  shelves: Shelves | null;
  error: string | null;
  onClose: () => void;
  onPick: (s: Sticker) => void;
}) {
  const insets = useSafeAreaInsets();
  const scroll = useRef<ScrollViewInstance>(null);
  const [tops, setTops] = useState<Record<string, number>>({});
  const [active, setActive] = useState<Shelf>(FIRST_SHELF);
  const sections = shelves ? drawerSections(shelves.packs) : [];

  // Always opens at Recent, never where it was left (Naitik, 27 Nov).
  useEffect(() => {
    if (open) scroll.current?.scrollTo({ y: 0, animated: false });
  }, [open]);

  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Close stickers" />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + 8 }]}>
        <View style={styles.grab} />
        {shelves && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.rail}>
            {sections.map((shelf, i) => {
              const on = sameShelf(shelf, active);
              const pack = shelf.kind === "pack" ? shelves.packs.find((p) => p.id === shelf.packId) : null;
              return (
                <View key={shelfKey(shelf)} style={styles.railGroup}>
                  {shelf.kind === "pack" && sections[i - 1]?.kind !== "pack" && <View style={styles.sep} />}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={shelfTitle(shelves, shelf)}
                    accessibilityState={{ selected: on }}
                    onPress={() => {
                      setActive(shelf);
                      scroll.current?.scrollTo({ y: tops[shelfKey(shelf)] ?? 0, animated: true });
                    }}
                    style={[styles.railButton, on && styles.railOn]}
                  >
                    {pack ? (
                      <PackCover pack={pack} />
                    ) : shelf.kind !== "pack" && shelf.kind !== "giphy" ? (
                      (() => {
                        const Icon = SHELF_ICON[shelf.kind];
                        return <Icon size={20} color={on ? "#e4e4e4" : palette.muted} />;
                      })()
                    ) : null}
                    {pack?.fresh && <View style={styles.freshDot} />}
                  </Pressable>
                </View>
              );
            })}
          </ScrollView>
        )}
        {error ? (
          <Text style={styles.note}>{error}</Text>
        ) : !shelves ? (
          <ActivityIndicator color={palette.muted} style={styles.loading} />
        ) : (
          <ScrollView
            ref={scroll}
            style={styles.body}
            scrollEventThrottle={64}
            onScroll={(e) => {
              const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
              const atEnd = contentOffset.y + layoutMeasurement.height >= contentSize.height - 4;
              setActive(
                activeSection(
                  sections.map((shelf) => ({ shelf, top: tops[shelfKey(shelf)] ?? 0 })),
                  contentOffset.y,
                  atEnd,
                ),
              );
            }}
          >
            {sections.map((shelf) => {
              const list = shelfStickers(shelves, shelf);
              return (
                <View
                  key={shelfKey(shelf)}
                  onLayout={(e) => {
                    const y = e.nativeEvent.layout.y;
                    setTops((t) => (t[shelfKey(shelf)] === y ? t : { ...t, [shelfKey(shelf)]: y }));
                  }}
                  style={styles.section}
                >
                  <Text style={styles.sectionTitle}>{shelfTitle(shelves, shelf)}</Text>
                  {list.length === 0 ? (
                    <Text style={styles.note}>{phoneEmptyText(shelf)}</Text>
                  ) : (
                    <View style={styles.grid}>
                      {list.map((s) => (
                        <Pressable
                          key={s.id}
                          accessibilityRole="button"
                          accessibilityLabel="Send sticker"
                          onPress={() => onPick(s)}
                          style={({ pressed }) => [styles.tile, pressed && styles.pressed]}
                        >
                          <StickerPicture sticker={s} box={{ width: TILE - 12, height: TILE - 12 }} />
                        </Pressable>
                      ))}
                    </View>
                  )}
                </View>
              );
            })}
          </ScrollView>
        )}
      </View>
    </Modal>
  );
}

/** A pack on the rail: its cover sticker, front first, as packCover picks it. */
function PackCover({ pack }: { pack: StickerPack }) {
  const front = packCover(pack.stickers, pack.coverStickerId, 1)[0];
  return front ? <StickerPicture sticker={front} box={{ width: 26, height: 26 }} /> : null;
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: "rgba(0,0,0,0.4)" },
  sheet: {
    height: "55%",
    backgroundColor: palette.background,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
  },
  grab: { alignSelf: "center", width: 36, height: 4, borderRadius: 2, backgroundColor: palette.border, marginVertical: 8 },
  rail: { paddingHorizontal: 10, gap: 4, alignItems: "center" },
  railGroup: { flexDirection: "row", alignItems: "center", gap: 4 },
  railButton: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  railOn: { backgroundColor: "rgba(255,255,255,0.10)" },
  sep: { width: StyleSheet.hairlineWidth, height: 22, backgroundColor: palette.border, marginHorizontal: 4 },
  freshDot: { position: "absolute", top: 4, right: 4, width: 7, height: 7, borderRadius: 4, backgroundColor: palette.accent },
  body: { flex: 1, marginTop: 6 },
  section: { paddingHorizontal: 12, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: palette.border },
  sectionTitle: { color: palette.muted, fontFamily: family.semibold, fontSize: type.xs, paddingVertical: 8 },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  tile: { width: `${100 / COLUMNS}%`, height: TILE, alignItems: "center", justifyContent: "center" },
  pressed: { transform: [{ scale: 0.92 }] },
  note: { color: palette.muted, fontFamily: family.normal, fontSize: type.sm, paddingVertical: 8, paddingHorizontal: 12 },
  loading: { marginTop: 24 },
});
