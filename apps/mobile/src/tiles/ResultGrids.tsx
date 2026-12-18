import { Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { Image } from "expo-image";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { Play } from "lucide-react-native";
import { postThumbUrl } from "@hypefy/core/post-thumbs";
import { palette, family } from "@/theme";

/**
 * The grids a page of results draws: the web's ShotResultsGrid and
 * PostTileGrid, with the section heading over them. Moved out of the tag
 * page (app/tag/[tag].tsx) so the sound page draws the same tiles.
 */

/** As much of a Shot as a tile draws (the web's ShotResult). */
export type ShotTileItem = { id: string; poster_url: string | null; caption: string | null };
/** As much of a post as a tile draws (the web's PostTile). */
export type PostTileItem = { id: string; image_url: string | null; image_urls: string[] | null; caption: string | null; body: string | null };

/** mb-2 px-4 text-xs bold uppercase tracking-widest text-faint. */
export function Heading({ children }: { children: string }) {
  return <Text style={styles.heading}>{children.toUpperCase()}</Text>;
}

/** grid-cols-3 gap-1.5 px-1.5, rows of three so a short last row keeps the column width. */
export function Grid<T>({ items, render }: { items: T[]; render: (item: T) => React.ReactNode }) {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += 3) rows.push(items.slice(i, i + 3));
  return (
    <View style={styles.grid}>
      {rows.map((row, i) => (
        <View key={i} style={styles.gridRow}>
          {row.map(render)}
          {Array.from({ length: 3 - row.length }).map((_, j) => (
            <View key={`f${j}`} style={styles.filler} />
          ))}
        </View>
      ))}
    </View>
  );
}

/** The web's ShotResultsGrid cell: 9:16, rounded-xl, Play top right, the caption on a scrim. */
export function ShotTile({ shot }: { shot: ShotTileItem }) {
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={shot.caption ? `Shot: ${shot.caption}` : "Shot"}
      onPress={() => router.push({ pathname: "/shots", params: { start: shot.id } })}
      style={styles.shotTile}
    >
      {shot.poster_url ? <Image source={{ uri: shot.poster_url }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
      <View style={styles.play}>
        <Play size={14} color="#ffffff" fill="#ffffff" />
      </View>
      {shot.caption ? (
        <>
          <Svg style={styles.scrim} width="100%" height="100%" preserveAspectRatio="none" pointerEvents="none">
            <Defs>
              <LinearGradient id={`tag-shot-${shot.id}`} x1="0" y1="1" x2="0" y2="0">
                <Stop offset="0" stopColor="#000000" stopOpacity={0.75} />
                <Stop offset="1" stopColor="#000000" stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill={`url(#tag-shot-${shot.id})`} />
          </Svg>
          <Text style={styles.shotCaption} numberOfLines={2}>
            {shot.caption}
          </Text>
        </>
      ) : null}
    </Pressable>
  );
}

/** The web's PostTileGrid cell: square, rounded-xl, the first photo or the words. */
export function PostTile({ post }: { post: PostTileItem }) {
  const image = post.image_urls?.[0] ?? post.image_url;
  const words = post.caption ?? post.body ?? "";
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={words ? `Post: ${words}` : "Post"}
      onPress={() => router.push({ pathname: "/post/[id]", params: { id: post.id } })}
      style={styles.postTile}
    >
      {image ? (
        <Image source={{ uri: postThumbUrl(image) }} style={StyleSheet.absoluteFill} contentFit="cover" />
      ) : (
        <View style={styles.words}>
          <Text style={styles.wordsText} numberOfLines={5}>
            {words}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  heading: { marginBottom: 8, paddingHorizontal: 16, color: palette.faint, fontFamily: family.bold, fontSize: 12, letterSpacing: 1.2 },
  grid: { gap: 6, paddingHorizontal: 6 },
  gridRow: { flexDirection: "row", gap: 6 },
  filler: { flex: 1 },
  shotTile: { flex: 1, aspectRatio: 9 / 16, borderRadius: 12, overflow: "hidden", backgroundColor: palette.surface },
  play: { position: "absolute", right: 6, top: 6 },
  scrim: { position: "absolute", left: 0, right: 0, bottom: 0, height: 44 },
  shotCaption: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 6,
    paddingBottom: 4,
    color: "#ffffff",
    fontFamily: family.semibold,
    fontSize: 10,
    lineHeight: 12,
  },
  postTile: { flex: 1, aspectRatio: 1, borderRadius: 12, overflow: "hidden", backgroundColor: palette.surface },
  // flex items-center p-2 text-[11px] leading-snug text-muted, five lines.
  words: { flex: 1, justifyContent: "center", padding: 8 },
  wordsText: { color: palette.muted, fontFamily: family.normal, fontSize: 11, lineHeight: 15 },
});
