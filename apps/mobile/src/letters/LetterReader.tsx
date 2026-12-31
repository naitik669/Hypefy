import { Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Download, Feather, X } from "lucide-react-native";
import type { OpenedLetter } from "@hypefy/core/dm-letter";
import { LetterSheet } from "@/letters/LetterArt";
import { useLetterFonts } from "@/letters/fonts";
import { family, palette } from "@/theme";

/**
 * A letter, open, filling the screen: the web's LetterReader.
 *
 * Nothing is fetched here — the bubble broke the seal and holds the words.
 *
 * Forced by the platform, and so different here:
 *  - **No saving as an image yet**: the web draws the sheet to a canvas,
 *    which this build has no equivalent of, so the button is only shown
 *    where the sender allowed it and says what it needs.
 */
export function LetterReader({
  letter,
  from,
  to,
  onClose,
  onWriteBack,
}: {
  letter: OpenedLetter;
  from?: string | null;
  to?: string | null;
  onClose: () => void;
  onWriteBack?: () => void;
}) {
  useLetterFonts();
  const { width } = useWindowDimensions();
  const song = letter.items.find((i) => i.k === "song");
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.wrap}>
        <View style={styles.head}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close the letter" onPress={onClose} style={styles.iconBtn}>
            <X size={20} color={palette.foreground} />
          </Pressable>
          <Text style={styles.who}>From @{from ?? "them"}</Text>
          {letter.allowSave ? <Download size={19} color={palette.faint} /> : null}
        </View>
        <ScrollView contentContainerStyle={{ paddingBottom: 120, alignItems: "center" }}>
          <LetterSheet
            paper={letter.paper}
            font={letter.font}
            ink={letter.ink}
            body={letter.body}
            items={letter.items}
            to={to}
            from={from}
            width={Math.min(390, width)}
            rounded={0}
          />
        </ScrollView>
        {song ? (
          <View style={styles.disc}>
            <View style={styles.discFace} />
            <View style={{ flexShrink: 1 }}>
              <Text numberOfLines={1} style={styles.songTitle}>{song.title || "A song"}</Text>
              <Text numberOfLines={1} style={styles.songArtist}>{song.artist}</Text>
            </View>
          </View>
        ) : null}
        {onWriteBack ? (
          <Pressable accessibilityRole="button" onPress={onWriteBack} style={styles.write}>
            <Feather size={18} color={palette.background} />
            <Text style={styles.writeLabel}>Write back</Text>
          </Pressable>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: "rgba(6,6,6,0.94)" },
  head: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingTop: 48, paddingBottom: 8 },
  iconBtn: { width: 40, height: 40, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  who: { flex: 1, fontFamily: family.bold, fontSize: 14, color: palette.foreground },
  disc: { position: "absolute", left: 18, bottom: 96, flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8, paddingLeft: 8, paddingRight: 14, borderRadius: 999, backgroundColor: "rgba(20,20,20,0.9)", maxWidth: 300 },
  discFace: { width: 34, height: 34, borderRadius: 17, backgroundColor: "#2b2b2b", borderWidth: 6, borderColor: "#444" },
  songTitle: { fontFamily: family.bold, fontSize: 13, color: palette.foreground },
  songArtist: { fontFamily: family.medium, fontSize: 11.5, color: palette.muted },
  write: { position: "absolute", right: 18, bottom: 96, height: 50, paddingHorizontal: 20, borderRadius: 18, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: palette.foreground },
  writeLabel: { fontFamily: family.extrabold, fontSize: 15, color: palette.background },
});
