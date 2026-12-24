import { useRef, useState } from "react";
import {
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
import * as ImagePicker from "expo-image-picker";
import { Image as ExpoImage } from "expo-image";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { Dices, Globe2, Images, Music, Star, X } from "lucide-react-native";
import type { Track } from "@hypefy/core/track";
import { DICE_POOL, EMOJI_STRIP, joinStatus } from "@hypefy/core/status-line";
import { colorKey, diaryTheme, noteSize, pageColorGroups } from "@hypefy/core/diary-page";
import { UPLOAD_QUALITY, fitWithin } from "@hypefy/core/upload-size";
import { Avatar } from "@/avatar";
import { HypeIcon } from "@/glyphs";
import { TrackPicker } from "@/music/TrackPicker";
import { supabase } from "@/supabase";
import { Paint } from "@/ui/Paint";
import { family, palette } from "@/theme";
import type { Me } from "@/spotlight/load";
import { PAGE_MAX, PAGE_WORDS, QUICK_COUNT, STARTERS, canPost, savePage, typedPage, uploadPagePhoto, type PageDraft } from "@/spotlight/page";
import { SongLine } from "@/spotlight/PageCard";

/** The longest edge a page photo is sent at (the web's shrinkForUpload size elsewhere). */
const PHOTO_EDGE = 1080;

/**
 * Writing your Spotlight page, on the page itself: the web's DiaryEditor
 * and DiaryComposer. The words at the size the card will show them, the
 * page's colour, a photo, a song, who sees it, Post or Update, and Take it
 * down.
 *
 * Different from the web, and why:
 *  - **The photo comes from the gallery.** The web's sheet opens the
 *    camera inline; the phone's camera is its own screen, so the gallery
 *    button stands in, and a photo is fitted inside 1080px as JPEG on the
 *    phone (as every phone upload is).
 *  - **The emoji line is the first five of the web's strip**, with no ⋯:
 *    the phone keeps no recent emoji and has no emoji picker yet.
 *  - **Who sees it is a two-way switch**, the web AudiencePicker's two
 *    choices laid side by side rather than in a dropdown.
 *  - **The song is a line with a ✕**, not the CD tucked behind the page.
 */
export function PageEditor({
  open,
  onClose,
  current,
  onSaved,
  onRemove,
  me,
  userId,
}: {
  open: boolean;
  onClose: () => void;
  current: PageDraft | null;
  onSaved: (page: PageDraft) => void;
  onRemove: () => void;
  me: Me | null;
  userId: string | null;
}) {
  const insets = useSafeAreaInsets();
  const [text, setText] = useState(current?.text ?? "");
  const [audience, setAudience] = useState<"mutual" | "close">(current?.audience ?? "mutual");
  const [track, setTrack] = useState<Track | null>(current?.track ?? null);
  const [color, setColor] = useState<string>(colorKey(current?.color));
  const [photo, setPhoto] = useState<{ preview: string; url: string | null } | null>(
    current?.imageUrl ? { preview: current.imageUrl, url: current.imageUrl } : null,
  );
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [openFor, setOpenFor] = useState(false);
  const [lastRoll, setLastRoll] = useState(-1);
  /** One group of colours fills the row, whatever the phone's width. */
  const [rowWidth, setRowWidth] = useState(0);
  const field = useRef<TextInputInstance>(null);

  // Starts from what is saved each time it opens, never from a half-typed draft.
  if (open !== openFor) {
    setOpenFor(open);
    if (open) {
      setText(current?.text ?? "");
      setAudience(current?.audience ?? "mutual");
      setTrack(current?.track ?? null);
      setColor(colorKey(current?.color));
      setPhoto(current?.imageUrl ? { preview: current.imageUrl, url: current.imageUrl } : null);
      setProblem(null);
    }
  }

  const hue = me?.hue ?? 280;
  const tint = diaryTheme(color, hue);
  const size = Math.min(Math.round(noteSize(text || "What's on your mind?").size * 1.1), 46);
  const left = PAGE_MAX - Array.from(text).length;

  async function addPhoto() {
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1 });
    const asset = picked.canceled ? null : picked.assets[0];
    if (!asset || !userId) return;
    setPhoto({ preview: asset.uri, url: null });
    setUploading(true);
    setProblem(null);
    try {
      const context = ImageManipulator.manipulate(asset.uri);
      context.resize(fitWithin(asset.width, asset.height, PHOTO_EDGE));
      const image = await context.renderAsync();
      const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: UPLOAD_QUALITY });
      const bytes = await (await fetch(saved.uri)).arrayBuffer();
      const up = await uploadPagePhoto(supabase as never, userId, bytes);
      if (!up.ok) throw new Error(up.problem);
      // Taken off while it was going up: it stays off.
      setPhoto((p) => (p?.preview === asset.uri ? { preview: asset.uri, url: up.url } : p));
    } catch {
      setPhoto(null);
      setProblem(PAGE_WORDS.photo);
    } finally {
      setUploading(false);
    }
  }

  function roll() {
    void Haptics.selectionAsync();
    let i = Math.floor(Math.random() * DICE_POOL.length);
    if (i === lastRoll) i = (i + 1) % DICE_POOL.length;
    setLastRoll(i);
    setText(joinStatus(DICE_POOL[i]).slice(0, PAGE_MAX));
  }

  async function post() {
    if (!canPost(text, photo?.url ?? null, busy, uploading)) return;
    setBusy(true);
    setProblem(null);
    const done = await savePage(supabase as never, { text, audience, track, color, imageUrl: photo?.url ?? null });
    setBusy(false);
    if (!done.ok) {
      setProblem(done.problem);
      return;
    }
    void Haptics.selectionAsync();
    onSaved(done.page);
    onClose();
  }

  const ready = canPost(text, photo?.url ?? null, busy, uploading);

  return (
    <Modal visible={open} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[styles.panel, { marginBottom: insets.bottom + 12 }]}>
          <View style={styles.head}>
            <Text style={styles.title}>{current ? "Your page" : "New page"}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={8} onPress={onClose} style={styles.x}>
              <X size={18} color={palette.muted} />
            </Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
            {/* The page, as your circle will see it. */}
            <View style={styles.page}>
              <Paint css={tint.background} clip={styles.pageClip} />
              <View style={styles.pageHead}>
                <Avatar name={me?.name ?? "You"} hue={hue} size={28} src={me?.avatarUrl ?? null} />
                <Text style={styles.you}>You</Text>
                {audience === "close" && <Star size={12} color={palette.accent} fill={palette.accent} accessibilityLabel="Close friends" />}
                <Pressable accessibilityRole="button" accessibilityLabel="Add a photo" onPress={() => void addPhoto()} style={[styles.round, styles.first]}>
                  <Images size={15} color="rgba(255,255,255,0.75)" />
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel="Write something random" onPress={roll} style={styles.round}>
                  <Dices size={15} color="rgba(255,255,255,0.75)" />
                </Pressable>
              </View>
              {photo && (
                <View style={styles.photo}>
                  <ExpoImage source={{ uri: photo.preview }} style={styles.photoImage} contentFit="cover" />
                  <Pressable accessibilityRole="button" accessibilityLabel="Remove photo" onPress={() => setPhoto(null)} style={styles.dropPhoto}>
                    <X size={14} color="#ffffff" />
                  </Pressable>
                  {uploading && <Text style={styles.adding}>Adding…</Text>}
                </View>
              )}
              <TextInput
                ref={field}
                value={text}
                onChangeText={(t) => setText(typedPage(t))}
                placeholder={photo ? "Say something about it (optional)" : "What's on your mind today?"}
                placeholderTextColor="rgba(255,255,255,0.25)"
                accessibilityLabel="Your page"
                multiline
                autoFocus={open && !current}
                style={[styles.words, { fontSize: size, lineHeight: Math.round(size * 1.08) }]}
              />
              {track ? (
                <View style={styles.songRow}>
                  <SongLine track={track} />
                  <Pressable accessibilityRole="button" accessibilityLabel="Remove song" hitSlop={8} onPress={() => setTrack(null)}>
                    <X size={14} color="rgba(255,255,255,0.6)" />
                  </Pressable>
                </View>
              ) : (
                <Pressable accessibilityRole="button" onPress={() => setPicking(true)} style={styles.addSong}>
                  <Music size={13} color="rgba(255,255,255,0.7)" />
                  <Text style={styles.addSongText}>Add a song</Text>
                </Pressable>
              )}
              {left <= 20 && <Text style={[styles.left, left <= 10 && styles.leftLow]}>{left}</Text>}
              <View pointerEvents="none" style={styles.burn}>
                <Paint css={tint.burn} />
              </View>
            </View>

            {/* Emoji, one line. */}
            <View style={styles.emojiRow}>
              {EMOJI_STRIP.slice(0, QUICK_COUNT).map((e) => (
                <Pressable
                  key={e}
                  accessibilityRole="button"
                  accessibilityLabel={`Add ${e}`}
                  onPress={() => {
                    void Haptics.selectionAsync();
                    setText((t) => typedPage(t + e));
                  }}
                  style={styles.emoji}
                >
                  <Text style={styles.emojiText}>{e}</Text>
                </Pressable>
              ))}
            </View>

            {/* The page's colour: a line of colours per group, swiped for the next. */}
            <ScrollView
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              accessibilityLabel="Page colour"
              onLayout={(e) => setRowWidth(e.nativeEvent.layout.width)}
            >
              {pageColorGroups(hue).map((g) => (
                <View key={g.key} style={[styles.group, { width: rowWidth }]}>
                  <Text style={styles.groupLabel}>{g.label}</Text>
                  <View style={styles.swatches}>
                    {g.colors.map((c) => (
                      <Pressable
                        key={c.key}
                        accessibilityRole="radio"
                        accessibilityLabel={c.label}
                        accessibilityState={{ checked: color === c.key }}
                        onPress={() => {
                          void Haptics.selectionAsync();
                          setColor(c.key);
                        }}
                        style={[styles.swatch, color === c.key && styles.swatchOn]}
                      >
                        <Paint css={c.background} clip={styles.swatchClip} />
                      </Pressable>
                    ))}
                  </View>
                </View>
              ))}
            </ScrollView>

            {!text && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.starters}>
                {STARTERS.map((s) => (
                  <Pressable
                    key={s}
                    accessibilityRole="button"
                    onPress={() => {
                      void Haptics.selectionAsync();
                      setText(s);
                      field.current?.focus();
                    }}
                    style={styles.starter}
                  >
                    <Text style={styles.starterText}>{s}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            )}

            {!!problem && <Text style={styles.problem}>{problem}</Text>}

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
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: !ready }}
              disabled={!ready}
              onPress={() => void post()}
              style={[styles.post, !ready && styles.postOff]}
            >
              {busy ? <ActivityIndicator color={palette.accentInk} /> : <Text style={styles.postText}>{current ? "Update" : "Post"}</Text>}
            </Pressable>
            {current && (
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                onPress={() => {
                  onRemove();
                  onClose();
                }}
                style={styles.down}
              >
                <Text style={styles.downText}>Take it down</Text>
              </Pressable>
            )}
          </ScrollView>
          {picking && <TrackPicker bottomInset={insets.bottom} onClose={() => setPicking(false)} onSelect={setTrack} />}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: "center", paddingHorizontal: 16, backgroundColor: "rgba(0,0,0,0.6)" },
  panel: { maxHeight: "92%", overflow: "hidden", borderRadius: 28, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.elevated },
  head: { flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingTop: 18, paddingBottom: 12 },
  title: { flex: 1, fontFamily: family.bold, fontSize: 17, color: palette.foreground },
  x: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.06)" },
  body: { gap: 12, paddingHorizontal: 16, paddingBottom: 18 },
  page: { minHeight: 220, overflow: "hidden", borderRadius: 28, padding: 16 },
  pageClip: { borderRadius: 28 },
  pageHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  you: { fontFamily: family.bold, fontSize: 14, color: "#ffffff" },
  round: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.07)" },
  first: { marginLeft: "auto" },
  photo: { marginTop: 12, overflow: "hidden", borderRadius: 16, backgroundColor: "rgba(0,0,0,0.25)" },
  photoImage: { width: "100%", aspectRatio: 1 },
  dropPhoto: { position: "absolute", right: 8, top: 8, width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.55)" },
  adding: { position: "absolute", left: 8, right: 8, bottom: 8, borderRadius: 8, overflow: "hidden", backgroundColor: "rgba(0,0,0,0.55)", paddingHorizontal: 8, paddingVertical: 4, fontFamily: family.bold, fontSize: 10, color: "#ffffff" },
  words: { marginTop: "auto", paddingTop: 12, paddingHorizontal: 0, fontFamily: family.extrabold, letterSpacing: -0.4, color: "#ffffff", textAlignVertical: "top" },
  songRow: { marginTop: 4, flexDirection: "row", alignItems: "center", gap: 8 },
  addSong: { marginTop: 6, alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, backgroundColor: "rgba(255,255,255,0.08)", paddingHorizontal: 10, paddingVertical: 5 },
  addSongText: { fontFamily: family.semibold, fontSize: 12, color: "rgba(255,255,255,0.75)" },
  left: { marginTop: 8, textAlign: "right", fontFamily: family.normal, fontSize: 11, color: "rgba(255,255,255,0.4)", fontVariant: ["tabular-nums"] },
  leftLow: { fontFamily: family.semibold, color: palette.accent },
  burn: { position: "absolute", left: 0, right: 0, bottom: 0, height: 2, opacity: 0.9 },
  emojiRow: { flexDirection: "row", justifyContent: "space-between" },
  emoji: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  emojiText: { fontSize: 22 },
  group: { gap: 6 },
  groupLabel: { fontFamily: family.semibold, fontSize: 11, color: palette.muted },
  swatches: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  swatch: { width: 34, height: 34, borderRadius: 17, overflow: "hidden", borderWidth: 2, borderColor: "transparent" },
  swatchOn: { borderColor: "#ffffff" },
  swatchClip: { borderRadius: 17 },
  starters: { gap: 6 },
  starter: { borderRadius: 999, backgroundColor: "rgba(255,255,255,0.06)", paddingHorizontal: 12, paddingVertical: 6 },
  starterText: { fontFamily: family.medium, fontSize: 12, color: "rgba(255,255,255,0.7)" },
  problem: { textAlign: "center", fontFamily: family.semibold, fontSize: 12, color: palette.danger },
  segments: { flexDirection: "row", borderRadius: 16, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface, padding: 4 },
  segment: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 12, paddingVertical: 8 },
  segmentOn: { backgroundColor: palette.elevated },
  segmentText: { fontFamily: family.semibold, fontSize: 13 },
  post: { height: 48, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: palette.accent },
  postOff: { opacity: 0.4 },
  postText: { fontFamily: family.extrabold, fontSize: 14, color: palette.accentInk },
  down: { paddingVertical: 6, alignItems: "center" },
  downText: { fontFamily: family.semibold, fontSize: 13, color: palette.muted },
});
