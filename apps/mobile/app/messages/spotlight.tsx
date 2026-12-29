import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Archive, ChevronDown, PenLine } from "lucide-react-native";
import { startFrom, storyOrder, unseen, type DiaryEntry } from "@hypefy/core/spotlight";
import { Avatar } from "@/avatar";
import { SettingsHeader } from "@/settings/Header";
import { NoticeStrip } from "@/settings/controls";
import { useNotice } from "@/settings/notice";
import { supabase } from "@/supabase";
import { signedIn } from "@/auth/who";
import { Paint } from "@/ui/Paint";
import { base, family, palette } from "@/theme";
import { Deck, answeringFor } from "@/spotlight/Deck";
import { cardHeight } from "@/spotlight/deck-pose";
import { deviceFiles } from "@/spotlight/files";
import { loadSpotlight, markSeen, readSeen, type Spotlight } from "@/spotlight/load";
import { FriendPageCard, YourPageCard } from "@/spotlight/PageCard";
import { PageEditor } from "@/spotlight/PageEditor";
import { ArchiveSheet } from "@/spotlight/ArchiveSheet";
import { Stories } from "@/spotlight/Stories";
import { SafetyMenu } from "@/safety/SafetyMenu";
import { PAGE_WORDS } from "@/spotlight/page";
import { useMyUpdate } from "@/spotlight/useMyUpdate";

const NO_FRESH: ReadonlySet<string> = new Set();

/**
 * Spotlight, the web's /messages/spotlight (DiaryHome): the first screen is
 * everyone else's pages as a deck, the top one whole and usable where it
 * lies; scroll, and every page is there one to a row, yours first. With
 * nobody else's page up the light falls on yours, or on the page to write.
 * Opened from the UpDates row in Messages, the deck starts on the page
 * that was tapped (?page=).
 *
 * Not here yet, and so different from the web:
 *  - **No floating reactions** over your page; who reacted is in the list
 *    at its foot, as on the web.
 */
export default function SpotlightScreen() {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { page: startAt } = useLocalSearchParams<{ page?: string }>();
  const [notice, say] = useNotice();
  const [userId, setUserId] = useState<string | null>(null);
  const [data, setData] = useState<Spotlight | null>(null);
  const [failed, setFailed] = useState(false);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(NO_FRESH);
  const [reacted, setReacted] = useState<Record<string, string>>({});
  const [hyped, setHyped] = useState<ReadonlySet<string>>(new Set());
  const [composing, setComposing] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  /** Which page is open full-screen, as a place in `others`. */
  const [storyAt, setStoryAt] = useState<number | null>(null);
  /** The page being reported. Full screen steps aside for it, then comes back. */
  const [reporting, setReporting] = useState<DiaryEntry | null>(null);

  const load = useCallback(async () => {
    try {
      const user = signedIn(await supabase.auth.getUser());
      if (!user) {
        router.replace("/");
        return;
      }
      const got = await loadSpotlight(supabase as never, user.id);
      // What was new when you arrived, captured once so the dots stay put
      // while you read; then everything is marked seen for next time.
      const seen = await readSeen(deviceFiles);
      setFresh(new Set(unseen(got.entries, seen).map((e) => e.userId)));
      void markSeen(deviceFiles, got.entries);
      setUserId(user.id);
      setReacted(got.myReactions);
      setHyped(new Set(got.myHypes));
      setData(got);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the screen's one load, on arrival
    void load();
  }, [load]);

  const serverMine = useMemo(() => data?.entries.find((e) => e.isSelf) ?? null, [data]);
  const update = useMyUpdate(serverMine, data?.me ?? null, userId);
  const { failed: removeFailed } = update;
  useEffect(() => {
    // The page's own words here (web DiaryComposer), not the UpDate's.
    if (removeFailed) say(PAGE_WORDS.down, "error");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- say is a fresh function each render
  }, [removeFailed]);

  const others = useMemo(() => startFrom(storyOrder(data?.entries ?? [], fresh), startAt), [data, fresh, startAt]);

  const onReacted = useCallback((id: string, emoji: string | null) => {
    setReacted((prev) => {
      const next = { ...prev };
      if (emoji) next[id] = emoji;
      else delete next[id];
      return next;
    });
  }, []);
  const onHyped = useCallback((id: string, on: boolean) => {
    setHyped((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  // The first screen, exactly: the window less the header.
  const room = height - (56 + insets.top);
  const cardH = cardHeight(width, room - 250);
  const deckWidth = width - 24;
  const listWidth = width - 24;

  const mine = update.mine;
  // A page saved here is a new one: the reactions were to the old one.
  const onMine = mine && serverMine && mine.text === serverMine.text && mine.createdAt === serverMine.createdAt ? (data?.onMine ?? []) : [];
  const alone = others.length === 0;
  const yours = mine ? (
    <YourPageCard entry={mine} reactions={onMine} onEdit={() => setComposing(true)} width={alone ? Math.min(360, listWidth) - 16 : listWidth} />
  ) : (
    <WriteYours me={data?.me ?? null} onPress={() => setComposing(true)} />
  );

  return (
    <View style={base.screen}>
      <SettingsHeader
        title="Spotlight"
        right={
          <Pressable accessibilityRole="button" accessibilityLabel="Past pages" onPress={() => setArchiveOpen(true)} style={styles.archive}>
            <Archive size={20} color={palette.foreground} />
          </Pressable>
        }
      />
      {failed ? (
        <View style={[base.screen, base.centre]}>
          <Text style={base.title}>Couldn&apos;t load Spotlight</Text>
          <Pressable accessibilityRole="button" onPress={() => void load()} style={styles.retry}>
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </View>
      ) : !data ? (
        <View style={[base.screen, base.centre]}>
          <ActivityIndicator color={palette.accent} />
        </View>
      ) : (
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: insets.bottom + 96 }}>
          {/* The spotlight: the whole first screen. */}
          <View style={[styles.spotlight, { minHeight: room }]}>
            {/* A light from above, onto the deck (web .pages-spotlight). */}
            <Paint css="radial-gradient(60% 42% at 50% 0%, rgba(255,255,255,0.085), transparent 72%)" />
            {alone ? (
              <View style={styles.alone}>{yours}</View>
            ) : (
              <Deck
                list={others}
                fresh={fresh}
                reacted={reacted}
                hyped={hyped}
                onReacted={onReacted}
                onHyped={onHyped}
                width={deckWidth}
                cardH={cardH}
                onOpen={(id) => setStoryAt(Math.max(0, others.findIndex((o) => o.userId === id)))}
              />
            )}
            <View style={styles.next}>
              {alone ? (
                <Text style={styles.nextText}>Nobody else has written today — theirs land here</Text>
              ) : (
                <>
                  <ChevronDown size={14} color={palette.faint} />
                  <Text style={styles.nextText}>Every page, below</Text>
                </>
              )}
            </View>
          </View>

          {/* Every page, one to a row. */}
          {!alone && (
            <View style={styles.list}>
              {yours}
              {others.map((e, i) => (
                <FriendPageCard
                  key={e.userId}
                  entry={e}
                  fresh={fresh.has(e.userId)}
                  answering={answeringFor(e.userId, reacted, hyped, onReacted, onHyped)}
                  onOpen={() => setStoryAt(i)}
                  shape="list"
                  width={listWidth}
                />
              ))}
            </View>
          )}
        </ScrollView>
      )}

      <PageEditor
        open={composing}
        onClose={() => setComposing(false)}
        current={
          update.current
            ? { ...update.current, color: update.current.color ?? serverMine?.color ?? null, imageUrl: update.current.imageUrl ?? null }
            : null
        }
        onSaved={update.saved}
        onRemove={update.remove}
        me={data?.me ?? null}
        userId={userId}
      />
      {storyAt !== null && !reporting && others.length > 0 && (
        <Stories
          list={others}
          start={Math.min(storyAt, others.length - 1)}
          onClose={() => setStoryAt(null)}
          answeringFor={(id) => answeringFor(id, reacted, hyped, onReacted, onHyped)}
          onReport={(i) => {
            setStoryAt(i);
            setReporting(others[i]);
          }}
        />
      )}
      {reporting && (
        <SafetyMenu
          open
          startAt="report"
          onClose={() => setReporting(null)}
          target={{
            type: "spotlight_page",
            id: reporting.userId,
            authorId: reporting.userId,
            username: reporting.username,
            writtenAt: reporting.createdAt,
          }}
          viewerId={userId}
        />
      )}
      <ArchiveSheet
        open={archiveOpen}
        onClose={() => setArchiveOpen(false)}
        hue={data?.me.hue ?? 280}
        name={data?.me.name ?? "You"}
        avatarUrl={data?.me.avatarUrl ?? null}
      />
      {update.undo ? (
        <View style={[styles.strip, { bottom: insets.bottom + 16 }]}>
          <Text style={styles.stripText} numberOfLines={1}>
            Page taken down
          </Text>
          <Pressable accessibilityRole="button" hitSlop={8} onPress={update.undo.run}>
            <Text style={styles.stripAction}>Undo</Text>
          </Pressable>
        </View>
      ) : (
        <NoticeStrip text={notice} bottom={insets.bottom + 16} />
      )}
    </View>
  );
}

/** With no page up: the page to write on, as a card (web DiaryComposer folded). */
function WriteYours({ me, onPress }: { me: Spotlight["me"] | null; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Write your page" onPress={onPress} style={styles.write}>
      <View style={styles.writeHead}>
        <Avatar name={me?.name ?? "You"} hue={me?.hue ?? 280} size={32} src={me?.avatarUrl ?? null} />
        <Text style={styles.writeName}>You</Text>
        <PenLine size={15} color={palette.muted} style={styles.writePen} />
      </View>
      <Text style={styles.writePrompt}>What&apos;s on your mind?</Text>
      <Text style={styles.writeSub}>Your circle sees it for 24 hours</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  spotlight: { justifyContent: "center", overflow: "hidden", paddingHorizontal: 12, paddingVertical: 16 },
  alone: { width: "100%", maxWidth: 360, alignSelf: "center", paddingHorizontal: 8 },
  next: { marginTop: 16, alignItems: "center", gap: 4 },
  nextText: { textAlign: "center", fontFamily: family.semibold, fontSize: 11, color: palette.faint },
  list: { gap: 16, paddingHorizontal: 12, paddingTop: 16 },
  archive: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  retry: { marginTop: 16, borderRadius: 999, backgroundColor: palette.surface, paddingHorizontal: 18, paddingVertical: 10 },
  retryText: { fontFamily: family.bold, fontSize: 14, color: palette.foreground },
  write: { gap: 10, borderRadius: 28, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface, padding: 16, minHeight: 200 },
  writeHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  writeName: { fontFamily: family.bold, fontSize: 14, color: palette.foreground },
  writePen: { marginLeft: "auto" },
  writePrompt: { marginTop: 16, fontFamily: family.extrabold, fontSize: 26, letterSpacing: -0.4, color: palette.faint },
  writeSub: { fontFamily: family.normal, fontSize: 12, color: palette.muted },
  strip: {
    position: "absolute",
    left: 16,
    right: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 16,
    backgroundColor: palette.elevated,
    borderWidth: 1,
    borderColor: palette.border,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  stripText: { flex: 1, fontFamily: family.semibold, fontSize: 14, color: palette.foreground },
  stripAction: { fontFamily: family.bold, fontSize: 14, color: palette.accent },
});
