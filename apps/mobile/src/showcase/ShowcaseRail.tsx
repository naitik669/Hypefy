import { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { router, useFocusEffect } from "expo-router";
import { Plus } from "lucide-react-native";
import Svg, { Path } from "react-native-svg";
import { PHOSPHOR_PATHS, PHOSPHOR_VIEW_BOX } from "@/phosphor-paths";
import { supabase } from "@/supabase";
import { family, palette } from "@/theme";
import { loadBoards, type Board } from "@/showcase/boards";

/**
 * Showcase boards on a profile: the web's ShowcaseRail
 * (src/components/showcase/ShowcaseRail.tsx), at its sizes. 56px squircles
 * (radius 18) under an 84px photo, the board's colour as a ring, its emoji
 * in a 22px badge at the corner, the title under it at 11px. Tapping one
 * plays it (app/showcase/[showcaseId]/index.tsx).
 *
 * Forced differences, by platform:
 * - A cover that is a video with no poster draws the Showcase glyph. The
 *   web draws the clip's first frame with a <video> per tile; the phone
 *   would need a video player per tile to do that.
 *
 * - The boards are read again each time the profile comes back into view,
 *   so one made on /showcase/new is there when you come back from it. The
 *   web page is drawn afresh on each visit.
 *
 * Your own rail starts with the web's dashed "New" tile and shows even with
 * no boards, because the heading is where you go to make the first one;
 * someone else's empty rail is left out (21 Dec 2026). Not ported yet:
 * editing a board (the owner's side of the grid page).
 */

function Television({ size, color }: { size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox={PHOSPHOR_VIEW_BOX}>
      {PHOSPHOR_PATHS.Television.fill.map((d) => (
        <Path key={d} d={d} fill={color} />
      ))}
    </Svg>
  );
}

export function ShowcaseRail({ userId, isOwn }: { userId: string; isOwn: boolean }) {
  const [boards, setBoards] = useState<Board[] | null>(null);

  useFocusEffect(
    useCallback(() => {
      let dropped = false;
      void (async () => {
        const found = await loadBoards(supabase as never, userId);
        if (!dropped) setBoards(found);
      })();
      return () => {
        dropped = true;
      };
    }, [userId]),
  );

  if (!boards) return null;
  // Someone else's empty profile carries no empty heading; your own does.
  if (boards.length === 0 && !isOwn) return null;

  return (
    <View style={styles.rail}>
      <View style={styles.heading}>
        <Television size={14} color={palette.faint} />
        <Text style={styles.headingText}>SHOWCASE</Text>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {isOwn && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="New Showcase"
            onPress={() => router.push("/showcase/new")}
            style={styles.item}
          >
            {({ pressed }) => (
              <>
                <View style={[styles.newTile, pressed && styles.newTilePressed]}>
                  <Plus size={20} strokeWidth={3} color={pressed ? palette.accent : palette.faint} />
                </View>
                <Text style={styles.newText} numberOfLines={1}>
                  New
                </Text>
              </>
            )}
          </Pressable>
        )}
        {boards.map((b) => (
          <Pressable
            key={b.id}
            accessibilityRole="button"
            accessibilityLabel={b.title}
            onPress={() => router.push(`/showcase/${b.id}`)}
            style={styles.item}
          >
            <View style={styles.coverBox}>
              {b.ring && <View pointerEvents="none" style={[styles.ring, { borderColor: b.ring }]} />}
              <View style={[styles.cover, b.ring ? styles.coverRinged : null]}>
                {b.cover && !b.coverIsVideo ? (
                  <Image source={{ uri: b.cover }} style={StyleSheet.absoluteFill} contentFit="cover" />
                ) : (
                  <Television size={20} color={palette.faint} />
                )}
              </View>
              {b.emoji && (
                <View style={styles.emoji}>
                  <Text style={styles.emojiText}>{b.emoji}</Text>
                </View>
              )}
            </View>
            <Text style={styles.title} numberOfLines={1}>
              {b.title}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

/**
 * The web draws the ring as box-shadows outside the 56px tile, 2px of the
 * page colour then 1.5px of the board's, which take no room in the row.
 * RN has no spread shadow, so the ring is its own box laid over that same
 * band, outside the tile and out of the layout.
 */
const TILE = 56;
const GAP = 2;
const RING = 1.5;

const styles = StyleSheet.create({
  rail: { marginTop: 12, paddingHorizontal: 16 },
  heading: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 8 },
  headingText: { color: palette.faint, fontSize: 12, fontFamily: family.bold, letterSpacing: 1.2 },
  row: { gap: 12, paddingBottom: 4 },
  item: { width: TILE, alignItems: "center", gap: 6 },
  coverBox: { width: TILE, height: TILE, alignItems: "center", justifyContent: "center" },
  cover: {
    width: TILE,
    height: TILE,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  coverRinged: { borderColor: "transparent" },
  ring: {
    position: "absolute",
    top: -(GAP + RING),
    left: -(GAP + RING),
    width: TILE + 2 * (GAP + RING),
    height: TILE + 2 * (GAP + RING),
    borderRadius: 18 + GAP + RING,
    borderWidth: RING,
  },
  emoji: {
    position: "absolute",
    right: -4,
    bottom: -4,
    width: 22,
    height: 22,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: palette.background,
    backgroundColor: palette.elevated,
    alignItems: "center",
    justifyContent: "center",
  },
  emojiText: { fontSize: 11, lineHeight: 13 },
  newTile: {
    width: TILE,
    height: TILE,
    borderRadius: 18,
    borderWidth: 2,
    borderStyle: "dashed",
    borderColor: palette.border,
    alignItems: "center",
    justifyContent: "center",
  },
  newTilePressed: { borderColor: palette.accent },
  newText: { width: "100%", textAlign: "center", color: palette.muted, fontSize: 11, fontFamily: family.semibold },
  title: { width: "100%", textAlign: "center", color: palette.foreground, fontSize: 11, fontFamily: family.semibold },
});
