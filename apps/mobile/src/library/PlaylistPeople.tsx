import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { LogOut, Search, UserPlus, X } from "lucide-react-native";
import {
  invite,
  loadCandidates,
  loadMembers,
  removeMember,
  whoIs,
  type PlaylistMember,
  type PlaylistPerson,
  type PlaylistRole,
} from "@hypefy/core/playlists";
import { supabase } from "@/supabase";
import { Avatar } from "@/avatar";
import { Sheet } from "@/library/Sheet";
import { filterCandidates, peopleButton, peopleWords, roleLine } from "@/library/people";
import { palette, family } from "@/theme";

/**
 * Who a playlist is shared with: the web's PlaylistPeople. A row of faces
 * under the name opens the list. The owner invites (people they follow who
 * follow them back) and can remove anyone or take back an invitation; a
 * member sees who else is in it and can leave. Until it is shared, its
 * owner sees only "Invite".
 *
 * Forced by the platform: leaving is confirmed with the system's Alert.
 */
export function PlaylistPeople({
  playlistId,
  playlistName,
  role,
  userId,
  onLeft,
  say,
}: {
  playlistId: string;
  playlistName: string;
  role: PlaylistRole;
  userId: string;
  onLeft: () => void;
  say: (t: string, tone?: "error") => void;
}) {
  const [members, setMembers] = useState<PlaylistMember[]>([]);
  const [open, setOpen] = useState(false);
  const [candidates, setCandidates] = useState<PlaylistPerson[] | null>(null);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const owner = role === "owner";

  useEffect(() => {
    let live = true;
    void loadMembers(supabase as never, playlistId).then((m) => {
      if (live) setMembers(m);
    });
    return () => {
      live = false;
    };
  }, [playlistId]);

  useEffect(() => {
    if (!open || !owner) return;
    let live = true;
    void loadCandidates(supabase as never, playlistId).then((c) => {
      if (live) setCandidates(c);
    });
    return () => {
      live = false;
    };
  }, [open, owner, playlistId]);

  const send = async (p: PlaylistPerson) => {
    if (busy) return;
    setBusy(p.id);
    const failed = await invite(supabase as never, playlistId, p.id);
    setBusy(null);
    if (failed) return say(failed, "error");
    setCandidates((c) => (c ?? []).filter((x) => x.id !== p.id));
    setMembers((m) => [...m, { ...p, status: "invited", isOwner: false }]);
    say(peopleWords.invited(whoIs(p)));
  };

  const remove = async (m: PlaylistMember) => {
    if (busy) return;
    setBusy(m.id);
    const failed = await removeMember(supabase as never, playlistId, m.id);
    setBusy(null);
    if (failed) return say(failed, "error");
    setMembers((l) => l.filter((x) => x.id !== m.id));
    say(peopleWords.removed(m, whoIs(m)));
  };

  const leave = () => {
    setOpen(false);
    Alert.alert(peopleWords.leaveTitle(playlistName), peopleWords.leaveBody, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Leave",
        style: "destructive",
        onPress: () =>
          void removeMember(supabase as never, playlistId).then((failed) => {
            if (failed) return say(failed, "error");
            say(peopleWords.left(playlistName));
            onLeft();
          }),
      },
    ]);
  };

  const button = peopleButton(members, owner);
  const shown = filterCandidates(candidates ?? [], q);

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={button.kind === "invite" ? "Invite people to this playlist" : "People in this playlist"}
        onPress={() => setOpen(true)}
        style={styles.button}
      >
        {button.kind === "faces" ? (
          <>
            <View style={styles.faces}>
              {button.faces.map((m, i) => (
                <View key={m.id} style={[styles.face, i > 0 && styles.overlap]}>
                  <Avatar name={m.name} hue={m.hue} size={24} src={m.avatarUrl ?? undefined} />
                </View>
              ))}
            </View>
            <Text style={styles.buttonText}>{button.label}</Text>
          </>
        ) : (
          <>
            <View style={styles.plus}>
              <UserPlus size={13} strokeWidth={2.6} color={palette.accentInk} />
            </View>
            <Text style={styles.buttonText}>Invite</Text>
          </>
        )}
      </Pressable>

      <Sheet open={open} onClose={() => setOpen(false)} title="People">
        <View style={styles.list}>
          {members.map((m) => (
            <View key={m.id} style={styles.row}>
              <Avatar name={m.name} hue={m.hue} size={40} src={m.avatarUrl ?? undefined} />
              <View style={styles.words}>
                <Text style={styles.name} numberOfLines={1}>
                  {m.name}
                  {m.id === userId ? " (you)" : ""}
                </Text>
                <Text style={styles.sub} numberOfLines={1}>
                  {roleLine(m)}
                </Text>
              </View>
              {owner && !m.isOwner ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={m.status === "invited" ? `Take back ${whoIs(m)}'s invitation` : `Remove ${whoIs(m)}`}
                  disabled={busy === m.id}
                  onPress={() => void remove(m)}
                  style={styles.x}
                >
                  {busy === m.id ? <ActivityIndicator size="small" color={palette.muted} /> : <X size={17} color={palette.muted} />}
                </Pressable>
              ) : null}
            </View>
          ))}

          {!owner ? (
            <Pressable accessibilityRole="button" onPress={leave} style={styles.leave}>
              <LogOut size={16} color={palette.danger} />
              <Text style={styles.leaveText}>Leave playlist</Text>
            </Pressable>
          ) : (
            <>
              <Text style={styles.kicker}>INVITE</Text>
              <Text style={styles.blurb}>{peopleWords.inviteBlurb}</Text>
              <View style={styles.search}>
                <Search size={16} color={palette.faint} />
                <TextInput
                  value={q}
                  onChangeText={setQ}
                  placeholder="Search"
                  placeholderTextColor={palette.faint}
                  accessibilityLabel="Search people to invite"
                  style={styles.input}
                />
              </View>
              {candidates === null ? (
                <View style={styles.wait}>
                  <ActivityIndicator color={palette.muted} />
                </View>
              ) : shown.length === 0 ? (
                <Text style={styles.none}>{candidates.length === 0 ? peopleWords.nobodyLeft : peopleWords.nobodyNamed}</Text>
              ) : (
                shown.map((p) => (
                  <View key={p.id} style={styles.row}>
                    <Avatar name={p.name} hue={p.hue} size={40} src={p.avatarUrl ?? undefined} />
                    <View style={styles.words}>
                      <Text style={styles.name} numberOfLines={1}>
                        {p.name}
                      </Text>
                      {p.username ? (
                        <Text style={styles.sub} numberOfLines={1}>
                          @{p.username}
                        </Text>
                      ) : null}
                    </View>
                    <Pressable accessibilityRole="button" disabled={busy === p.id} onPress={() => void send(p)} style={[styles.invite, busy === p.id && styles.dim]}>
                      {busy === p.id ? <ActivityIndicator size="small" color={palette.accentInk} /> : <Text style={styles.inviteText}>Invite</Text>}
                    </Pressable>
                  </View>
                ))
              )}
            </>
          )}
        </View>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  // mt-3 gap-2 rounded-pill bg-elevated py-1.5 pl-1.5 pr-3.5 text-xs bold ring-1 ring-border
  button: {
    marginTop: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 999,
    backgroundColor: palette.elevated,
    borderWidth: 1,
    borderColor: palette.border,
    paddingVertical: 6,
    paddingLeft: 6,
    paddingRight: 14,
  },
  buttonText: { color: palette.foreground, fontFamily: family.bold, fontSize: 12 },
  faces: { flexDirection: "row" },
  // ring-2 ring-background, -space-x-2
  face: { borderRadius: 14, borderWidth: 2, borderColor: palette.background },
  overlap: { marginLeft: -8 },
  plus: { width: 24, height: 24, borderRadius: 12, backgroundColor: palette.accent, alignItems: "center", justifyContent: "center" },
  list: { paddingBottom: 16 },
  // flex items-center gap-3 px-2 py-2.5
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 8, paddingVertical: 10 },
  words: { flex: 1, minWidth: 0 },
  name: { color: palette.foreground, fontFamily: family.semibold, fontSize: 14 },
  sub: { color: palette.muted, fontFamily: family.normal, fontSize: 12 },
  x: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  // mx-2 mt-2 h-11 rounded-2xl border border-border text-sm bold text-danger
  leave: { marginHorizontal: 8, marginTop: 8, height: 44, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", borderRadius: 16, borderWidth: 1, borderColor: palette.border },
  leaveText: { color: palette.danger, fontFamily: family.bold, fontSize: 14 },
  // px-2 pb-1 pt-5 text-xs bold uppercase tracking-widest text-faint
  kicker: { paddingHorizontal: 8, paddingBottom: 4, paddingTop: 20, color: palette.faint, fontFamily: family.bold, fontSize: 12, letterSpacing: 1.2 },
  blurb: { paddingHorizontal: 8, paddingBottom: 8, color: palette.muted, fontFamily: family.normal, fontSize: 12, lineHeight: 19.5 },
  // mx-2 mb-1 h-10 rounded-2xl border border-border bg-surface px-3
  search: { marginHorizontal: 8, marginBottom: 4, height: 40, flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 16, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface, paddingHorizontal: 12 },
  input: { flex: 1, minWidth: 0, padding: 0, color: palette.foreground, fontFamily: family.normal, fontSize: 14 },
  wait: { paddingVertical: 32, alignItems: "center" },
  none: { paddingHorizontal: 24, paddingVertical: 32, textAlign: "center", color: palette.muted, fontFamily: family.normal, fontSize: 14 },
  // h-9 min-w-[72px] rounded-xl bg-accent px-3 text-xs extrabold
  invite: { height: 36, minWidth: 72, alignItems: "center", justifyContent: "center", borderRadius: 12, backgroundColor: palette.accent, paddingHorizontal: 12 },
  inviteText: { color: palette.accentInk, fontFamily: family.extrabold, fontSize: 12 },
  dim: { opacity: 0.6 },
});
