import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { answerInvite, whoIs, type PlaylistInvite } from "@hypefy/core/playlists";
import { supabase } from "@/supabase";
import { Avatar } from "@/avatar";
import { palette, family } from "@/theme";

/**
 * Playlists you have been invited to, at the top of your Library: the web's
 * PlaylistInvites. An invitation has to be accepted; declining takes it
 * away and does not tell them.
 */
export function PlaylistInvites({
  initial,
  onJoined,
  say,
}: {
  initial: PlaylistInvite[];
  onJoined: () => void;
  say: (text: string) => void;
}) {
  const [invites, setInvites] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);

  const answer = async (inv: PlaylistInvite, accept: boolean) => {
    if (busy) return;
    setBusy(inv.playlistId);
    const failed = await answerInvite(supabase as never, inv.playlistId, accept);
    setBusy(null);
    if (failed) {
      say(failed);
      // Gone either way: withdrawn, or the playlist was deleted.
      if (failed.includes("gone")) setInvites((l) => l.filter((i) => i.playlistId !== inv.playlistId));
      return;
    }
    setInvites((l) => l.filter((i) => i.playlistId !== inv.playlistId));
    if (accept) {
      say(`Joined ${inv.name}`);
      onJoined();
    }
  };

  if (invites.length === 0) return null;
  return (
    <View style={styles.list}>
      {invites.map((inv) => (
        <View key={inv.playlistId} style={styles.card}>
          <Avatar name={inv.owner.name} hue={inv.owner.hue} size={40} src={inv.owner.avatarUrl ?? undefined} />
          <View style={styles.words}>
            <Text style={styles.name} numberOfLines={1}>
              {inv.emoji ? `${inv.emoji} ` : ""}
              {inv.name}
            </Text>
            <Text style={styles.who} numberOfLines={1}>
              {whoIs(inv.owner)} invited you
            </Text>
          </View>
          <Pressable accessibilityRole="button" disabled={busy === inv.playlistId} onPress={() => void answer(inv, false)} style={styles.decline}>
            <Text style={styles.declineText}>Decline</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={busy === inv.playlistId}
            onPress={() => void answer(inv, true)}
            style={[styles.join, busy === inv.playlistId && styles.dim]}
          >
            <Text style={styles.joinText}>Join</Text>
          </Pressable>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  // flex flex-col gap-2 px-4 pt-3
  list: { gap: 8, paddingHorizontal: 16, paddingTop: 12 },
  // rounded-2xl border border-border bg-surface px-3 py-3 gap-3
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  words: { flex: 1, minWidth: 0 },
  name: { color: palette.foreground, fontFamily: family.semibold, fontSize: 14 },
  who: { color: palette.muted, fontFamily: family.normal, fontSize: 12 },
  // h-9 rounded-xl px-2.5 text-xs bold text-muted
  decline: { height: 36, justifyContent: "center", borderRadius: 12, paddingHorizontal: 10 },
  declineText: { color: palette.muted, fontFamily: family.bold, fontSize: 12 },
  // h-9 rounded-xl bg-accent px-3.5 text-xs extrabold text-accent-ink
  join: { height: 36, justifyContent: "center", borderRadius: 12, backgroundColor: palette.accent, paddingHorizontal: 14 },
  joinText: { color: palette.accentInk, fontFamily: family.extrabold, fontSize: 12 },
  dim: { opacity: 0.6 },
});
