import { StyleSheet, Text, View } from "react-native";
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from "react-native-svg";
import { Image } from "expo-image";
import { Bookmark } from "lucide-react-native";
import { folderCells, folderPaint, type Folder, type FolderCover, type Hsl } from "@hypefy/core/folders";

/**
 * A playlist, drawn: the web's FolderArt (src/components/saved/FolderArt.tsx)
 * — a tile in the playlist's colour with its newest things set into it as a
 * mosaic, or its emoji (else a bookmark) when it is empty.
 *
 * Forced by the platform, and so different here:
 *  - **The colour is SVG, not CSS.** React Native has no CSS gradients, so
 *    the web's radial glow and 160-degree linear are drawn with
 *    react-native-svg from core's folderPaint, the very numbers folderFill
 *    writes as CSS for the web.
 *  - **No inset highlight or drop shadow.** RN has no inset box-shadow; the
 *    web's 1px top highlight and soft shadow under the tile are left out.
 *  - **A Shot with no poster shows the mosaic's dark cell**; the web asks
 *    the video for a frame, which the phone's image view cannot.
 */

const SIZES = {
  chip: { outer: 14, inner: 8, inset: 0.11, icon: 18, emoji: 20 },
  tile: { outer: 22, inner: 14, inset: 0.075, icon: 26, emoji: 36 },
  hero: { outer: 34, inner: 24, inset: 0.065, icon: 40, emoji: 72 },
} as const;

const hsl = (c: Hsl) => `hsl(${c.h}, ${c.s}%, ${c.l}%)`;

// 160deg in CSS points down and a little right: (sin 160, -cos 160).
const DX = Math.sin((160 * Math.PI) / 180) / 2;
const DY = -Math.cos((160 * Math.PI) / 180) / 2;

export function FolderArt({
  folder,
  size,
  variant = "tile",
}: {
  folder: Pick<Folder, "id" | "emoji" | "color" | "coverUrl" | "covers">;
  size: number;
  variant?: keyof typeof SIZES;
}) {
  const p = folderPaint(folder.color, folder.id);
  const pics = folderCells(folder);
  const s = SIZES[variant];
  const id = `f${variant}${folder.id.replace(/[^a-z0-9]/gi, "")}`;
  const inset = Math.round(size * s.inset);

  return (
    <View style={{ width: size, height: size, borderRadius: s.outer, overflow: "hidden" }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={`${id}l`} x1={0.5 - DX} y1={0.5 - DY} x2={0.5 + DX} y2={0.5 + DY}>
            <Stop offset={0} stopColor={hsl(p.from)} />
            <Stop offset={1} stopColor={hsl(p.to)} />
          </LinearGradient>
          {/* radial-gradient(120% 90% at 0% 0%, glow, transparent glowStop) */}
          <RadialGradient id={`${id}r`} cx={0} cy={0} fx={0} fy={0} rx={size * 1.2} ry={size * 0.9} gradientUnits="userSpaceOnUse">
            <Stop offset={0} stopColor={hsl(p.glow)} stopOpacity={p.glow.a} />
            <Stop offset={p.glowStop} stopColor={hsl(p.glow)} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width={size} height={size} fill={`url(#${id}l)`} />
        <Rect width={size} height={size} fill={`url(#${id}r)`} />
      </Svg>
      {pics.length === 0 ? (
        <View style={[StyleSheet.absoluteFill, styles.centre]}>
          {folder.emoji ? (
            <Text style={{ fontSize: s.emoji, lineHeight: s.emoji * 1.15 }}>{folder.emoji}</Text>
          ) : (
            <View style={styles.faded}>
              <Bookmark size={s.icon} strokeWidth={2.2} color={hsl(p.ink)} />
            </View>
          )}
        </View>
      ) : (
        <View style={[styles.mosaic, { top: inset, left: inset, right: inset, bottom: inset, borderRadius: s.inner }]}>
          <Mosaic pics={pics} />
        </View>
      )}
    </View>
  );
}

/** One to four pictures: one fills, two split, three is one tall and two stacked, four is two by two. */
function Mosaic({ pics }: { pics: FolderCover[] }) {
  const cell = (c: FolderCover, key: number) => (
    <View key={key} style={styles.cell}>
      {c.thumb ? <Image source={{ uri: c.thumb }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
    </View>
  );
  if (pics.length === 1) return cell(pics[0], 0);
  if (pics.length === 2)
    return (
      <View style={styles.row}>
        {cell(pics[0], 0)}
        {cell(pics[1], 1)}
      </View>
    );
  if (pics.length === 3)
    return (
      <View style={styles.row}>
        {cell(pics[0], 0)}
        <View style={styles.col}>
          {cell(pics[1], 1)}
          {cell(pics[2], 2)}
        </View>
      </View>
    );
  return (
    <View style={styles.col}>
      <View style={styles.row}>
        {cell(pics[0], 0)}
        {cell(pics[1], 1)}
      </View>
      <View style={styles.row}>
        {cell(pics[2], 2)}
        {cell(pics[3], 3)}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  centre: { alignItems: "center", justifyContent: "center" },
  faded: { opacity: 0.75 },
  // grid gap-[2px] overflow-hidden bg-black/25
  mosaic: { position: "absolute", overflow: "hidden", backgroundColor: "rgba(0, 0, 0, 0.25)" },
  row: { flex: 1, flexDirection: "row", gap: 2 },
  col: { flex: 1, gap: 2 },
  cell: { flex: 1, overflow: "hidden", backgroundColor: "rgba(0, 0, 0, 0.25)" },
});
