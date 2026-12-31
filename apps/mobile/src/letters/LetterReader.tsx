import { useEffect } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Download, Feather, X } from "lucide-react-native";
import { SHEET_H, SHEET_W, type OpenedLetter } from "@hypefy/core/dm-letter";
import { preview } from "@/music/preview";
import { usePlayingTrackId } from "@/music/preview";
import { LetterDisc } from "@/letters/LetterArt";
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
 *  - **The song plays through the app's one player** (music/preview), which
 *    is what stops a letter and a Shot singing over each other.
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
  // One id per letter's song, so the player can tell it from a Shot's.
  const songId = `letter:${song?.src ?? "none"}`;
  const playingId = usePlayingTrackId();

  // The song starts when the letter opens and stops when it closes, and
  // `claim` hands playback back to whatever was singing before.
  useEffect(() => {
    if (!song?.src) return;
    return preview.claim({ id: songId, title: song.title, artist: song.artist, artwork: song.art ?? "", preview: song.src });
  }, [song?.src, song?.title, song?.artist, song?.art, songId]);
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
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${playingId === songId ? "Pause" : "Play"} ${song.title || "the song"}`}
            onPress={() =>
              song.src
                ? preview.playPreview({ id: songId, title: song.title, artist: song.artist, artwork: song.art ?? "", preview: song.src })
                : undefined
            }
            style={[
              styles.disc,
              {
                // Where the sender left it, kept on screen; bottom left to start.
                left: Math.max(12, Math.min(width - 170, (song.x / SHEET_W) * width)),
                bottom: Math.max(96, Math.min(360, SHEET_H - song.y - 40)),
              },
            ]}
          >
            <LetterDisc title={song.title || "A song"} artist={song.artist} art={song.art} size={34} />
          </Pressable>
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
  disc: { position: "absolute", flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8, paddingLeft: 8, paddingRight: 14, borderRadius: 999, backgroundColor: "rgba(20,20,20,0.9)", maxWidth: 300 },
  discFace: { width: 34, height: 34, borderRadius: 17, backgroundColor: "#2b2b2b", borderWidth: 6, borderColor: "#444" },
  songTitle: { fontFamily: family.bold, fontSize: 13, color: palette.foreground },
  songArtist: { fontFamily: family.medium, fontSize: 11.5, color: palette.muted },
  write: { position: "absolute", right: 18, bottom: 96, height: 50, paddingHorizontal: 20, borderRadius: 18, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: palette.foreground },
  writeLabel: { fontFamily: family.extrabold, fontSize: 15, color: palette.background },
});
