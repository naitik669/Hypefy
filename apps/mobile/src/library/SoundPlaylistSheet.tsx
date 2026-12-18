import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { Check } from "lucide-react-native";
import type { Folder } from "@hypefy/core/folders";
import { playlistsHolding, setSoundPlaylists, sharedLine } from "@hypefy/core/playlists";
import type { Track } from "@hypefy/core/track";
import { supabase } from "@/supabase";
import { Sheet } from "@/library/Sheet";
import { FolderArt } from "@/library/FolderArt";
import { reloadFolders } from "@/library/shelf";
import { palette, family } from "@/theme";

/**
 * Which playlists a sound is in: the web's SoundPlaylistSheet. Tick the ones
 * it should be in and press Done; it is put in exactly those and kept in
 * your Library either way.
 */
/** `onClose(true)` once it was filed: filing a sound keeps it in the Library too (the web's onClose(changed)). */
export function SoundPlaylistSheet({ track, onClose, say }: { track: Track; onClose: (changed?: boolean) => void; say: (t: string) => void }) {
  const [playlists, setPlaylists] = useState<Folder[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    void Promise.all([reloadFolders(supabase as never), playlistsHolding(supabase as never, track.id)]).then(([list, holding]) => {
      if (!live) return;
      const got = list ?? [];
      setPlaylists(got);
      setPicked(new Set(got.filter((f) => holding.has(f.id)).map((f) => f.id)));
    });
    return () => {
      live = false;
    };
  }, [track.id]);

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const done = async () => {
    if (saving) return;
    setSaving(true);
    const ok = await setSoundPlaylists(supabase as never, track, [...picked]);
    setSaving(false);
    if (!ok) {
      say("Couldn't update playlists");
      return;
    }
    say(picked.size ? `In ${picked.size} ${picked.size === 1 ? "playlist" : "playlists"}` : "Taken out of your playlists");
    onClose(true);
  };

  return (
    <Sheet
      open
      onClose={() => onClose(false)}
      title="Add to a playlist"
      footer={
        <Pressable accessibilityRole="button" disabled={saving || playlists === null} onPress={() => void done()} style={[styles.done, (saving || playlists === null) && styles.dim]}>
          {saving ? <ActivityIndicator color={palette.accentInk} /> : null}
          <Text style={styles.doneText}>Done</Text>
        </Pressable>
      }
    >
      {playlists === null ? (
        <View style={styles.wait}>
          <ActivityIndicator color={palette.muted} />
        </View>
      ) : playlists.length === 0 ? (
        <Text style={styles.none}>You have no playlists yet. Make one in your Library with the + button.</Text>
      ) : (
        <View style={styles.list}>
          {playlists.map((f) => {
            const on = picked.has(f.id);
            const shared = sharedLine(f);
            return (
              <Pressable key={f.id} accessibilityRole="checkbox" accessibilityState={{ checked: on }} onPress={() => toggle(f.id)} style={styles.row}>
                <FolderArt folder={f} size={44} />
                <View style={styles.words}>
                  <Text style={styles.name} numberOfLines={1}>
                    {f.name}
                  </Text>
                  <Text style={styles.sub} numberOfLines={1}>
                    {f.itemCount} {f.itemCount === 1 ? "item" : "items"}
                    {shared ? ` · ${shared}` : ""}
                  </Text>
                </View>
                <View style={[styles.tick, on ? styles.tickOn : styles.tickOff]}>{on ? <Check size={14} strokeWidth={3} color={palette.accentInk} /> : null}</View>
              </Pressable>
            );
          })}
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  wait: { paddingVertical: 40, alignItems: "center" },
  // px-6 py-10 text-center text-sm text-muted
  none: { paddingHorizontal: 24, paddingVertical: 40, textAlign: "center", color: palette.muted, fontFamily: family.normal, fontSize: 14 },
  list: { paddingBottom: 8 },
  // flex items-center gap-3 rounded-xl px-2 py-2
  row: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 12, paddingHorizontal: 8, paddingVertical: 8 },
  words: { flex: 1, minWidth: 0 },
  name: { color: palette.foreground, fontFamily: family.semibold, fontSize: 14 },
  sub: { color: palette.muted, fontFamily: family.normal, fontSize: 12 },
  tick: { width: 24, height: 24, borderRadius: 12, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  tickOn: { borderColor: palette.accent, backgroundColor: palette.accent },
  tickOff: { borderColor: palette.border },
  // h-12 w-full rounded-2xl bg-accent text-sm extrabold
  done: { height: 48, flexDirection: "row", gap: 8, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: palette.accent },
  doneText: { color: palette.accentInk, fontFamily: family.extrabold, fontSize: 14 },
  dim: { opacity: 0.6 },
});
