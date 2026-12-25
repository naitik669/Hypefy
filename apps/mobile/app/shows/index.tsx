import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Clapperboard, Plus, Users } from "lucide-react-native";
import { SHOW_ARCHIVE_DAYS } from "@hypefy/core/show-media";
import { archiveBadge, archiveDaysLeft } from "@hypefy/core/showcase-board";
import { isRestricted } from "@hypefy/core/show-audience";
import { MAX_COLLAB_TITLE, collabTitleReady } from "@hypefy/core/show-collab";
import { HypeIcon } from "@/glyphs";
import { Sheet } from "@/library/Sheet";
import { SettingsHeader } from "@/settings/Header";
import { EmptyNote, NoticeStrip, SectionLabel } from "@/settings/controls";
import { useNotice } from "@/settings/notice";
import { ShowStill } from "@/shows/ShowStill";
import { SHOWS_WORDS, archiveNote, createCollab, loadYourShows, timeLeft, type YourShow, type YourShows } from "@/shows/mine";
import { supabase } from "@/supabase";
import { onGone } from "@/own/held";
import { base, family, palette } from "@/theme";

/**
 * Your Shows — the web's /shows: the shared Shows you are in or were asked
 * into, what is up now with the time it has left, and the archive (yours
 * alone, cleared SHOW_ARCHIVE_DAYS after each ends unless a Showcase holds
 * it), with Shared (start a shared Show) and New in the header.
 *
 * The empty state uses the compact note, not the web's drawn TV scene:
 * the scene's art is an SVG the phone does not have yet (a porting gap).
 */
export default function YourShowsScreen() {
  const insets = useSafeAreaInsets();
  const [notice, say] = useNotice();
  const [data, setData] = useState<YourShows | null | undefined>(undefined);
  const [starting, setStarting] = useState(false);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let dropped = false;
      const read = async () => {
        const me = (await supabase.auth.getUser()).data.user?.id;
        const got = me ? await loadYourShows(supabase as never, me) : null;
        if (!dropped) setData(got);
      };
      void read();
      // One deleted or taken back while you look at the list (own/held).
      const stop = onGone(() => void read());
      return () => {
        dropped = true;
        stop();
      };
    }, []),
  );

  async function make() {
    if (busy || !collabTitleReady(title)) return;
    setBusy(true);
    const id = await createCollab(supabase as never, title);
    setBusy(false);
    if (!id) {
      say(SHOWS_WORDS.newCollabFailed, "error");
      return;
    }
    setStarting(false);
    setTitle("");
    router.push({ pathname: "/shows/collab/[collabId]", params: { collabId: id } });
  }

  const newShow = () => router.push({ pathname: "/create", params: { mode: "show" } });
  const empty = data && data.live.length === 0 && data.archive.length === 0 && data.collabs.length === 0;

  return (
    <View style={base.screen}>
      <SettingsHeader
        title="Your Shows"
        right={
          <View style={styles.headerButtons}>
            <Pressable accessibilityRole="button" accessibilityLabel="Start a shared Show" onPress={() => setStarting(true)} style={styles.sharedButton}>
              <Users size={14} color={palette.foreground} />
              <Text style={styles.sharedText}>Shared</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Add a Show" onPress={newShow} style={styles.newButton}>
              <Plus size={15} color={palette.accentInk} />
              <Text style={styles.newText}>New</Text>
            </Pressable>
          </View>
        }
      />
      {data === undefined ? (
        <ActivityIndicator style={styles.spinner} color={palette.muted} />
      ) : data === null ? null : empty ? (
        <View style={styles.empty}>
          <EmptyNote full icon={Clapperboard} title={SHOWS_WORDS.emptyTitle} text={SHOWS_WORDS.emptyText} />
          <Pressable accessibilityRole="button" onPress={newShow} style={styles.cta}>
            <Text style={styles.ctaText}>{SHOWS_WORDS.emptyCta}</Text>
          </Pressable>
        </View>
      ) : (
        <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 40 }]}>
          {data.collabs.length > 0 && (
            <View style={styles.block}>
              <SectionLabel gap={8}>Shared</SectionLabel>
              <View style={styles.collabs}>
                {data.collabs.map((c) => (
                  <Pressable
                    key={c.id}
                    accessibilityRole="link"
                    onPress={() => router.push({ pathname: "/shows/collab/[collabId]", params: { collabId: c.id } })}
                    style={styles.collab}
                  >
                    <View style={styles.collabIcon}>
                      <Users size={17} color={palette.accent} />
                    </View>
                    <View style={styles.collabText}>
                      <Text style={styles.collabTitle} numberOfLines={1}>
                        {c.title}
                      </Text>
                      <Text style={styles.collabSub}>{c.joined ? SHOWS_WORDS.joined : SHOWS_WORDS.asked}</Text>
                    </View>
                    {!c.joined && (
                      <View style={styles.joinPill}>
                        <Text style={styles.joinText}>Join</Text>
                      </View>
                    )}
                  </Pressable>
                ))}
              </View>
            </View>
          )}

          {data.live.length > 0 && (
            <View style={styles.block}>
              <SectionLabel gap={8}>Up now</SectionLabel>
              <View style={styles.grid}>
                {data.live.map((s) => (
                  <Tile key={s.id} s={s} badge={timeLeft(s.expires_at)} />
                ))}
              </View>
            </View>
          )}

          {data.archive.length > 0 && (
            <View style={styles.block}>
              <SectionLabel gap={8}>Archive</SectionLabel>
              <Text style={styles.note}>{archiveNote(SHOW_ARCHIVE_DAYS)}</Text>
              <View style={styles.grid}>
                {data.archive.map((s) => {
                  const b = archiveBadge(archiveDaysLeft(s.expires_at) ?? SHOW_ARCHIVE_DAYS, (s.showcase_items?.length ?? 0) > 0);
                  return <Tile key={s.id} s={s} badge={b.text} warn={b.warn} />;
                })}
              </View>
            </View>
          )}
        </ScrollView>
      )}

      <Sheet open={starting} onClose={() => setStarting(false)} title={SHOWS_WORDS.newCollabTitle}>
        <View style={styles.sheet}>
          <TextInput
            autoFocus
            value={title}
            maxLength={MAX_COLLAB_TITLE}
            onChangeText={setTitle}
            onSubmitEditing={() => void make()}
            placeholder="Goa trip"
            placeholderTextColor={palette.muted}
            accessibilityLabel="What to call it"
            style={styles.input}
          />
          <Pressable
            accessibilityRole="button"
            disabled={busy || !collabTitleReady(title)}
            onPress={() => void make()}
            style={[styles.start, (busy || !collabTitleReady(title)) && styles.startOff]}
          >
            <Text style={styles.startText}>{busy ? "Starting…" : "Start it"}</Text>
          </Pressable>
          <Text style={styles.sheetNote}>{SHOWS_WORDS.newCollabNote}</Text>
        </View>
      </Sheet>
      <NoticeStrip text={notice} bottom={insets.bottom + 16} />
    </View>
  );
}

function Tile({ s, badge, warn = false }: { s: YourShow; badge: string; warn?: boolean }) {
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={s.caption ?? "Show"}
      onPress={() => router.push({ pathname: "/shows/[showId]", params: { showId: s.id } })}
      style={styles.tile}
    >
      <ShowStill show={s} />
      <View style={styles.badgeBar} pointerEvents="none">
        <Text style={[styles.badge, warn && styles.badgeWarn]}>{badge}</Text>
      </View>
      {s.hype_count > 0 && (
        <View style={styles.hypes} pointerEvents="none">
          <Text style={styles.hypesText}>{s.hype_count}</Text>
        </View>
      )}
      {isRestricted(s.audience) && (
        <View style={styles.room} pointerEvents="none">
          <HypeIcon size={9} color={palette.hype} fill={palette.hype} />
          <Text style={styles.roomText}>Hype buddies</Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  spinner: { marginTop: 48 },
  headerButtons: { flexDirection: "row", alignItems: "center", gap: 8 },
  sharedButton: { height: 36, flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, backgroundColor: palette.elevated, paddingHorizontal: 12 },
  sharedText: { color: palette.foreground, fontSize: 12, fontFamily: family.bold },
  newButton: { height: 36, flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, backgroundColor: palette.accent, paddingHorizontal: 12 },
  newText: { color: palette.accentInk, fontSize: 12, fontFamily: family.bold },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", paddingBottom: 80 },
  cta: { marginTop: 16, height: 44, justifyContent: "center", borderRadius: 999, backgroundColor: palette.accent, paddingHorizontal: 20 },
  ctaText: { color: palette.accentInk, fontSize: 14, fontFamily: family.bold },
  body: { paddingHorizontal: 16, paddingTop: 12 },
  block: { marginBottom: 24 },
  collabs: { gap: 8 },
  collab: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 16, backgroundColor: palette.surface, paddingHorizontal: 12, paddingVertical: 12 },
  collabIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: palette.elevated, alignItems: "center", justifyContent: "center" },
  collabText: { flex: 1, minWidth: 0 },
  collabTitle: { color: palette.foreground, fontSize: 14, fontFamily: family.bold },
  collabSub: { color: palette.muted, fontSize: 12, fontFamily: family.normal },
  joinPill: { borderRadius: 999, backgroundColor: palette.accent, paddingHorizontal: 10, paddingVertical: 4 },
  joinText: { color: palette.accentInk, fontSize: 11, fontFamily: family.extrabold },
  note: { marginBottom: 8, color: palette.muted, fontSize: 12, fontFamily: family.normal },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tile: { width: "31.6%", aspectRatio: 3 / 4, overflow: "hidden", borderRadius: 12, backgroundColor: "#000" },
  badgeBar: { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.5)", paddingHorizontal: 8, paddingBottom: 6, paddingTop: 8 },
  badge: { color: "#fff", fontSize: 10, fontFamily: family.bold },
  badgeWarn: { color: palette.hype },
  hypes: { position: "absolute", right: 6, top: 6, borderRadius: 999, backgroundColor: "rgba(0,0,0,0.55)", paddingHorizontal: 6, paddingVertical: 2 },
  hypesText: { color: "#fff", fontSize: 10, fontFamily: family.bold },
  room: { position: "absolute", left: 6, top: 6, flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, backgroundColor: "rgba(0,0,0,0.6)", paddingHorizontal: 6, paddingVertical: 2 },
  roomText: { color: palette.hype, fontSize: 10, fontFamily: family.bold },
  sheet: { gap: 12, paddingHorizontal: 16, paddingBottom: 16 },
  input: { height: 48, borderRadius: 12, backgroundColor: palette.surface, paddingHorizontal: 16, color: palette.foreground, fontSize: 14, fontFamily: family.normal },
  start: { height: 48, borderRadius: 12, backgroundColor: palette.accent, alignItems: "center", justifyContent: "center" },
  startOff: { opacity: 0.4 },
  startText: { color: palette.accentInk, fontSize: 14, fontFamily: family.extrabold },
  sheetNote: { color: palette.muted, fontSize: 12, fontFamily: family.normal },
});
