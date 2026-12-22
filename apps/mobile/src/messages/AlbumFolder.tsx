import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Defs, LinearGradient, Path, Rect, Stop, ClipPath } from "react-native-svg";
import { Image } from "expo-image";
import { albumCount, type Album, type AlbumItem } from "@hypefy/core/chat-album";
import { CARD_H, CARD_W, GLASS_H, GLASS_PATH, H, px, RIM_PATH, W } from "@hypefy/core/media-folder";
import { family, palette } from "@/theme";
import { useLoadable } from "@/messages/MessageMedia";
import { SharedViewer, useStill } from "@/messages/SharedPanel";
import { sentAt } from "@/messages/shared";
import { albumMedia, folderDeck } from "@/messages/bubbles";

/**
 * Photos and videos sent together, drawn as the web's MediaFolder: up to
 * three photos standing out of the folder's left corner, leaning right, in
 * front of the glass front with the caption, "+n" on the front photo when
 * there are more. A tap opens the album full screen.
 *
 * Forced by the platform, and so different here:
 *  - **The glass is not blurred.** The web blurs what is behind it with
 *    backdrop-filter, which React Native does not have for an SVG-shaped
 *    area; the phone paints the same fill (82% and 80% opaque, so the blur
 *    was barely visible) clipped to the same folder path.
 *  - **The viewer** is the Shared screen's (SharedPanel SharedViewer):
 *    swipe, sender, time and close. The web's pinch zoom and reply-from-the-
 *    viewer are not ported. Your own albums show "You" with your initial,
 *    not your photo: the thread does not load your own profile.
 *  - **No caption caret**: the phone cannot edit an album's caption.
 */

const GLASS = {
  received: { fill: "rgba(34,34,34,0.82)", rim: "rgba(255,255,255,0.12)", sheen: 0.07, text: "#fff" },
  sent: { fill: "rgba(163,230,53,0.8)", rim: "rgba(236,252,203,0.55)", sheen: 0.18, text: palette.accentInk },
};

function Thumb({ item }: { item: AlbumItem }) {
  const src = useLoadable(item.url);
  const still = useStill(item.type === "video" ? src : null);
  const shown = item.type === "video" ? still : src;
  return shown ? <Image source={{ uri: shown }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null;
}

/** rgba(r,g,b,a) to the colour and opacity an SVG fill takes. */
function fillOf(css: string): { color: string; opacity: number } {
  const m = css.match(/rgba\((\d+),(\d+),(\d+),([\d.]+)\)/)!;
  return { color: `rgb(${m[1]},${m[2]},${m[3]})`, opacity: Number(m[4]) };
}

export function AlbumFolder({
  album,
  mine,
  messageId,
  senderId,
  at,
  sender,
  onHold,
}: {
  album: Album;
  mine: boolean;
  messageId: string;
  senderId: string;
  at: string;
  /** Who sent it, for the viewer's header. */
  sender: { name: string; hue: number; avatarUrl: string | null };
  onHold?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const { cards, hidden } = folderDeck(album);
  const look = mine ? GLASS.sent : GLASS.received;
  const fill = fillOf(look.fill);
  const clip = `fold${messageId.replace(/[^a-z0-9]/gi, "")}`;

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        onLongPress={onHold}
        accessibilityRole="button"
        accessibilityLabel={`${album.caption ? `${album.caption}, ` : ""}${albumCount(album.items)}`}
        style={({ pressed }) => [{ width: W, height: H }, pressed && styles.pressed]}
      >
        {cards.map((c, i) => (
          <View
            key={`${c.item.url}-${i}`}
            style={[
              styles.card,
              {
                width: CARD_W,
                height: CARD_H,
                left: c.left,
                top: c.top,
                // transform-origin 0% 100%: turn about the bottom-left corner.
                transform: [
                  { translateX: -CARD_W / 2 },
                  { translateY: CARD_H / 2 },
                  { rotate: `${c.rotate}deg` },
                  { translateX: CARD_W / 2 },
                  { translateY: -CARD_H / 2 },
                ],
              },
            ]}
          >
            <Thumb item={c.item} />
            {c.front && hidden > 0 && (
              <View style={[styles.more, { height: H - GLASS_H - c.top + px(6) }]}>
                <Text style={styles.moreText}>+{hidden}</Text>
              </View>
            )}
          </View>
        ))}
        <View style={[styles.glass, { width: W, height: GLASS_H }]}>
          <Svg width={W} height={GLASS_H} style={StyleSheet.absoluteFill}>
            <Defs>
              <ClipPath id={clip}>
                <Path d={GLASS_PATH} />
              </ClipPath>
              {/* linear-gradient(180deg, rgba(255,255,255,sheen), transparent 40%) over the fill */}
              <LinearGradient id={`${clip}s`} x1="0" y1="0" x2="0" y2="1">
                <Stop offset={0} stopColor="#fff" stopOpacity={look.sheen} />
                <Stop offset={0.4} stopColor="#fff" stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <Rect width={W} height={GLASS_H} fill={fill.color} fillOpacity={fill.opacity} clipPath={`url(#${clip})`} />
            <Rect width={W} height={GLASS_H} fill={`url(#${clip}s)`} clipPath={`url(#${clip})`} />
            <Path d={RIM_PATH} fill="none" strokeWidth={1} stroke={look.rim} />
          </Svg>
          {album.caption ? (
            <Text numberOfLines={2} style={[styles.caption, { color: look.text }]}>
              {album.caption}
            </Text>
          ) : null}
        </View>
      </Pressable>
      {open && (
        <SharedViewer
          items={albumMedia(messageId, senderId, at, album)}
          start={0}
          sender={sender}
          when={sentAt(at)}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  pressed: { transform: [{ scale: 0.97 }] },
  card: {
    position: "absolute",
    overflow: "hidden",
    borderRadius: 15,
    backgroundColor: palette.surface,
    elevation: 6,
    shadowColor: "#000",
    shadowOpacity: 0.35,
    shadowRadius: 7,
    shadowOffset: { width: 0, height: 4 },
  },
  more: { position: "absolute", left: 0, right: 0, top: 0, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.35)" },
  moreText: { fontSize: 24, fontFamily: family.semibold, color: "#fff" },
  glass: { position: "absolute", left: 0, bottom: 0, zIndex: 3, elevation: 7 },
  caption: { position: "absolute", left: 14, right: 14, bottom: 12, fontSize: 15, lineHeight: 18, fontFamily: family.semibold },
});
