import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { ListPlus, Music, X } from "lucide-react-native";
import { unsaveSound } from "@hypefy/core/sound-shelf";
import type { Track } from "@hypefy/core/track";
import { supabase } from "@/supabase";
import { preview } from "@/music/preview";
import { EmptyNote } from "@/settings/controls";
import { SoundRow } from "@/library/SoundRow";
import { REMOVE_FAILED, SOUNDS_EMPTY } from "@/library/shelf";
import { composerRouteFor } from "@/sounds/page";
import { family, palette, radius } from "@/theme";

/**
 * The Library's Sounds tab: the web's LibrarySounds — play one, or take it
 * out of your Library (put back with the web's words if that is refused).
 *
 * …and Add to a playlist (the web's SoundPlaylistSheet, opened by the
 * caller through `onFile`).
 *
 * …and **Use**, the camera on Shot with the song chosen (sounds/page.ts).
 */
export function LibrarySounds({ userId, initial, onError, onFile }: { userId: string; initial: Track[]; onError: (message: string) => void; onFile: (track: Track) => void }) {
  const [sounds, setSounds] = useState(initial);
  // Leaving the Library stops what it was playing, as the web's does.
  useEffect(() => () => preview.stop(), []);

  const remove = async (track: Track) => {
    const before = sounds;
    setSounds((s) => s.filter((t) => t.id !== track.id));
    if (!(await unsaveSound(supabase as never, userId, track.id))) {
      setSounds(before);
      onError(REMOVE_FAILED);
    }
  };

  if (sounds.length === 0) return <EmptyNote icon={Music} title={SOUNDS_EMPTY.title} text={SOUNDS_EMPTY.text} />;

  return (
    <View style={styles.list}>
      {sounds.map((t) => (
        <SoundRow
          key={t.id}
          track={t}
          right={
            <View style={styles.right}>
              <Pressable accessibilityRole="link" onPress={() => router.push(composerRouteFor(t))} style={styles.use}>
                <Text style={styles.useText}>Use</Text>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={`Add ${t.title} to a playlist`} onPress={() => onFile(t)} style={styles.x}>
                <ListPlus size={18} color={palette.muted} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${t.title} from your Library`}
                onPress={() => void remove(t)}
                style={styles.x}
              >
                <X size={16} color={palette.faint} />
              </Pressable>
            </View>
          }
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { paddingBottom: 16 },
  right: { flexDirection: "row", alignItems: "center", gap: 4 },
  // rounded-pill border border-border px-3 py-1.5 text-xs font-bold text-foreground
  use: { borderRadius: radius.pill, borderWidth: 1, borderColor: palette.border, paddingHorizontal: 12, paddingVertical: 6 },
  useText: { color: palette.foreground, fontFamily: family.bold, fontSize: 12 },
  x: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
});
