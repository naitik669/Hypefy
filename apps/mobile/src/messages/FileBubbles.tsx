import { useState } from "react";
import { Alert, Linking, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Image } from "expo-image";
import { Download, FileText, Play, X } from "lucide-react-native";
import { attachmentSize } from "@hypefy/core/chat-shared";
import type { MediaSize } from "@hypefy/core/chat-media";
import { family, palette } from "@/theme";
import type { ChatDocument } from "@/messages/files";
import { useLoadable } from "@/messages/MessageMedia";
import { ViewerVideo, useStill } from "@/messages/SharedPanel";
import { mediaBox } from "@/messages/media";

/**
 * A file in a chat (web RealChatView's document bubble): its name and size;
 * a tap opens it by its signed link in the phone's own browser or viewer.
 */
export function DocumentBubble({ doc, mine, onHold }: { doc: ChatDocument; mine: boolean; onHold?: () => void }) {
  const src = useLoadable(doc.url);
  const faint = mine ? "rgba(26,46,5,0.7)" : palette.muted;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`Open ${doc.name}`}
      accessibilityHint={onHold ? "Hold for reactions and actions" : undefined}
      onPress={() => {
        // Not a link until the signed URL exists, as on the web.
        if (src) Linking.openURL(src).catch(() => Alert.alert("Couldn't open that file"));
      }}
      onLongPress={onHold}
      style={[styles.doc, mine ? styles.docMine : styles.docTheirs]}
    >
      <View style={[styles.docIcon, { backgroundColor: mine ? "rgba(26,46,5,0.15)" : palette.elevated }]}>
        <FileText size={17} color={mine ? palette.accentInk : palette.foreground} />
      </View>
      <View style={styles.docWords}>
        <Text numberOfLines={1} style={[styles.docName, mine && { color: palette.accentInk }]}>
          {doc.name}
        </Text>
        <Text style={[styles.docSize, { color: faint }]}>{doc.size !== undefined ? attachmentSize(doc.size) : "Tap to open"}</Text>
      </View>
      <Download size={15} color={faint} />
    </Pressable>
  );
}

/**
 * A video in a chat: the web's black box at the clip's own shape, with the
 * time on a pill.
 *
 * Platform difference: the web plays it in the bubble with the browser's
 * controls. Here the bubble is a still with a play mark and a tap plays it
 * full screen: an Android player is a native surface that holds a decoder,
 * and a thread keeps many messages mounted at once.
 */
export function VideoBubble({ url, size, when, onHold }: { url: string; size: MediaSize | null; when: string; onHold?: () => void }) {
  const insets = useSafeAreaInsets();
  const src = useLoadable(url);
  const still = useStill(src);
  const [measured, setMeasured] = useState<MediaSize | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Play video"
        accessibilityHint={onHold ? "Hold for reactions and actions" : undefined}
        onPress={() => setOpen(true)}
        onLongPress={onHold}
        style={[styles.video, mediaBox("video", size ?? measured)]}
      >
        {still && (
          <Image
            source={{ uri: still }}
            alt="Video"
            contentFit="cover"
            style={StyleSheet.absoluteFill}
            onLoad={(e) => {
              if (!size && e.source.width && e.source.height) setMeasured({ w: e.source.width, h: e.source.height });
            }}
          />
        )}
        <View style={styles.play}>
          <Play size={22} color="#fff" fill="#fff" />
        </View>
        <View style={styles.pill}>
          <Text style={styles.pillText}>{when}</Text>
        </View>
      </Pressable>
      {open && (
        <Modal visible transparent animationType="fade" onRequestClose={() => setOpen(false)}>
          <View style={styles.full}>
            {src && <ViewerVideo src={src} />}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              hitSlop={12}
              onPress={() => setOpen(false)}
              style={[styles.close, { top: insets.top + 12 }]}
            >
              <X size={26} color="#fff" />
            </Pressable>
          </View>
        </Modal>
      )}
    </>
  );
}

/** The video waiting in the composer: a still of it, marked as a video. */
export function ClipThumb({ uri }: { uri: string }) {
  const still = useStill(uri);
  return (
    <View style={styles.thumb}>
      {still && <Image source={{ uri: still }} alt="Video to send" contentFit="cover" style={StyleSheet.absoluteFill} />}
      <Play size={18} color="#fff" fill="#fff" />
    </View>
  );
}

const styles = StyleSheet.create({
  doc: { flexDirection: "row", alignItems: "center", gap: 10, maxWidth: 240, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 10 },
  docMine: { borderBottomRightRadius: 6, backgroundColor: palette.accent },
  docTheirs: { borderBottomLeftRadius: 6, backgroundColor: palette.surface },
  docIcon: { width: 36, height: 36, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  docWords: { flexShrink: 1, flexGrow: 1, minWidth: 0 },
  docName: { fontFamily: family.semibold, fontSize: 14, color: palette.foreground },
  docSize: { fontFamily: family.normal, fontSize: 10 },
  video: { overflow: "hidden", borderRadius: 16, backgroundColor: "#000", alignItems: "center", justifyContent: "center" },
  play: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.45)" },
  pill: { position: "absolute", right: 8, bottom: 6, borderRadius: 999, backgroundColor: "rgba(0,0,0,0.6)", paddingHorizontal: 6, paddingVertical: 3 },
  pillText: { fontFamily: family.medium, fontSize: 9, color: "rgba(255,255,255,0.85)" },
  full: { flex: 1, backgroundColor: "#000" },
  close: { position: "absolute", right: 16 },
  thumb: { width: 64, height: 64, overflow: "hidden", borderRadius: 8, alignItems: "center", justifyContent: "center", backgroundColor: "#000" },
});
