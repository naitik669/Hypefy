import { Pressable, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { Music, Pause, Play } from "lucide-react-native";
import { originalShotId, type Track } from "@hypefy/core/track";
import { preview, usePlayingTrackId } from "@/music/preview";
import { palette, family } from "@/theme";

/**
 * One sound in a list: the web's SoundRow (src/components/saved/SoundRow.tsx)
 * — a cover that plays it, its name, and whatever the list offers on the
 * right. Original audio wears a round cover, a song a squared one.
 *
 * Not ported: the name opening the sound's page (/sounds has no phone
 * screen yet), so here the name is words, not a link.
 */
export function SoundRow({ track, right, onPlay }: { track: Track; right?: React.ReactNode; onPlay?: (track: Track) => void }) {
  const playing = usePlayingTrackId() === track.id;
  const original = originalShotId(track.id) !== null;
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={playing ? `Pause ${track.title}` : `Play ${track.title}`}
        accessibilityState={{ selected: playing }}
        onPress={() => {
          onPlay?.(track);
          preview.playPreview(track);
        }}
        style={[styles.cover, { borderRadius: original ? 22 : 12 }]}
      >
        {track.artwork ? (
          <Image source={{ uri: track.artwork }} style={StyleSheet.absoluteFill} contentFit="cover" />
        ) : (
          <View style={[StyleSheet.absoluteFill, styles.centre]}>
            <Music size={16} color={palette.faint} />
          </View>
        )}
        <View style={[StyleSheet.absoluteFill, styles.centre, styles.scrim]}>
          {playing ? <Pause size={15} color="#ffffff" fill="#ffffff" /> : <Play size={15} color="#ffffff" fill="#ffffff" />}
        </View>
      </Pressable>
      <View style={styles.words}>
        <Text style={[styles.title, playing && styles.on]} numberOfLines={1}>
          {track.title}
        </Text>
        {track.artist ? (
          <Text style={styles.artist} numberOfLines={1}>
            {track.artist}
          </Text>
        ) : null}
      </View>
      {right}
    </View>
  );
}

const styles = StyleSheet.create({
  // flex items-center gap-3 px-4 py-2
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 8 },
  // h-11 w-11 bg-surface
  cover: { width: 44, height: 44, overflow: "hidden", backgroundColor: palette.surface },
  centre: { alignItems: "center", justifyContent: "center" },
  scrim: { backgroundColor: "rgba(0, 0, 0, 0.4)" },
  words: { flex: 1, minWidth: 0 },
  title: { color: palette.foreground, fontFamily: family.semibold, fontSize: 14 },
  on: { color: palette.accent },
  artist: { color: palette.muted, fontFamily: family.normal, fontSize: 12 },
});
