import { useEffect, useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { X } from "lucide-react-native";
import { STICKER_BOX, fitInBox } from "@hypefy/core/sticker-box";
import { stickerTilt, stickerUrl, type Sticker } from "@hypefy/core/stickers";
import type { GiphySticker } from "@hypefy/core/giphy-sticker";
import type { MediaSize } from "@hypefy/core/chat-media";
import { supabase, supabaseUrl } from "@/supabase";
import { family, palette } from "@/theme";
import { chatMediaUrl, mediaBox, type Signer } from "./media";

/**
 * A sticker, a GIPHY sticker, a GIF or a photo in a chat: the web's
 * RealChatView bubbles for those kinds.
 */

/** The web's stroke: four hard white offsets, no blur (STROKE_FILTER). */
const STROKE = 3;
const OFFSETS = [
  [STROKE, 0],
  [-STROKE, 0],
  [0, STROKE],
  [0, -STROKE],
] as const;

/**
 * A sticker: the picture alone, no bubble, tilted by its message id.
 *
 * Platform-forced difference: the web outlines a "stroke" sticker with a
 * CSS drop-shadow filter, which React Native has no portable equivalent
 * for. The same outline is drawn here as four white silhouettes of the
 * picture (tintColor) offset by the same 3px, under the picture itself.
 */
export function StickerPicture({
  sticker,
  messageId,
  box = STICKER_BOX,
}: {
  sticker: Sticker;
  /** In a thread: tilts it by stickerTilt. The drawer passes none, so tiles stay level, as on the web. */
  messageId?: string;
  box?: { width: number; height: number };
}) {
  const size = fitInBox(sticker, box);
  const uri = stickerUrl(supabaseUrl, sticker.path);
  const tilt = messageId ? stickerTilt(messageId) : 0;
  return (
    <View style={[size, { transform: [{ rotate: `${tilt}deg` }] }]} accessibilityLabel="Sticker">
      {sticker.edge === "stroke" &&
        OFFSETS.map(([x, y]) => (
          <Image
            key={`${x},${y}`}
            source={{ uri }}
            alt=""
            tintColor="#fff"
            contentFit="contain"
            style={[StyleSheet.absoluteFill, { transform: [{ translateX: x }, { translateY: y }] }]}
          />
        ))}
      <Image source={{ uri }} alt="Sticker" contentFit="contain" style={StyleSheet.absoluteFill} />
    </View>
  );
}

/** A GIPHY sticker: drawn as a sticker is, from GIPHY's CDN, no outline. */
export function GiphyStickerPicture({ giphy, messageId }: { giphy: GiphySticker; messageId: string }) {
  const box = giphy.w && giphy.h ? fitInBox({ width: giphy.w, height: giphy.h }, STICKER_BOX) : STICKER_BOX;
  return (
    <Image
      source={{ uri: giphy.url }}
      alt="Sticker"
      contentFit="contain"
      accessibilityLabel="Sticker"
      style={{ width: box.width, height: box.height, transform: [{ rotate: `${stickerTilt(messageId)}deg` }] }}
    />
  );
}

/** Resolves a chat body to a loadable URL: signed for a photo, as-is for a GIF. */
export function useLoadable(url: string): string | null {
  const [state, setState] = useState<{ for: string; src: string | null } | null>(null);
  useEffect(() => {
    let dropped = false;
    void chatMediaUrl(supabase as unknown as Signer, url).then((src) => {
      if (!dropped) setState({ for: url, src });
    });
    return () => {
      dropped = true;
    };
  }, [url]);
  return state?.for === url ? state.src : null;
}

/**
 * A GIF or a photo: a rounded box at its own shape, a GIF badge, and the
 * time on a dark pill so it reads on any picture. A photo opens full
 * screen when tapped, as on the web; a GIF already plays where it is.
 */
export function MediaPicture({
  kind,
  url,
  size,
  when,
  onLongPress,
}: {
  kind: "gif" | "image";
  url: string;
  size: MediaSize | null;
  when: string;
  onLongPress?: () => void;
}) {
  const src = useLoadable(url);
  const [measured, setMeasured] = useState<MediaSize | null>(null);
  const [open, setOpen] = useState(false);
  const box = mediaBox(kind, size ?? measured);
  return (
    <>
      <Pressable
        onPress={kind === "image" ? () => setOpen(true) : undefined}
        onLongPress={onLongPress}
        accessibilityRole={kind === "image" ? "button" : "image"}
        accessibilityLabel={kind === "image" ? "Open photo" : "GIF"}
        style={[styles.box, box]}
      >
        {src && (
          <Image
            source={{ uri: src }}
            alt={kind === "gif" ? "GIF" : "Photo"}
            contentFit="cover"
            style={StyleSheet.absoluteFill}
            onLoad={(e) => {
              if (!size && e.source.width && e.source.height) setMeasured({ w: e.source.width, h: e.source.height });
            }}
          />
        )}
        {kind === "gif" && (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>GIF</Text>
          </View>
        )}
        <View style={styles.pill}>
          <Text style={styles.pillText}>{when}</Text>
        </View>
      </Pressable>
      {kind === "image" && (
        <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
          <View style={styles.full}>
            {src && <Image source={{ uri: src }} alt="Photo" contentFit="contain" style={StyleSheet.absoluteFill} />}
            <Pressable onPress={() => setOpen(false)} accessibilityLabel="Close" hitSlop={12} style={styles.close}>
              <X size={26} color="#fff" />
            </Pressable>
          </View>
        </Modal>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  box: { overflow: "hidden", borderRadius: 16, backgroundColor: palette.surface },
  badge: {
    position: "absolute",
    left: 8,
    top: 8,
    borderRadius: 6,
    backgroundColor: "rgba(0,0,0,0.6)",
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  badgeText: { color: "#fff", fontFamily: family.bold, fontSize: 9, letterSpacing: 0.5 },
  pill: {
    position: "absolute",
    right: 8,
    bottom: 6,
    borderRadius: 999,
    backgroundColor: "rgba(0,0,0,0.5)",
    paddingHorizontal: 6,
    paddingVertical: 3,
  },
  pillText: { color: "rgba(255,255,255,0.85)", fontFamily: family.medium, fontSize: 9 },
  full: { flex: 1, backgroundColor: "#000" },
  close: { position: "absolute", top: 48, right: 16 },
});
