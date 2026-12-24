import { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputInstance,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { Globe2, Music, X } from "lucide-react-native";
import type { Track } from "@hypefy/core/track";
import { EMOJI_STRIP, splitStatus, type StatusValue } from "@hypefy/core/status-line";
import { Avatar } from "@/avatar";
import { HypeIcon } from "@/glyphs";
import { TrackPicker } from "@/music/TrackPicker";
import { supabase } from "@/supabase";
import { Paint } from "@/ui/Paint";
import { family, palette } from "@/theme";
import { NOTE_MAX_TEXT, PROMPTS, PROMPT_MS, saveNote, typedNote, type MyNote } from "@/spotlight/note";
import type { Me } from "@/spotlight/load";

/**
 * "Your UpDate": the web's NoteEditorSheet as Messages opens it. Your face
 * with a thought bubble you type straight into, so what you write is what
 * your circle sees across the top of their chats for 24 hours; a song,
 * who sees it, Share and Remove.
 *
 * Different from the web, and why:
 *  - **The song sits in a chip with a ✕**, the web's TrackChip, drawn here
 *    since the phone has no TrackChip of its own.
 *  - **A refused share is said** under the button; the web stays silent.
 *  - **Remove is handed to the caller**, which holds it for Undo the way
 *    the web's toast does (the screen draws the Undo strip).
 */
export function UpdateComposer({
  open,
  onClose,
  current,
  onSaved,
  onRemove,
  me,
}: {
  open: boolean;
  onClose: () => void;
  current: MyNote;
  onSaved: (note: MyNote) => void;
  onRemove: () => void;
  me: Me | null;
}) {
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState<StatusValue>(() => splitStatus(current?.text ?? null));
  const [audience, setAudience] = useState<"mutual" | "close">(current?.audience ?? "mutual");
  const [track, setTrack] = useState<Track | null>(current?.track ?? null);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [stripOpen, setStripOpen] = useState(false);
  const [promptAt, setPromptAt] = useState(0);
  const [openFor, setOpenFor] = useState(false);
  const input = useRef<TextInputInstance>(null);

  // Seeded again from the saved UpDate each time it opens.
  if (open !== openFor) {
    setOpenFor(open);
    if (open) {
      setDraft(splitStatus(current?.text ?? null));
      setAudience(current?.audience ?? "mutual");
      setTrack(current?.track ?? null);
      setStripOpen(false);
      setProblem(null);
    }
  }

  // The prompt changes while nothing is written, and stops at the first
  // letter; with Reduce motion on it keeps the first one.
  const empty = draft.text.trim() === "";
  useEffect(() => {
    if (!open || !empty) return;
    let id: ReturnType<typeof setInterval> | undefined;
    let dropped = false;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (dropped || reduce) return;
      id = setInterval(() => setPromptAt((i) => (i + 1) % PROMPTS.length), PROMPT_MS);
    });
    return () => {
      dropped = true;
      if (id) clearInterval(id);
    };
  }, [open, empty]);

  async function share() {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    const done = await saveNote(supabase as never, draft, audience, track);
    setBusy(false);
    if (!done.ok) {
      setProblem(done.problem);
      return;
    }
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    onSaved(done.note);
    onClose();
  }

  const canShare = (!!draft.text.trim() || !!draft.emoji) && !busy;

  return (
    <Modal visible={open} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[styles.panel, { marginBottom: insets.bottom + 12 }]}>
          <View style={styles.head}>
            <View style={styles.headText}>
              <Text style={styles.title}>Your UpDate</Text>
              <Text style={styles.subtitle}>everyone you talk to sees it for 24 hours</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={8} onPress={onClose} style={styles.x}>
              <X size={18} color={palette.muted} />
            </Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
            {/* The stage: your UpDate as your circle sees it. */}
            <View style={styles.stage}>
              <Paint css="radial-gradient(ellipse 75% 60% at 50% 42%, rgba(163,230,53,0.055), transparent 70%)" />
              <View style={styles.bubbleBox}>
                <View style={styles.bubble}>
                  <TextInput
                    ref={input}
                    value={draft.text}
                    onChangeText={(t) => setDraft({ ...draft, text: typedNote(t) })}
                    onFocus={() => setStripOpen(false)}
                    placeholder={PROMPTS[promptAt]}
                    placeholderTextColor={palette.faint}
                    autoFocus={open && !current}
                    multiline
                    accessibilityLabel="Your UpDate"
                    style={styles.bubbleInput}
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Pick emoji"
                    hitSlop={6}
                    onPress={() => setStripOpen((v) => !v)}
                    style={[styles.emojiSlot, !draft.emoji && styles.emojiSlotEmpty]}
                  >
                    <Text style={styles.emojiSlotText}>{draft.emoji || "🙂"}</Text>
                  </Pressable>
                  {draft.text.length > NOTE_MAX_TEXT - 10 && <Text style={styles.left}>{NOTE_MAX_TEXT - draft.text.length}</Text>}
                </View>
                {/* The dots fall to your face (ThoughtDots where="stage"). */}
                <View style={[styles.dot, styles.dotBig]} />
                <View style={[styles.dot, styles.dotSmall]} />
              </View>
              <View style={styles.face}>
                <Avatar name={me?.name ?? "You"} hue={me?.hue ?? 280} size={64} src={me?.avatarUrl ?? null} />
              </View>
              <View style={styles.songRow}>
                {track ? (
                  <View style={styles.chip}>
                    <Music size={13} color={palette.accent} />
                    <Text style={styles.chipText} numberOfLines={1}>
                      <Text style={styles.chipTitle}>{track.title}</Text>
                      {track.artist ? ` · ${track.artist}` : ""}
                    </Text>
                    <Pressable accessibilityRole="button" accessibilityLabel="Remove song" hitSlop={8} onPress={() => setTrack(null)}>
                      <X size={14} color={palette.muted} />
                    </Pressable>
                  </View>
                ) : (
                  <Pressable accessibilityRole="button" onPress={() => setPicking(true)} style={styles.addSong}>
                    <Music size={13} color={palette.muted} />
                    <Text style={styles.addSongText}>Add a song</Text>
                  </Pressable>
                )}
              </View>
            </View>

            {stripOpen && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.strip} contentContainerStyle={styles.stripRow}>
                {EMOJI_STRIP.map((e) => (
                  <Pressable
                    key={e}
                    accessibilityRole="button"
                    accessibilityState={{ selected: draft.emoji === e }}
                    onPress={() => {
                      void Haptics.selectionAsync();
                      setDraft((d) => ({ ...d, emoji: d.emoji === e ? "" : e }));
                      setStripOpen(false);
                      input.current?.focus();
                    }}
                    style={[styles.stripItem, draft.emoji === e && styles.stripItemOn]}
                  >
                    <Text style={styles.stripEmoji}>{e}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            )}

            {/* Who sees it: a quiet segmented control. */}
            <View style={styles.segments}>
              {(["mutual", "close"] as const).map((a) => {
                const on = audience === a;
                const ink = on ? palette.foreground : palette.muted;
                return (
                  <Pressable
                    key={a}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: on }}
                    onPress={() => setAudience(a)}
                    style={[styles.segment, on && styles.segmentOn]}
                  >
                    {a === "mutual" ? <Globe2 size={14} color={ink} /> : <HypeIcon size={14} color={ink} />}
                    <Text style={[styles.segmentText, { color: ink }]}>{a === "mutual" ? "Mutuals" : "Close friends"}</Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.actions}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: !canShare }}
                disabled={!canShare}
                onPress={() => void share()}
                style={[styles.share, !canShare && styles.shareOff]}
              >
                {busy ? <ActivityIndicator color={palette.accentInk} /> : <Text style={styles.shareText}>Share UpDate</Text>}
              </Pressable>
              {!!problem && <Text style={styles.problem}>{problem}</Text>}
              {current && (
                <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={() => {
                    onRemove();
                    onClose();
                  }}
                  style={styles.remove}
                >
                  <Text style={styles.removeText}>Remove current UpDate</Text>
                </Pressable>
              )}
            </View>
          </ScrollView>
          {picking && <TrackPicker bottomInset={insets.bottom} onClose={() => setPicking(false)} onSelect={setTrack} />}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: "center", paddingHorizontal: 16, backgroundColor: "rgba(0,0,0,0.6)" },
  panel: { maxHeight: "90%", overflow: "hidden", borderRadius: 28, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.elevated },
  head: { flexDirection: "row", alignItems: "flex-start", gap: 12, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 12 },
  headText: { flex: 1, minWidth: 0 },
  title: { fontFamily: family.bold, fontSize: 17, color: palette.foreground },
  subtitle: { marginTop: 2, fontFamily: family.normal, fontSize: 13, color: palette.muted },
  x: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.06)" },
  body: { gap: 16, paddingHorizontal: 20, paddingBottom: 20 },
  stage: { alignItems: "center", overflow: "hidden", borderRadius: 24, backgroundColor: "rgba(10,10,10,0.6)", paddingHorizontal: 16, paddingTop: 32, paddingBottom: 24 },
  bubbleBox: { width: 186 },
  bubble: { borderRadius: 20, backgroundColor: palette.elevated, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 12 },
  bubbleInput: {
    minHeight: 40,
    paddingLeft: 8,
    paddingRight: 20,
    paddingVertical: 0,
    textAlign: "center",
    fontFamily: family.semibold,
    fontSize: 13,
    lineHeight: 17.5,
    color: palette.foreground,
  },
  emojiSlot: { position: "absolute", right: 6, top: 4 },
  emojiSlotEmpty: { opacity: 0.25 },
  emojiSlotText: { fontSize: 15 },
  left: { position: "absolute", bottom: 4, right: 8, fontFamily: family.normal, fontSize: 10, color: palette.faint, fontVariant: ["tabular-nums"] },
  dot: { position: "absolute", borderRadius: 999, backgroundColor: palette.elevated },
  dotBig: { width: 13, height: 13, bottom: -12, left: 93 - 28 },
  dotSmall: { width: 8, height: 8, bottom: -20, left: 93 - 12 },
  face: { marginTop: 18 },
  songRow: { marginTop: 16, maxWidth: "100%" },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, maxWidth: 260, borderRadius: 999, borderWidth: 1, borderColor: palette.border, backgroundColor: "rgba(10,10,10,0.6)", paddingHorizontal: 12, paddingVertical: 6 },
  chipText: { flexShrink: 1, fontFamily: family.normal, fontSize: 12, color: palette.muted },
  chipTitle: { fontFamily: family.semibold, color: palette.foreground },
  addSong: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, borderWidth: 1, borderColor: palette.border, backgroundColor: "rgba(10,10,10,0.6)", paddingHorizontal: 12, paddingVertical: 6 },
  addSongText: { fontFamily: family.semibold, fontSize: 12, color: palette.muted },
  strip: { marginTop: -4, borderRadius: 16, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface },
  stripRow: { gap: 6, padding: 8 },
  stripItem: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  stripItemOn: { backgroundColor: "rgba(255,255,255,0.08)" },
  stripEmoji: { fontSize: 20 },
  segments: { flexDirection: "row", borderRadius: 16, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface, padding: 4 },
  segment: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 12, paddingVertical: 8 },
  segmentOn: { backgroundColor: palette.elevated },
  segmentText: { fontFamily: family.semibold, fontSize: 13 },
  actions: { gap: 4 },
  share: { height: 48, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: palette.accent },
  shareOff: { opacity: 0.4 },
  shareText: { fontFamily: family.bold, fontSize: 14, color: palette.accentInk },
  problem: { paddingTop: 4, textAlign: "center", fontFamily: family.semibold, fontSize: 12, color: palette.danger },
  remove: { paddingVertical: 8, alignItems: "center" },
  removeText: { fontFamily: family.semibold, fontSize: 13, color: palette.muted },
});
