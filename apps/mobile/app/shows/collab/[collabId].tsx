import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Check, LogOut, Plus, UserPlus, Users } from "lucide-react-native";
import { COLLAB_CAP, canPostInto, contributorLine, hasRoom, memberState, type CollabMember } from "@hypefy/core/show-collab";
import { Avatar } from "@/avatar";
import { Sheet } from "@/library/Sheet";
import { SettingsHeader } from "@/settings/Header";
import { EmptyNote, NoticeStrip } from "@/settings/controls";
import { useNotice } from "@/settings/notice";
import { ShowStill } from "@/shows/ShowStill";
import { SHOWS_WORDS, inviteToCollab, joinCollab, leaveCollab, loadCollab, offerable, type CollabPage } from "@/shows/mine";
import { supabase } from "@/supabase";
import { base, family, palette } from "@/theme";

/**
 * One shared Show — the web's /shows/collab/[collabId] (CollabView): the
 * title, who is behind it (an unanswered invitation faded, not hidden),
 * Join for an invitee, Add to it / invite / leave for a member, and what
 * has been posted, each tile saying whose it is. Every Show still belongs
 * to whoever posted it and opens in the ordinary viewer.
 */
export default function CollabScreen() {
  const { collabId } = useLocalSearchParams<{ collabId: string }>();
  const id = String(collabId);
  const insets = useSafeAreaInsets();
  const [notice, say] = useNotice();
  const [me, setMe] = useState<string | null>(null);
  const [page, setPage] = useState<CollabPage | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [justInvited, setJustInvited] = useState<string[]>([]);

  const reload = useCallback(async () => {
    const user = (await supabase.auth.getUser()).data.user;
    const got = user ? await loadCollab(supabase as never, id, user.id) : null;
    return { me: user?.id ?? null, got };
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      let dropped = false;
      void reload().then((r) => {
        if (dropped) return;
        setMe(r.me);
        setPage(r.got);
      });
      return () => {
        dropped = true;
      };
    }, [reload]),
  );

  const members: CollabMember[] = useMemo(() => (page?.people ?? []).map((p) => ({ userId: p.id, joined: p.joined })), [page]);

  if (page === undefined) {
    return (
      <View style={base.screen}>
        <SettingsHeader title="Shared Show" />
        <ActivityIndicator style={styles.spinner} color={palette.muted} />
      </View>
    );
  }
  if (page === null) {
    // The web's GoneScreen for a Show: not there and not yours are the same answer.
    return (
      <View style={base.screen}>
        <SettingsHeader title="Shared Show" />
        <View style={styles.gone}>
          <EmptyNote full icon={Users} title="This Show's off air" text="It was deleted, expired, or isn't available right now." />
        </View>
      </View>
    );
  }

  const state = memberState(page.ownerId, members, me);
  const joined = page.people.filter((p) => p.joined);
  const room = hasRoom(members) && justInvited.length + members.length < COLLAB_CAP;
  const offer = offerable(page.candidates, page.people, justInvited);
  const owner = state === "owner";

  async function join() {
    setBusy(true);
    const ok = await joinCollab(supabase as never, id);
    setBusy(false);
    if (!ok) {
      say(SHOWS_WORDS.joinFailed, "error");
      return;
    }
    const r = await reload();
    setPage(r.got);
  }

  async function invite(userId: string) {
    if (!(await inviteToCollab(supabase as never, id, userId))) {
      say(SHOWS_WORDS.inviteFailed, "error");
      return;
    }
    setJustInvited((v) => [...v, userId]);
  }

  function askLeave() {
    Alert.alert(owner ? SHOWS_WORDS.closeTitle : SHOWS_WORDS.leaveTitle, owner ? SHOWS_WORDS.closeBody : SHOWS_WORDS.leaveBody, [
      { text: "Cancel", style: "cancel" },
      {
        text: owner ? "Close it" : "Leave",
        style: "destructive",
        onPress: async () => {
          setBusy(true);
          const ok = await leaveCollab(supabase as never, id);
          setBusy(false);
          if (!ok) {
            say(SHOWS_WORDS.leaveFailed, "error");
            return;
          }
          router.replace("/shows");
        },
      },
    ]);
  }

  return (
    <View style={base.screen}>
      <SettingsHeader title="Shared Show" />
      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 40 }]}>
        <Text style={styles.title}>{page.title}</Text>
        <View style={styles.line}>
          <Users size={14} color={palette.muted} />
          <Text style={styles.lineText}>{contributorLine(joined.map((p) => p.name))}</Text>
        </View>

        <View style={styles.people}>
          {page.people.map((p) => (
            <View key={p.id} style={[styles.person, !p.joined && styles.personAsked]}>
              <Avatar name={p.name} hue={p.hue} size={24} src={p.avatarUrl} />
              <Text style={styles.personName}>{p.name}</Text>
              {!p.joined && <Text style={styles.askedText}>asked</Text>}
            </View>
          ))}
        </View>

        {state === "invited" && (
          <View style={styles.invite}>
            <Text style={styles.inviteTitle}>{SHOWS_WORDS.invitedTitle}</Text>
            <Text style={styles.inviteText}>{SHOWS_WORDS.invitedText}</Text>
            <Pressable accessibilityRole="button" disabled={busy} onPress={() => void join()} style={[styles.joinButton, busy && styles.off]}>
              <Text style={styles.joinButtonText}>Join it</Text>
            </Pressable>
          </View>
        )}

        {canPostInto(state) && (
          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push({ pathname: "/create", params: { mode: "show", collab: id } })}
              style={styles.add}
            >
              <Plus size={16} color={palette.accentInk} />
              <Text style={styles.addText}>Add to it</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Invite somebody" disabled={!room} onPress={() => setInviting(true)} style={[styles.square, !room && styles.dim]}>
              <UserPlus size={17} color={palette.foreground} />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={owner ? "Close this Show" : "Leave this Show"} disabled={busy} onPress={askLeave} style={styles.square}>
              <LogOut size={17} color={palette.muted} />
            </Pressable>
          </View>
        )}

        {page.shows.length === 0 ? (
          <EmptyNote
            icon={Users}
            title={SHOWS_WORDS.emptyCollab}
            text={canPostInto(state) ? SHOWS_WORDS.emptyCollabCanPost : SHOWS_WORDS.emptyCollabCannot}
          />
        ) : (
          <View style={styles.grid}>
            {page.shows.map((s) => {
              const who = page.people.find((p) => p.id === s.user_id);
              return (
                <Pressable
                  key={s.id}
                  accessibilityRole="link"
                  accessibilityLabel={s.caption ?? "Show"}
                  onPress={() => router.push({ pathname: "/shows/[showId]", params: { showId: s.id } })}
                  style={styles.tile}
                >
                  <ShowStill show={s} />
                  {who && (
                    <View style={styles.whose} pointerEvents="none">
                      <Avatar name={who.name} hue={who.hue} size={16} src={who.avatarUrl} />
                      <Text style={styles.whoseText} numberOfLines={1}>
                        {who.name}
                      </Text>
                    </View>
                  )}
                </Pressable>
              );
            })}
          </View>
        )}
      </ScrollView>

      <Sheet open={inviting} onClose={() => setInviting(false)} title="Ask somebody in">
        <View style={styles.sheet}>
          <Text style={styles.sheetNote}>Anybody in a shared Show can bring somebody in. {COLLAB_CAP} people at most.</Text>
          {offer.length === 0 && <Text style={styles.nobody}>{SHOWS_WORDS.nobodyLeft}</Text>}
          {offer.map((p) => (
            <Pressable key={p.id} accessibilityRole="button" onPress={() => void invite(p.id)} style={styles.candidate}>
              <Avatar name={p.name} hue={p.hue} size={36} src={p.avatarUrl} />
              <View style={styles.candidateText}>
                <Text style={styles.candidateName} numberOfLines={1}>
                  {p.name}
                </Text>
                {p.username && (
                  <Text style={styles.candidateUser} numberOfLines={1}>
                    @{p.username}
                  </Text>
                )}
              </View>
              <UserPlus size={16} color={palette.muted} />
            </Pressable>
          ))}
          {justInvited.length > 0 && (
            <View style={styles.asked}>
              <Check size={13} color={palette.accent} />
              <Text style={styles.askedLine}>
                Asked {justInvited.length} {justInvited.length === 1 ? "person" : "people"}.
              </Text>
            </View>
          )}
        </View>
      </Sheet>
      <NoticeStrip text={notice} bottom={insets.bottom + 16} />
    </View>
  );
}

const styles = StyleSheet.create({
  spinner: { marginTop: 48 },
  gone: { flex: 1, justifyContent: "center", paddingBottom: 80 },
  body: { paddingHorizontal: 16, paddingTop: 12 },
  title: { color: palette.foreground, fontSize: 24, lineHeight: 30, fontFamily: family.extrabold },
  line: { marginTop: 4, marginBottom: 20, flexDirection: "row", alignItems: "center", gap: 6 },
  lineText: { color: palette.muted, fontSize: 14, fontFamily: family.normal },
  people: { marginBottom: 20, flexDirection: "row", flexWrap: "wrap", gap: 8 },
  person: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 999, backgroundColor: palette.surface, paddingVertical: 4, paddingLeft: 4, paddingRight: 12 },
  personAsked: { opacity: 0.5 },
  personName: { color: palette.foreground, fontSize: 12, fontFamily: family.semibold },
  askedText: { color: palette.faint, fontSize: 10, fontFamily: family.bold },
  invite: { marginBottom: 20, borderRadius: 16, borderWidth: 1, borderColor: "rgba(163,230,53,0.4)", backgroundColor: "rgba(163,230,53,0.06)", padding: 16 },
  inviteTitle: { color: palette.foreground, fontSize: 14, fontFamily: family.semibold },
  inviteText: { marginTop: 4, color: palette.muted, fontSize: 12, fontFamily: family.normal },
  joinButton: { marginTop: 12, height: 44, borderRadius: 12, backgroundColor: palette.accent, alignItems: "center", justifyContent: "center" },
  joinButtonText: { color: palette.accentInk, fontSize: 14, fontFamily: family.extrabold },
  off: { opacity: 0.5 },
  actions: { marginBottom: 20, flexDirection: "row", gap: 8 },
  add: { flex: 1, height: 44, borderRadius: 12, backgroundColor: palette.accent, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  addText: { color: palette.accentInk, fontSize: 14, fontFamily: family.extrabold },
  square: { width: 44, height: 44, borderRadius: 12, backgroundColor: palette.elevated, alignItems: "center", justifyContent: "center" },
  dim: { opacity: 0.4 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tile: { width: "31.6%", aspectRatio: 3 / 4, overflow: "hidden", borderRadius: 12, backgroundColor: "#000" },
  whose: { position: "absolute", left: 0, right: 0, bottom: 0, flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: "rgba(0,0,0,0.55)", paddingHorizontal: 6, paddingBottom: 6, paddingTop: 8 },
  whoseText: { flex: 1, color: "#fff", fontSize: 10, fontFamily: family.bold },
  sheet: { paddingHorizontal: 16, paddingBottom: 16, gap: 4 },
  sheetNote: { paddingBottom: 8, color: palette.muted, fontSize: 12, fontFamily: family.normal },
  nobody: { paddingVertical: 32, textAlign: "center", color: palette.muted, fontSize: 14, fontFamily: family.normal },
  candidate: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 12, paddingHorizontal: 8, paddingVertical: 8 },
  candidateText: { flex: 1, minWidth: 0 },
  candidateName: { color: palette.foreground, fontSize: 14, fontFamily: family.semibold },
  candidateUser: { color: palette.muted, fontSize: 12, fontFamily: family.normal },
  asked: { flexDirection: "row", alignItems: "center", gap: 6, paddingTop: 12 },
  askedLine: { color: palette.accent, fontSize: 12, fontFamily: family.normal },
});
