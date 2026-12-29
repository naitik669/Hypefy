import { useCallback, useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, View, type GestureResponderEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Flag, Star, X } from "lucide-react-native";
import { stepStory, type DiaryEntry } from "@hypefy/core/spotlight";
import { diaryTheme, timeAgo } from "@hypefy/core/diary-page";
import { Avatar } from "@/avatar";
import { preview } from "@/music/preview";
import { Paint } from "@/ui/Paint";
import { family, palette } from "@/theme";
import { PagePhoto, Responder, SongLine, type Answering } from "@/spotlight/PageCard";
import { STORY_MS, screenSize, segmentFill, storyMove } from "@/spotlight/story";

/**
 * Pages full screen, one after another (web DiaryStories). Never required:
 * everything here is also on the cards.
 *
 * Tap the right of the page for the next and the left third for the one
 * before; swipe sideways for the same; swipe down to leave; press and hold
 * to stop the clock while you read. Typing a reply stops it too.
 *
 * Different from the web, and why: **no CD**. The web turns the song's disc
 * low on the right; the phone has no page disc yet, so the song plays by
 * itself as the page comes on (the same claim, looped and from the start)
 * and its line sits where the disc's name would.
 *
 * And **reporting closes this first** (`onReport`). The web opens its sheet
 * over the page; this is a Modal, and on Android a second one over it drops
 * touches (see SafetyMenu). The screen brings the page back afterwards.
 */
export function Stories({
  list,
  start,
  onClose,
  answeringFor,
  onReport,
}: {
  list: DiaryEntry[];
  start: number;
  onClose: () => void;
  answeringFor: (userId: string) => Answering;
  /** The flag, with which page it was pressed on. */
  onReport: (index: number) => void;
}) {
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(start);
  const [elapsed, setElapsed] = useState(0);
  const [held, setHeld] = useState(false);
  const [typing, setTyping] = useState(false);
  const [width, setWidth] = useState(1);
  const entry = list[index];
  const press = useRef<{ x: number; y: number; t: number } | null>(null);
  const resumeFrom = useRef(0);

  const go = useCallback(
    (dir: 1 | -1) => {
      const next = stepStory(index, list.length, dir);
      if (next === null) {
        onClose();
        return;
      }
      resumeFrom.current = 0;
      setIndex(next);
      setElapsed(0);
    },
    [index, list.length, onClose],
  );

  // The clock. Resumes from where it stopped, so holding to read does not
  // buy a page a fresh six seconds.
  const paused = held || typing;
  useEffect(() => {
    if (paused || !entry) return;
    const began = Date.now() - resumeFrom.current;
    const id = setInterval(() => {
      const e = Date.now() - began;
      resumeFrom.current = e;
      if (e >= STORY_MS) go(1);
      else setElapsed(e);
    }, 80);
    return () => clearInterval(id);
  }, [paused, entry, go]);

  // Each page's song starts as it comes on screen.
  const track = entry?.track ?? null;
  useEffect(() => (track ? preview.claim(track, { loop: true, restart: true }) : undefined), [track, index]);

  if (!entry) return null;
  const theme = diaryTheme(entry.color, entry.hue);
  const size = entry.imageUrl ? Math.min(screenSize(entry.text), 30) : screenSize(entry.text);

  function grant(e: GestureResponderEvent) {
    press.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY, t: Date.now() };
    setHeld(true);
  }
  function release(e: GestureResponderEvent) {
    const p = press.current;
    press.current = null;
    setHeld(false);
    if (!p) return;
    const move = storyMove({
      dx: e.nativeEvent.pageX - p.x,
      dy: e.nativeEvent.pageY - p.y,
      ms: Date.now() - p.t,
      // The page is as wide as the screen. locationX would be measured from
      // whatever was under the finger (the words, the photo), not the page.
      x: e.nativeEvent.pageX,
      width,
    });
    if (move === "close") onClose();
    else if (move === "next") go(1);
    else if (move === "back") go(-1);
  }

  return (
    <Modal visible transparent={false} animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.root}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        accessibilityViewIsModal
        accessibilityLabel={`${entry.name}'s page`}
      >
        <Paint css={theme.screen} />
        <View style={[styles.progress, { paddingTop: Math.max(insets.top, 12) }]} accessibilityElementsHidden>
          {list.map((d, i) => (
            <View key={d.userId} style={styles.segment}>
              <View style={[styles.segmentFill, { width: `${segmentFill(i, index, elapsed) * 100}%` }]} />
            </View>
          ))}
        </View>
        <View style={styles.head}>
          <Avatar name={entry.name} hue={entry.hue} size={32} src={entry.avatarUrl} />
          <Text style={styles.name} numberOfLines={1}>
            {entry.name}
          </Text>
          {entry.audience === "close" && <Star size={12} color={palette.accent} fill={palette.accent} accessibilityLabel="Close friends" />}
          <Text style={styles.ago}>· {timeAgo(entry.createdAt)}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Report ${entry.name}'s page`}
            onPress={() => onReport(index)}
            style={[styles.headButton, styles.report]}
          >
            <Flag size={18} color="rgba(255,255,255,0.8)" />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.headButton}>
            <X size={20} color="rgba(255,255,255,0.8)" />
          </Pressable>
        </View>

        {/* The page: the part you tap, hold and swipe. */}
        <View
          style={[styles.page, entry.track ? styles.pageTop : styles.pageMiddle]}
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          onStartShouldSetResponder={() => true}
          onMoveShouldSetResponder={() => true}
          onResponderGrant={grant}
          onResponderRelease={release}
          onResponderTerminate={() => {
            press.current = null;
            setHeld(false);
          }}
        >
          {entry.imageUrl && (
            <View style={styles.photo}>
              <PagePhoto url={entry.imageUrl} maxHeight={360} />
            </View>
          )}
          <Text style={[styles.words, { fontSize: size, lineHeight: Math.round(size * 1.04) }]}>{entry.text}</Text>
          {held && <Text style={styles.paused}>Paused</Text>}
          {entry.track && (
            // Its own tap target: a press on the song is not a tap on the page.
            <View style={styles.song} onStartShouldSetResponder={() => true}>
              <SongLine track={entry.track} />
            </View>
          )}
        </View>

        <View key={entry.userId} style={[styles.foot, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          <Responder entry={entry} answering={answeringFor(entry.userId)} onTyping={setTyping} />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, overflow: "hidden", backgroundColor: "#0b0b0d" },
  progress: { flexDirection: "row", gap: 4, paddingHorizontal: 12 },
  segment: { flex: 1, height: 3, overflow: "hidden", borderRadius: 2, backgroundColor: "rgba(255,255,255,0.2)" },
  segmentFill: { height: "100%", borderRadius: 2, backgroundColor: "#ffffff" },
  head: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 12 },
  name: { flexShrink: 1, fontFamily: family.bold, fontSize: 14, color: "#ffffff" },
  ago: { fontFamily: family.normal, fontSize: 12, color: "rgba(255,255,255,0.5)" },
  report: { marginLeft: "auto" },
  headButton: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  page: { flex: 1, alignItems: "center", paddingHorizontal: 28 },
  pageTop: { justifyContent: "flex-start", paddingTop: 48 },
  pageMiddle: { justifyContent: "center" },
  photo: { width: "100%", maxWidth: 420, marginBottom: 16, overflow: "hidden", borderRadius: 24 },
  words: { textAlign: "center", fontFamily: family.extrabold, letterSpacing: -0.6, color: "#ffffff" },
  paused: { marginTop: 12, fontFamily: family.semibold, fontSize: 12, color: "rgba(255,255,255,0.55)" },
  song: { position: "absolute", right: 20, bottom: 12, maxWidth: "78%" },
  foot: { paddingHorizontal: 12 },
});
