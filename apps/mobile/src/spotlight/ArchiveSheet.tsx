import { useEffect, useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Clipboard from "expo-clipboard";
import { Image as ExpoImage } from "expo-image";
import { Check, Copy, Lock, Music, Star, Trash2, X } from "lucide-react-native";
import {
  ENDED_LONG,
  ENDED_SHORT,
  archiveDay,
  archivePeriods,
  pageDayAndTime,
  type ArchivedDiary,
} from "@hypefy/core/spotlight";
import { diaryTheme, fillSize } from "@hypefy/core/diary-page";
import { Avatar } from "@/avatar";
import { Sheet } from "@/library/Sheet";
import { supabase } from "@/supabase";
import { Paint } from "@/ui/Paint";
import { family, palette } from "@/theme";
import { ARCHIVE_WORDS, forgetPage, loadArchive, without } from "@/spotlight/archive";
import { PagePhoto, SongLine } from "@/spotlight/PageCard";

/** A page on the shelf, px. Three and a bit fit across a phone. */
const CARD = 132;
/** The covers on a closed pile. */
const COVER = 54;

/**
 * Your past pages, kept in piles (web DiaryArchiveSheet): a pile per
 * period, closed, its top pages fanned like covers; open one and it lays
 * out sideways, each page as the page it was. Tap one to open it.
 */
export function ArchiveSheet({
  open,
  onClose,
  hue,
  name,
  avatarUrl,
}: {
  open: boolean;
  onClose: () => void;
  hue: number;
  name: string;
  avatarUrl: string | null;
}) {
  const [items, setItems] = useState<ArchivedDiary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [forgetting, setForgetting] = useState<string | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const [reading, setReading] = useState<ArchivedDiary | null>(null);

  useEffect(() => {
    if (!open) return;
    let live = true;
    void loadArchive(supabase as never).then((got) => {
      if (!live) return;
      if (!got) setFailed(true);
      else {
        setFailed(false);
        setItems(got);
        setOpened(archivePeriods(got)[0]?.label ?? null);
      }
    });
    return () => {
      live = false;
    };
  }, [open]);

  async function forget(writtenAt: string) {
    setForgetting(writtenAt);
    const done = await forgetPage(supabase as never, writtenAt);
    setForgetting(null);
    if (!done) {
      setFailed(true);
      return;
    }
    setItems((prev) => without(prev, writtenAt));
    setReading((r) => (r?.writtenAt === writtenAt ? null : r));
  }

  const piles = archivePeriods(items ?? []);

  return (
    <Sheet open={open} onClose={onClose} title="Past pages">
      <View style={styles.only}>
        <Lock size={12} color={palette.muted} />
        <Text style={styles.onlyText}>Only you</Text>
      </View>
      {failed && <Text style={styles.failed}>{ARCHIVE_WORDS.failed}</Text>}
      {items === null && !failed ? (
        <View style={styles.loading}>
          <ActivityIndicator color={palette.muted} />
        </View>
      ) : items && items.length === 0 ? (
        <Text style={styles.empty}>{ARCHIVE_WORDS.empty}</Text>
      ) : (
        <ScrollView style={styles.scroll} contentContainerStyle={styles.piles}>
          {piles.map((pile) => {
            const isOpen = opened === pile.label;
            return (
              <View key={pile.label}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: isOpen }}
                  onPress={() => setOpened(isOpen ? null : pile.label)}
                  style={styles.pile}
                >
                  <View style={{ width: COVER + 14, height: COVER * 1.25 }}>
                    {pile.items.slice(0, 3).map((d, i) => (
                      <View
                        key={d.writtenAt}
                        style={[styles.cover, { width: COVER, zIndex: 3 - i, transform: [{ translateX: i * 7 }, { rotate: `${(i - 1) * 6}deg` }] }]}
                      >
                        <MiniPage page={d} hue={hue} width={COVER} cover />
                      </View>
                    ))}
                  </View>
                  <View style={styles.pileWords}>
                    <Text style={styles.pileLabel}>{pile.label}</Text>
                    <Text style={styles.pileCount}>
                      {pile.items.length} page{pile.items.length === 1 ? "" : "s"}
                    </Text>
                  </View>
                  <Text style={styles.pileAction}>{isOpen ? "Close" : "Open"}</Text>
                </Pressable>
                {isOpen && (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.shelf}>
                    {pile.items.map((d) => (
                      <Pressable
                        key={d.writtenAt}
                        accessibilityRole="button"
                        accessibilityLabel={`Open the page from ${archiveDay(d.writtenAt)}`}
                        onPress={() => setReading(d)}
                        style={{ width: CARD }}
                      >
                        <MiniPage page={d} hue={hue} width={CARD} />
                        <View style={styles.dayRow}>
                          <Text style={styles.day} numberOfLines={1}>
                            {archiveDay(d.writtenAt)}
                          </Text>
                          {!!ENDED_SHORT[d.endedHow] && (
                            <Text style={styles.ended} numberOfLines={1}>
                              · {ENDED_SHORT[d.endedHow]}
                            </Text>
                          )}
                        </View>
                      </Pressable>
                    ))}
                  </ScrollView>
                )}
              </View>
            );
          })}
        </ScrollView>
      )}
      <PastPage
        page={reading}
        hue={hue}
        name={name}
        avatarUrl={avatarUrl}
        onClose={() => setReading(null)}
        onDelete={(w) => void forget(w)}
        deleting={forgetting !== null && forgetting === reading?.writtenAt}
      />
    </Sheet>
  );
}

/** One past page, small; a cover is the same without its words. */
function MiniPage({ page, hue, width, cover = false }: { page: ArchivedDiary; hue: number; width: number; cover?: boolean }) {
  const theme = diaryTheme(page.color, hue);
  const text = page.text?.trim() ?? "";
  return (
    <View style={[styles.mini, { width }]}>
      <Paint css={theme.background} clip={styles.miniClip} />
      {page.imageUrl && (
        <>
          <ExpoImage source={{ uri: page.imageUrl }} style={StyleSheet.absoluteFill} contentFit="cover" />
          <Paint css="linear-gradient(to top, rgba(0,0,0,0.55), transparent)" />
        </>
      )}
      {!cover && !!text && (
        <View style={styles.miniWords}>
          <Text numberOfLines={5} style={[styles.miniText, { fontSize: Math.max(10, Math.round(fillSize(text, width - 20) * 0.62)) }]}>
            {text}
          </Text>
        </View>
      )}
      {!cover && page.track && (
        <View style={styles.miniSong}>
          <Music size={10} color="rgba(255,255,255,0.7)" />
        </View>
      )}
    </View>
  );
}

/**
 * One past page, opened (web PastPageView): the page as it was, then when
 * it went up, how it ended, who could see it, and what is left to do.
 *
 * Different from the web, and why: **no Save button**. Saving a page to
 * the phone's photos needs a native media-library module this build does
 * not have; it comes with the next native build. Copy and Delete are here.
 */
function PastPage({
  page,
  hue,
  name,
  avatarUrl,
  onClose,
  onDelete,
  deleting,
}: {
  page: ArchivedDiary | null;
  hue: number;
  name: string;
  avatarUrl: string | null;
  onClose: () => void;
  onDelete: (writtenAt: string) => void;
  deleting: boolean;
}) {
  const insets = useSafeAreaInsets();
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [showing, setShowing] = useState(page?.writtenAt ?? null);
  if ((page?.writtenAt ?? null) !== showing) {
    setShowing(page?.writtenAt ?? null);
    setCopied(false);
    setConfirming(false);
  }
  if (!page) return null;
  const theme = diaryTheme(page.color, hue);
  const text = page.text?.trim() ?? "";

  async function copy() {
    try {
      await Clipboard.setStringAsync(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      // No clipboard: say nothing rather than claim it copied.
    }
  }

  return (
    <Modal visible transparent={false} animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <View style={[styles.past, { paddingTop: insets.top + 10 }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close this page" onPress={onClose} style={styles.pastClose}>
          <X size={20} color={palette.muted} />
        </Pressable>
        <ScrollView contentContainerStyle={styles.pastBody}>
          <View style={styles.pastPage}>
            <Paint css={theme.background} clip={styles.pastClip} />
            <View style={styles.pastHead}>
              <Avatar name={name} hue={hue} size={32} src={avatarUrl} />
              <Text style={styles.you}>You</Text>
              {page.audience === "close" && <Star size={12} color={palette.accent} fill={palette.accent} accessibilityLabel="Close friends" />}
            </View>
            {page.imageUrl && (
              <View style={styles.pastPhoto}>
                <PagePhoto url={page.imageUrl} maxHeight={360} />
              </View>
            )}
            {!!text && (
              <Text style={[styles.pastText, { fontSize: fillSize(text, page.imageUrl ? 150 : 250), lineHeight: Math.round(fillSize(text, page.imageUrl ? 150 : 250) * 1.08) }]}>
                {text}
              </Text>
            )}
            {page.track && (
              <View style={styles.pastSong}>
                <SongLine track={page.track} />
              </View>
            )}
          </View>
        </ScrollView>
        <View style={[styles.foot, { paddingBottom: insets.bottom + 14 }]}>
          <View style={styles.grip} />
          <Text style={styles.footDay}>{pageDayAndTime(page.writtenAt)}</Text>
          <Text style={styles.footHow}>
            {ENDED_LONG[page.endedHow]} · {page.audience === "close" ? "Close friends" : "Your circle"}
          </Text>
          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Copy the words"
              disabled={!text}
              onPress={() => void copy()}
              style={[styles.action, !text && styles.actionOff]}
            >
              {copied ? <Check size={18} color={palette.accent} /> : <Copy size={18} color={palette.foreground} />}
              <Text style={styles.actionText}>{copied ? "Copied" : "Copy"}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Delete this page for good" onPress={() => setConfirming(true)} style={styles.action}>
              <Trash2 size={18} color={palette.danger} />
              <Text style={[styles.actionText, { color: palette.danger }]}>Delete</Text>
            </Pressable>
          </View>
          {confirming && (
            <View style={styles.confirm}>
              <Text style={styles.confirmText}>{ARCHIVE_WORDS.forget}</Text>
              <Pressable accessibilityRole="button" onPress={() => setConfirming(false)} style={styles.keep}>
                <Text style={styles.keepText}>Keep</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Yes, delete this page for good"
                disabled={deleting}
                onPress={() => onDelete(page.writtenAt)}
                style={[styles.del, deleting && styles.actionOff]}
              >
                {deleting && <ActivityIndicator size="small" color="#ffffff" />}
                <Text style={styles.delText}>Delete</Text>
              </Pressable>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  only: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 4, paddingBottom: 12 },
  onlyText: { fontFamily: family.normal, fontSize: 12, color: palette.muted },
  failed: { paddingHorizontal: 4, paddingBottom: 12, fontFamily: family.semibold, fontSize: 12, color: palette.danger },
  loading: { alignItems: "center", paddingVertical: 40 },
  empty: { paddingVertical: 32, textAlign: "center", fontFamily: family.normal, fontSize: 14, color: palette.muted },
  scroll: { maxHeight: 520 },
  piles: { gap: 10, paddingBottom: 16 },
  pile: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 16, backgroundColor: "rgba(255,255,255,0.04)", padding: 10 },
  cover: { position: "absolute", left: 0, top: 0 },
  pileWords: { flex: 1, minWidth: 0 },
  pileLabel: { fontFamily: family.extrabold, fontSize: 13, letterSpacing: -0.13, color: palette.foreground },
  pileCount: { fontFamily: family.normal, fontSize: 11, color: palette.muted },
  pileAction: { fontFamily: family.semibold, fontSize: 11, color: palette.faint },
  shelf: { gap: 10, paddingTop: 10, paddingBottom: 4 },
  dayRow: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 2, paddingTop: 6 },
  day: { flexShrink: 1, fontFamily: family.semibold, fontSize: 10, color: palette.muted },
  ended: { flexShrink: 1, fontFamily: family.normal, fontSize: 10, color: palette.faint },
  mini: { aspectRatio: 4 / 5, overflow: "hidden", borderRadius: 16 },
  miniClip: { borderRadius: 16 },
  miniWords: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", padding: 10 },
  miniText: { textAlign: "center", fontFamily: family.extrabold, letterSpacing: -0.2, color: "#ffffff" },
  miniSong: { position: "absolute", bottom: 6, left: 8 },
  past: { flex: 1, backgroundColor: palette.background },
  pastClose: { marginLeft: 12, width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  pastBody: { flexGrow: 1, justifyContent: "center", paddingHorizontal: 16, paddingVertical: 8 },
  pastPage: { alignSelf: "center", width: "100%", maxWidth: 300, overflow: "hidden", borderRadius: 28, padding: 16 },
  pastClip: { borderRadius: 28 },
  pastHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  you: { fontFamily: family.bold, fontSize: 14, color: "#ffffff" },
  pastPhoto: { marginTop: 12 },
  pastText: { marginTop: 12, fontFamily: family.extrabold, letterSpacing: -0.4, color: "#ffffff" },
  pastSong: { marginTop: 8 },
  foot: { borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: palette.elevated, paddingHorizontal: 16, paddingTop: 12 },
  grip: { alignSelf: "center", marginBottom: 12, width: 36, height: 4, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.2)" },
  footDay: { fontFamily: family.extrabold, fontSize: 15, color: palette.foreground },
  footHow: { paddingBottom: 12, fontFamily: family.normal, fontSize: 12, color: palette.muted },
  actions: { flexDirection: "row", gap: 8, paddingBottom: 8 },
  action: { flex: 1, alignItems: "center", gap: 6, borderRadius: 16, backgroundColor: palette.surface, paddingVertical: 12 },
  actionOff: { opacity: 0.4 },
  actionText: { fontFamily: family.bold, fontSize: 11, color: palette.foreground },
  confirm: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 16, backgroundColor: palette.surface, padding: 10 },
  confirmText: { flex: 1, minWidth: 0, paddingLeft: 6, fontFamily: family.normal, fontSize: 12, color: palette.muted },
  keep: { height: 36, justifyContent: "center", paddingHorizontal: 12 },
  keepText: { fontFamily: family.bold, fontSize: 13, color: palette.muted },
  del: { height: 36, flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 12, backgroundColor: palette.danger, paddingHorizontal: 12 },
  delText: { fontFamily: family.extrabold, fontSize: 13, color: "#ffffff" },
});
