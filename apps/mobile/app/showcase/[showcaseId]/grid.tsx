import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Share, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import { Play } from "lucide-react-native";
import { ShareIcon } from "@/glyphs";
import { PHOSPHOR_PATHS, PHOSPHOR_VIEW_BOX } from "@/phosphor-paths";
import { supabase } from "@/supabase";
import { SettingsHeader } from "@/settings/Header";
import { base, family, palette } from "@/theme";
import { boardLink, gridCount, gridHero, loadBoardGrid, type BoardGrid } from "@/showcase/boards";

/**
 * A Showcase as a page: the web's /showcase/[id]/grid (ShowcaseGrid.tsx)
 * for someone looking at it. The cover (h-44, radius 22) with the title and
 * "@name · 3 Shows" over a dark fade, Play all and Share, then every item
 * three across at 3:4 with 4px gaps. A tile plays the board from that item.
 *
 * Forced differences, by platform:
 * - A video with no still draws the Showcase glyph, where the web decodes
 *   its first frame (a video player per tile here; ShowcaseRail says why).
 * - Share opens the phone's share sheet with the board's link, where the
 *   web uses the browser's (or copies the link).
 *
 * Not ported yet: the owner's side of this page (the ⋯ menu: edit cover,
 * rename, rearrange or remove, add Shows, delete), so the owner sees what
 * everyone sees, and the empty board says "Nothing here yet." to both.
 */

function Television({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox={PHOSPHOR_VIEW_BOX}>
      {PHOSPHOR_PATHS.Television.fill.map((d) => (
        <Path key={d} d={d} fill={palette.faint} />
      ))}
    </Svg>
  );
}

function Still({ src, isVideo, size }: { src: string; isVideo: boolean; size: number }) {
  return isVideo ? (
    <View style={[StyleSheet.absoluteFill, base.centre]}>
      <Television size={size} />
    </View>
  ) : (
    <Image source={{ uri: src }} style={StyleSheet.absoluteFill} contentFit="cover" />
  );
}

export default function ShowcaseGridScreen() {
  const { showcaseId } = useLocalSearchParams<{ showcaseId: string }>();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [grid, setGrid] = useState<BoardGrid | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let dropped = false;
    void (async () => {
      try {
        const found = await loadBoardGrid(supabase as never, String(showcaseId));
        if (!dropped) setGrid(found);
      } catch (e) {
        if (!dropped) setError(e instanceof Error ? e.message : "That didn't load.");
      }
    })();
    return () => {
      dropped = true;
    };
  }, [showcaseId]);

  async function share(board: BoardGrid) {
    try {
      await Share.share({ title: board.title, message: boardLink(board.id), url: boardLink(board.id) });
    } catch {
      /* dismissed */
    }
  }

  if (error || grid === null) {
    return (
      <View style={base.screen}>
        <SettingsHeader title="Showcase" />
        <View style={[base.centre, styles.flex]}>
          <Text style={base.title}>{error ? "That didn't load" : "This board isn't here"}</Text>
          <Text style={[base.body, styles.gapText]}>{error ?? "It was deleted, or it's private."}</Text>
        </View>
      </View>
    );
  }
  if (grid === undefined) {
    return (
      <View style={base.screen}>
        <SettingsHeader title="Showcase" />
        <View style={[base.centre, styles.flex]}>
          <ActivityIndicator color={palette.accent} />
        </View>
      </View>
    );
  }

  const hero = gridHero(grid.coverUrl, grid.entries);
  // grid-cols-3 gap-1 px-1: three across, 4px between and at the sides.
  const tile = Math.floor((width - 8 - 8) / 3);

  return (
    <View style={base.screen}>
      <SettingsHeader title="Showcase" />
      <ScrollView contentContainerStyle={{ paddingBottom: 96 + insets.bottom }}>
        <View style={styles.cover}>
          {hero ? <Still src={hero.src} isVideo={hero.isVideo} size={40} /> : (
            <View style={[StyleSheet.absoluteFill, base.centre]}>
              <Television size={40} />
            </View>
          )}
          <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
            <Defs>
              <LinearGradient id="boardFade" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor="#000" stopOpacity={0} />
                <Stop offset="0.5" stopColor="#000" stopOpacity={0} />
                <Stop offset="1" stopColor="#000" stopOpacity={0.8} />
              </LinearGradient>
            </Defs>
            <Rect width="100%" height="100%" fill="url(#boardFade)" />
          </Svg>
          <View style={styles.coverText}>
            <Text style={styles.title} numberOfLines={1}>
              {grid.emoji ? `${grid.emoji} ` : ""}
              {grid.title}
            </Text>
            <Text style={styles.count}>
              {grid.username ? `@${grid.username} · ` : ""}
              {gridCount(grid.entries)}
            </Text>
          </View>
        </View>

        {grid.entries.length > 0 && (
          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push(`/showcase/${grid.id}`)}
              style={({ pressed }) => [styles.action, styles.play, pressed && styles.pressed]}
            >
              <Play size={16} color={palette.background} fill={palette.background} />
              <Text style={[styles.actionText, { color: palette.background }]}>Play all</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => void share(grid)}
              style={({ pressed }) => [styles.action, styles.shareButton, pressed && styles.pressed]}
            >
              <ShareIcon size={16} color={palette.foreground} />
              <Text style={styles.actionText}>Share</Text>
            </Pressable>
          </View>
        )}

        <View style={styles.grid}>
          {grid.entries.map((e, i) => (
            <Pressable
              key={e.itemId}
              accessibilityRole="button"
              accessibilityLabel={`Play from item ${i + 1}`}
              onPress={() => router.push(`/showcase/${grid.id}?at=${i}`)}
              style={[styles.tile, { width: tile, height: Math.round((tile * 4) / 3) }]}
            >
              <Still src={e.thumb} isVideo={e.thumbIsVideo} size={22} />
            </Pressable>
          ))}
        </View>

        {grid.entries.length === 0 && <Text style={styles.empty}>Nothing here yet.</Text>}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gapText: { marginTop: 10, textAlign: "center", paddingHorizontal: 24 },
  cover: {
    marginHorizontal: 12,
    marginTop: 8,
    height: 176,
    borderRadius: 22,
    overflow: "hidden",
    backgroundColor: palette.surface,
  },
  coverText: { position: "absolute", left: 16, right: 16, bottom: 12 },
  title: { color: "#fff", fontSize: 20, fontFamily: family.extrabold },
  count: { color: "rgba(255,255,255,0.75)", fontSize: 12, fontFamily: family.normal },
  actions: { marginHorizontal: 12, marginTop: 12, flexDirection: "row", gap: 8 },
  action: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: 14,
    paddingVertical: 10,
  },
  play: { backgroundColor: palette.foreground },
  shareButton: { backgroundColor: palette.elevated, borderWidth: 1, borderColor: palette.border },
  actionText: { color: palette.foreground, fontSize: 14, fontFamily: family.bold },
  pressed: { transform: [{ scale: 0.99 }] },
  grid: { marginTop: 12, paddingHorizontal: 4, flexDirection: "row", flexWrap: "wrap", gap: 4 },
  tile: { borderRadius: 10, overflow: "hidden", backgroundColor: palette.surface },
  empty: { paddingHorizontal: 24, paddingTop: 32, textAlign: "center", fontSize: 14, color: palette.muted, fontFamily: family.normal },
});
