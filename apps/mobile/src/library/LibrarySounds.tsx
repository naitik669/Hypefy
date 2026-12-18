import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Music, X } from "lucide-react-native";
import { unsaveSound } from "@hypefy/core/sound-shelf";
import type { Track } from "@hypefy/core/track";
import { supabase } from "@/supabase";
import { preview } from "@/music/preview";
import { EmptyNote } from "@/settings/controls";
import { SoundRow } from "@/library/SoundRow";
import { REMOVE_FAILED, SOUNDS_EMPTY } from "@/library/shelf";
import { palette } from "@/theme";

/**
 * The Library's Sounds tab: the web's LibrarySounds — play one, or take it
 * out of your Library (put back with the web's words if that is refused).
 *
 * Not ported yet, each a gap: **Use** (the Shot composer cannot take a
 * sound on the phone) and **Add to a playlist** (the playlist sheet comes
 * with making and editing playlists).
 */
export function LibrarySounds({ userId, initial, onError }: { userId: string; initial: Track[]; onError: (message: string) => void }) {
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
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Remove ${t.title} from your Library`}
              onPress={() => void remove(t)}
              style={styles.x}
            >
              <X size={16} color={palette.faint} />
            </Pressable>
          }
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { paddingBottom: 16 },
  x: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
});
