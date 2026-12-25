import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as ImagePicker from "expo-image-picker";
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type ScrollViewInstance,
  type NativeSyntheticEvent,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Image } from "expo-image";
import Svg, { Path } from "react-native-svg";
import {
  BarChart2,
  ChevronLeft,
  ChevronRight,
  FileText,
  Hash,
  Image as ImageIcon,
  MessageCircle,
  MessageCircleOff,
  Plus,
  X,
} from "lucide-react-native";
import { acceptCaptionEdit, captionTagsOk, tagCounter, TAG_LIMIT_MESSAGE } from "@hypefy/core/caption-tags";
import { extractHashtags, extractMentions } from "@hypefy/core/content-utils";
import { POST_SHAPES, cleanPoll, shapeBox } from "@hypefy/core/post-compose";
import { MAX_ALT } from "@hypefy/core/post-media";
import { availableTopics } from "@hypefy/core/topic-suggest";
import { tolerate } from "@hypefy/core/query";
import { supabase } from "@/supabase";
import { signedIn } from "@/auth/who";
import { giveBackUploads } from "@/media/give-back";
import { MAX_PHOTOS, publishPost } from "@/create/post";
import { mergePicks, preparePhoto, type Picked } from "@/create/photo-prep";
import { cropWithManipulator, renderWithManipulator } from "@/create/render";
import {
  MAX_BODY,
  MAX_CAPTION,
  MAX_POLL_OPTION,
  STEPS,
  canPost as canPostOf,
  fitPhoto,
  heroSize,
  leaveCopy,
  postAspect,
  previewLine,
} from "@/create/compose";
import { loadTopics } from "@/create/topics";
import { SheetModal, useSheet } from "@/motion/SheetModal";
import { family, palette, type } from "@/theme";

/**
 * Writing a post: the web's PostComposer (src/components/post/PostComposer.tsx),
 * its phone layout, in two pages.
 *
 *  1. New Post — the pictures, as big as the frame allows, swiped through
 *     one at a time, with their number, a description (ALT) and remove on
 *     each; the strip to jump between them and add more; the photo shape
 *     once there are photos to shape; Next.
 *  2. Details — the card the feed will show, the caption with its tag
 *     counter and topic chips, "Add more" for the body, the parsed tags, the
 *     poll and the comments switch; the back square and Post.
 *
 * The header arrow steps back a page before it leaves, as the web's does,
 * and asks before photos are left behind.
 *
 * It used to be a camera that took a photo. The web's composer has no camera
 * (the Create screen holds it), so this one does not either; photos come
 * from the gallery.
 *
 * Differences, each with its reason:
 *  - A fixed shape is CENTRED on each photo. The web opens a cropper and
 *    lets the author place the frame (the Crop button on each picture);
 *    that cropper is not ported, so there is no Crop button here.
 *  - The strip does not reorder by dragging yet; the order is the order
 *    picked. The web's "Drag a thumbnail" line is not shown for that reason.
 *  - Photos only. The web also takes a clip; posts with a clip in them are
 *    not built on the phone yet, so the pick card does not offer one.
 *  - No Music or Schedule rows, no "View scheduled": the song picker and the
 *    date picker are not ported, and a row that opens nothing is worse than
 *    no row.
 *  - No draft kept between visits: the web keeps it in localStorage, and the
 *    phone has no synchronous store installed (@hypefy/core/kv says why).
 *    So leaving asks whenever something would be lost, words included, and
 *    the leave sheet does not promise the words are kept (leaveCopy).
 *  - The preview card does not open a full-size preview, so it carries no
 *    "Preview" label; and the @/# suggestion dropdown is not ported.
 */

type Pic = {
  id: string;
  /** As picked, kept so a change of shape (or back to Auto) starts from it. */
  orig: Picked;
  /** What is shown and posted: the original under Auto, else its crop. */
  shown: Picked;
  alt: string | null;
};

let nextId = 0;
const newId = () => `p${Date.now().toString(36)}${(nextId++).toString(36)}`;

export default function NewPost() {
  const insets = useSafeAreaInsets();
  const { width: screenW, height: screenH } = useWindowDimensions();

  const [step, setStep] = useState(0);
  const [pics, setPics] = useState<Pic[]>([]);
  const [shown, setShown] = useState(0);
  const [shapeIdx, setShapeIdx] = useState(0);
  const [caption, setCaption] = useState("");
  const [body, setBody] = useState("");
  const [showMore, setShowMore] = useState(false);
  const [tagRefused, setTagRefused] = useState(false);
  const [pollOptions, setPollOptions] = useState<string[] | null>(null);
  const [closeComments, setCloseComments] = useState(false);
  const [describing, setDescribing] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const describe = useSheet(describing !== null, () => setDescribing(null));
  const leave = useSheet(leaving, () => setLeaving(false));
  const [fileError, setFileError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [author, setAuthor] = useState("You");
  const [topics, setTopics] = useState<string[]>([]);
  const heroRef = useRef<ScrollViewInstance>(null);

  // Who is posting, for the preview card, and the topic chips.
  useEffect(() => {
    let live = true;
    void (async () => {
      const who: { data: { user: { id: string } | null }; error: unknown } = await supabase.auth.getUser();
      const uid = tolerate(who, "composer user").user?.id;
      if (!uid || !live) return;
      const [prof, offered] = await Promise.all([
        supabase.from("profiles").select("display_name, username").eq("id", uid).maybeSingle(),
        loadTopics(supabase as never, uid).catch(() => [] as string[]),
      ]);
      if (!live) return;
      // Only the preview card's name: "You" stands in, but not silently.
      const p = tolerate(prof, "composer author") as { display_name: string | null; username: string | null } | null;
      setAuthor(p?.display_name ?? p?.username ?? "You");
      setTopics(offered);
    })();
    return () => {
      live = false;
    };
  }, []);

  const aspect = postAspect(shapeIdx, pics[0]?.orig);
  const hero = heroSize(screenW - 32, screenH, aspect);
  const words = caption + " " + body;
  const hashtags = extractHashtags(words);
  const mentions = extractMentions(words);
  const canPost = canPostOf(pics.length, caption, body);
  const moreOpen = showMore || body.length > 0;
  const offered = useMemo(() => availableTopics(topics, caption), [topics, caption]);

  /** A photo cut to the current shape, or as picked under Auto. */
  const fit = useCallback(
    (p: Picked, idx: number): Promise<Picked> => fitPhoto(p, POST_SHAPES[idx].value, cropWithManipulator),
    [],
  );

  const pick = useCallback(async () => {
    setFileError(null);
    const room = MAX_PHOTOS - pics.length;
    if (room <= 0) {
      setFileError(`You can add up to ${MAX_PHOTOS} images.`);
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsMultipleSelection: true,
      selectionLimit: room,
      orderedSelection: true,
      quality: 1,
    });
    if (result.canceled || !result.assets.length) return;
    const added = mergePicks(
      pics.map((p) => p.orig),
      result.assets.map((a) => ({ uri: a.uri, width: a.width, height: a.height })),
    ).slice(pics.length);
    try {
      const fresh: Pic[] = [];
      for (const orig of added) fresh.push({ id: newId(), orig, shown: await fit(orig, shapeIdx), alt: null });
      setPics((prev) => [...prev, ...fresh]);
    } catch {
      setFileError("That photo could not be read. Try another.");
    }
  }, [pics, fit, shapeIdx]);

  /** Re-frame every photo from its original, so the choice is reversible. */
  const changeShape = useCallback(
    async (idx: number) => {
      setShapeIdx(idx);
      try {
        const next: Pic[] = [];
        for (const p of pics) next.push({ ...p, shown: await fit(p.orig, idx) });
        setPics(next);
      } catch {
        setFileError("That photo could not be reshaped. Try again.");
      }
    },
    [pics, fit],
  );

  const removePic = useCallback((id: string) => {
    setPics((prev) => prev.filter((p) => p.id !== id));
    setShown(0);
  }, []);

  /*
   * Every edit to the caption or the body comes through these two, so a 7th
   * hashtag is refused however it arrives: typed, pasted or tapped as a
   * topic. Caption and body count together, as they are stored together.
   */
  const editCaption = useCallback(
    (next: string): boolean => {
      const r = acceptCaptionEdit(caption + " " + body, next + " " + body);
      setTagRefused(r.refused);
      if (!r.refused) setCaption(next);
      return !r.refused;
    },
    [caption, body],
  );
  const editBody = useCallback(
    (next: string): boolean => {
      const r = acceptCaptionEdit(caption + " " + body, caption + " " + next);
      setTagRefused(r.refused);
      if (!r.refused) setBody(next);
      return !r.refused;
    },
    [caption, body],
  );

  const back = useCallback(() => {
    if (leaving) return setLeaving(false);
    if (step !== 0) return setStep(0);
    // The web asks only with photos, because it drafts the words. The phone
    // keeps no draft, so words are worth asking about too.
    if (canPostOf(pics.length, caption, body)) return setLeaving(true);
    if (router.canGoBack()) router.back();
    else router.replace("/home");
  }, [leaving, step, pics.length, caption, body]);

  const post = useCallback(async () => {
    if (submitted || !canPost) return;
    // The boxes already refuse a 7th tag; this covers anything that slipped by.
    if (!captionTagsOk(caption + " " + body)) {
      setTagRefused(true);
      return;
    }
    setError(null);
    setSubmitted(true);
    try {
      const user = signedIn(await supabase.auth.getUser());
      if (!user) {
        router.replace("/");
        return;
      }
      const prepared = [];
      for (const p of pics) prepared.push(await preparePhoto(p.shown, renderWithManipulator));
      const result = await publishPost(supabase as never, {
        release: giveBackUploads,
        userId: user.id,
        caption,
        body,
        photos: prepared,
        alts: pics.map((p) => p.alt),
        poll: cleanPoll(pollOptions),
        aspectRatio: pics.length ? aspect : null,
        commentsOff: closeComments,
      });
      if ("error" in result) {
        // Everything is kept: the photos and words are the one thing that
        // cannot be recovered.
        setError(result.error);
        setSubmitted(false);
        return;
      }
      if (result.notice) Alert.alert(result.notice);
      // `replace`, not `push`: going back to a composer holding photos that
      // have been posted is a way to post them twice.
      router.replace("/home");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not post that.");
      setSubmitted(false);
    }
  }, [submitted, canPost, caption, body, pics, pollOptions, aspect, closeComments]);

  const onHeroScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (!hero.width) return;
      setShown(Math.round(e.nativeEvent.contentOffset.x / hero.width));
    },
    [hero.width],
  );

  const describingPic = pics.find((p) => p.id === describing) ?? null;

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      {/* The web's PageHeader: one back arrow for the whole flow. */}
      <View style={[styles.header, { paddingTop: insets.top, height: 56 + insets.top }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={back} style={styles.backButton}>
          <ChevronLeft size={24} color={palette.foreground} />
        </Pressable>
        <Text accessibilityRole="header" style={styles.title} numberOfLines={1}>
          {STEPS[step].label}
        </Text>
      </View>

      <ScrollView
        contentContainerStyle={[styles.page, { paddingBottom: 32 + insets.bottom }]}
        keyboardShouldPersistTaps="handled"
      >
        {/* Position only: bars, unlabelled, as the web's roadmap. */}
        <View accessibilityLabel="Post steps" style={styles.bars}>
          {STEPS.map((s, i) => (
            <View
              key={s.label}
              style={[styles.bar, i === step ? styles.barOn : i < step ? styles.barDone : null]}
            />
          ))}
        </View>

        {step === 0 && (
          <>
            {pics.length === 0 ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Add photos"
                  onPress={() => void pick()}
                  style={[styles.pickCard, { aspectRatio: aspect }]}
                >
                  <ImageIcon size={32} color={palette.faint} />
                  <Text style={styles.pickTitle}>Tap to add photos</Text>
                  <Text style={styles.pickHint}>Up to {MAX_PHOTOS} photos</Text>
                </Pressable>
                <Text style={styles.onlyWords}>Only words? Tap Next.</Text>
              </>
            ) : (
              <>
                <ScrollView
                  ref={heroRef}
                  horizontal
                  pagingEnabled
                  showsHorizontalScrollIndicator={false}
                  onMomentumScrollEnd={onHeroScroll}
                  style={[styles.hero, { width: hero.width, height: hero.height }]}
                >
                  {pics.map((p, i) => (
                    <View key={p.id} style={{ width: hero.width, height: hero.height, backgroundColor: palette.surface }}>
                      <Image
                        source={{ uri: p.shown.uri }}
                        style={StyleSheet.absoluteFill}
                        contentFit="cover"
                        accessibilityLabel={p.alt ?? `Photo ${i + 1}`}
                      />
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Remove image"
                        onPress={() => removePic(p.id)}
                        style={[styles.overlayRound, { right: 8 }]}
                      >
                        <X size={15} color="#fff" />
                      </Pressable>
                      <View style={styles.count}>
                        <Text style={styles.countText}>
                          {i + 1}/{pics.length}
                        </Text>
                      </View>
                      {/* Lit when something has been written, so it shows at
                        a glance which pictures still have none. */}
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={p.alt ? `Edit description for photo ${i + 1}` : `Describe photo ${i + 1}`}
                        onPress={() => setDescribing(p.id)}
                        style={[styles.alt, p.alt ? styles.altOn : null]}
                      >
                        <Text style={[styles.altText, p.alt ? styles.altTextOn : null]}>ALT</Text>
                      </Pressable>
                    </View>
                  ))}
                </ScrollView>

                <View style={styles.strip}>
                  {pics.map((p, i) => (
                    <Pressable
                      key={p.id}
                      accessibilityRole="button"
                      accessibilityLabel={`Show photo ${i + 1}`}
                      accessibilityState={{ selected: i === shown }}
                      onPress={() => {
                        // The strip jumps the big frame, as the web's showSlide.
                        setShown(i);
                        heroRef.current?.scrollTo({ x: i * hero.width, animated: true });
                      }}
                      style={[styles.thumbRing, i === shown ? styles.thumbRingOn : null]}
                    >
                      <Image source={{ uri: p.shown.uri }} style={styles.thumb} contentFit="cover" />
                    </Pressable>
                  ))}
                  {pics.length < MAX_PHOTOS && (
                    <Pressable accessibilityRole="button" accessibilityLabel="Add photos" onPress={() => void pick()} style={styles.addTile}>
                      <Plus size={22} color={palette.faint} />
                    </Pressable>
                  )}
                </View>
              </>
            )}

            {/* Only once there are photos to shape, as on the web. */}
            {pics.length > 0 && (
              <View>
                <Text style={styles.shapeLabel}>Photo shape</Text>
                <View style={styles.shapes}>
                  {POST_SHAPES.map((r, i) => {
                    const on = i === shapeIdx;
                    const box = shapeBox(r.value);
                    return (
                      <Pressable
                        key={r.label}
                        accessibilityRole="button"
                        accessibilityLabel={`Photo shape ${r.label}`}
                        accessibilityState={{ selected: on }}
                        onPress={() => void changeShape(i)}
                        style={[styles.shape, on ? styles.shapeOn : null]}
                      >
                        <View style={styles.shapeBoxRow}>
                          <View
                            style={[
                              styles.shapeBox,
                              { width: box.width, height: box.height, borderColor: on ? palette.accent : palette.muted },
                              r.value === null ? styles.dashed : null,
                            ]}
                          />
                        </View>
                        <Text style={[styles.shapeText, on ? styles.shapeTextOn : null]}>{r.label}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            )}

            {fileError && <Text style={styles.fileError}>{fileError}</Text>}

            <Pressable accessibilityRole="button" accessibilityLabel="Next" onPress={() => setStep(1)} style={styles.next}>
              <Text style={styles.nextText}>Next</Text>
              <ChevronRight size={17} color={palette.accentInk} />
            </Pressable>
          </>
        )}

        {step === 1 && (
          <>
            <View style={styles.previewCard}>
              {pics[0] ? (
                <Image source={{ uri: pics[0].shown.uri }} style={styles.previewThumb} contentFit="cover" />
              ) : (
                <View style={[styles.previewThumb, styles.previewBlank]}>
                  <FileText size={18} color={palette.faint} />
                </View>
              )}
              <View style={styles.previewWords}>
                <Text style={styles.previewLine} numberOfLines={1}>
                  {previewLine(author, pics.length)}
                </Text>
                <Text style={[styles.previewCaption, !(caption.trim() || body.trim()) ? styles.faintText : null]} numberOfLines={2}>
                  {caption.trim() || body.trim() || "Your caption shows here"}
                </Text>
              </View>
            </View>

            <View>
              <View style={styles.labelRow}>
                <Text style={styles.label}>Caption</Text>
                <Text style={styles.labelHint}>Shows next to your name</Text>
              </View>
              <TextInput
                accessibilityLabel="Caption"
                value={caption}
                onChangeText={(t) => editCaption(t.slice(0, MAX_CAPTION))}
                multiline
                numberOfLines={2}
                placeholder="Write a caption…"
                placeholderTextColor={palette.faint}
                style={[styles.input, { minHeight: 64 }]}
              />
              <View style={styles.counterRow}>
                <Text style={styles.counter}>{tagCounter(words)}</Text>
                <Text style={styles.counter}>
                  {caption.length}/{MAX_CAPTION}
                </Text>
              </View>
              {(tagRefused || !captionTagsOk(words)) && <Text style={styles.tagLimit}>{TAG_LIMIT_MESSAGE}</Text>}

              {offered.length > 0 && (
                <View style={styles.topics}>
                  <View style={styles.topicsLabelRow}>
                    <Hash size={11} color={palette.faint} />
                    <Text style={styles.topicsLabel}>ADD A TOPIC</Text>
                  </View>
                  <View style={styles.topicChips}>
                    {offered.map((t) => (
                      <Pressable
                        key={t}
                        accessibilityRole="button"
                        accessibilityLabel={`Add #${t}`}
                        onPress={() => {
                          // Appends rather than replaces, and keeps to the cap.
                          const next = caption.trimEnd() + (caption.trim() ? " " : "") + "#" + t;
                          if (next.length <= MAX_CAPTION) editCaption(next);
                        }}
                        style={styles.topicChip}
                      >
                        <Text style={styles.topicChipText}>#{t}</Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              )}
            </View>

            {moreOpen ? (
              <View>
                <View style={styles.labelRow}>
                  <Text style={styles.label}>Say more</Text>
                  <Text style={styles.labelHint}>Optional · appears below the caption</Text>
                </View>
                <TextInput
                  accessibilityLabel="Say more"
                  value={body}
                  onChangeText={(t) => editBody(t.slice(0, MAX_BODY))}
                  multiline
                  numberOfLines={3}
                  autoFocus={showMore && body.length === 0}
                  placeholder="Add context, a story, your take…"
                  placeholderTextColor={palette.faint}
                  style={[styles.input, { minHeight: 84 }]}
                />
                <Text style={[styles.counter, styles.right]}>
                  {body.length}/{MAX_BODY}
                </Text>
              </View>
            ) : (
              <Pressable accessibilityRole="button" onPress={() => setShowMore(true)} style={styles.addMore}>
                <Text style={styles.addMoreText}>+ Add more</Text>
              </Pressable>
            )}

            {(hashtags.length > 0 || mentions.length > 0) && (
              <View style={styles.parsed}>
                {hashtags.map((t) => (
                  <View key={`#${t}`} style={[styles.parsedChip, { backgroundColor: "rgba(78, 161, 255, 0.15)" }]}>
                    <Text style={[styles.parsedText, { color: palette.hashtag }]}>#{t}</Text>
                  </View>
                ))}
                {mentions.map((m) => (
                  <View key={`@${m}`} style={[styles.parsedChip, { backgroundColor: "rgba(77, 141, 255, 0.15)" }]}>
                    <Text style={[styles.parsedText, { color: palette.verified }]}>@{m}</Text>
                  </View>
                ))}
              </View>
            )}

            <Text style={styles.hint}>Use # to add hashtags · @ to mention someone</Text>

            <View style={styles.extras}>
              {pollOptions === null ? (
                <Pressable accessibilityRole="button" onPress={() => setPollOptions(["", ""])} style={[styles.extraRow, styles.extraDivider]}>
                  <BarChart2 size={16} color={palette.muted} />
                  <Text style={styles.extraTitle}>Poll</Text>
                  <Text style={styles.extraHint}>Ask something</Text>
                  <ChevronRight size={15} color={palette.faint} />
                </Pressable>
              ) : (
                <View style={[styles.poll, styles.extraDivider]}>
                  <View style={styles.pollHead}>
                    <Text style={styles.pollLabel}>POLL</Text>
                    <Pressable accessibilityRole="button" accessibilityLabel="Remove poll" onPress={() => setPollOptions(null)} style={styles.pollX}>
                      <X size={14} color={palette.muted} />
                    </Pressable>
                  </View>
                  {pollOptions.map((opt, i) => (
                    <View key={i} style={styles.pollRow}>
                      <TextInput
                        accessibilityLabel={`Option ${i + 1}`}
                        value={opt}
                        onChangeText={(t) =>
                          setPollOptions((prev) => prev!.map((o, j) => (j === i ? t.slice(0, MAX_POLL_OPTION) : o)))
                        }
                        placeholder={`Option ${i + 1}`}
                        placeholderTextColor={palette.faint}
                        style={[styles.input, styles.pollInput]}
                      />
                      {pollOptions.length > 2 && (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Remove option ${i + 1}`}
                          onPress={() => setPollOptions((prev) => prev!.filter((_, j) => j !== i))}
                          style={styles.pollRemove}
                        >
                          <X size={14} color={palette.muted} />
                        </Pressable>
                      )}
                    </View>
                  ))}
                  {pollOptions.length < 4 && (
                    <Pressable accessibilityRole="button" onPress={() => setPollOptions((prev) => [...prev!, ""])} style={styles.addOption}>
                      <Text style={styles.addOptionText}>+ Add option</Text>
                    </Pressable>
                  )}
                  <Text style={styles.pollHint}>Your caption is the question. 2–4 options.</Text>
                </View>
              )}

              <Pressable
                accessibilityRole="switch"
                accessibilityLabel="Comments"
                accessibilityState={{ checked: !closeComments }}
                onPress={() => setCloseComments((v) => !v)}
                style={styles.extraRow}
              >
                {closeComments ? <MessageCircleOff size={16} color={palette.muted} /> : <MessageCircle size={16} color={palette.muted} />}
                <Text style={styles.extraTitle}>Comments</Text>
                {/* The web's SwitchTrack: lime with the knob right when on. */}
                <View style={[styles.track, !closeComments ? styles.trackOn : null]}>
                  <View style={[styles.knob, { left: !closeComments ? 22 : 2 }]} />
                </View>
              </Pressable>
            </View>

            {error && <Text style={styles.postError}>{error}</Text>}

            <View style={styles.postRow}>
              <Pressable accessibilityRole="button" accessibilityLabel="Back to photos" onPress={() => setStep(0)} style={styles.backSquare}>
                <ChevronLeft size={18} color={palette.muted} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Post"
                accessibilityState={{ disabled: !canPost || submitted }}
                disabled={!canPost || submitted}
                onPress={() => void post()}
                style={[styles.postButton, !canPost || submitted ? styles.disabled : null]}
              >
                <SendIcon size={17} color={palette.accentInk} />
                <Text style={styles.nextText}>{submitted ? "Sharing…" : "Post"}</Text>
              </Pressable>
            </View>
          </>
        )}
      </ScrollView>

      {/* Describing a picture: the web's "Describe this" sheet. */}
      {/* Without statusBarTranslucent, as it was: the box is typed in, and the keyboard has to push it up. */}
      <SheetModal sheet={describe} dim={0.7} statusBarTranslucent={false}>
        {describingPic && (
          <AltSheet
            key={describingPic.id}
            initial={describingPic.alt ?? ""}
            bottom={insets.bottom}
            sheet={describe}
            onSave={(text) => {
              const clean = text.trim();
              setPics((prev) => prev.map((x) => (x.id === describingPic.id ? { ...x, alt: clean || null } : x)));
              setDescribing(null);
            }}
          />
        )}
      </SheetModal>

      {/* Asked before photos are left behind, as the web's PostLeaveSheet. */}
      <SheetModal sheet={leave} dim={0.7}>
        <View {...leave.panel} accessibilityViewIsModal accessibilityLabel="Leave this post?" style={[styles.sheet, styles.leaveSheet, { paddingBottom: Math.max(20, insets.bottom) }]}>
          <Text style={styles.leaveTitle}>Leave this post?</Text>
          <Text style={styles.leaveBody}>{leaveCopy(pics.length)}</Text>
          <View style={styles.leaveButtons}>
            <Pressable accessibilityRole="button" onPress={() => setLeaving(false)} style={styles.stayButton}>
              <Text style={styles.stayText}>Keep editing</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => (router.canGoBack() ? router.back() : router.replace("/home"))}
              style={styles.leaveButton}
            >
              <Text style={styles.leaveText}>Leave</Text>
            </Pressable>
          </View>
        </View>
      </SheetModal>
    </KeyboardAvoidingView>
  );
}

/** The web's SendIcon (src/components/ui/ShareIcon.tsx): an arrow up, stroke 2. */
function SendIcon({ size, color }: { size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M12 20V4.5" />
      <Path d="m5 11.5 7-7 7 7" />
    </Svg>
  );
}

/** The web's AltEditor, in its sheet. Its own state, keyed on the picture. */
function AltSheet({
  initial,
  bottom,
  sheet,
  onSave,
}: {
  initial: string;
  bottom: number;
  sheet: ReturnType<typeof useSheet>;
  onSave: (text: string) => void;
}) {
  const [text, setText] = useState(initial);
  const left = MAX_ALT - text.length;
  return (
    <View {...sheet.panel} style={[styles.sheet, { paddingBottom: 20 + bottom }]}>
      <View {...sheet.handle}>
      <View style={styles.grip} />
      <View style={styles.sheetHead}>
        <Text style={styles.sheetTitle}>Describe this</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={sheet.dismiss} style={styles.sheetClose}>
          <X size={18} color={palette.muted} />
        </Pressable>
      </View>
      </View>
      <View style={styles.altBody}>
        <Text style={styles.altExplain}>
          What is in the photo? This is read aloud to people using a screen reader, and shown if the photo does not load.
        </Text>
        <TextInput
          accessibilityLabel="Description"
          value={text}
          onChangeText={(t) => setText(t.slice(0, MAX_ALT))}
          multiline
          numberOfLines={4}
          autoFocus
          placeholder="A photo of…"
          placeholderTextColor={palette.faint}
          style={[styles.input, { minHeight: 104, borderRadius: 16 }]}
        />
        <View style={styles.altFoot}>
          <Text style={[styles.counter, left < 40 ? { color: palette.muted } : null]}>{left} left</Text>
          <Pressable accessibilityRole="button" onPress={() => onSave(text)} style={styles.save}>
            <Text style={styles.saveText}>Save</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.background },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    backgroundColor: "rgba(10, 10, 10, 0.96)",
    borderBottomWidth: 1,
    borderBottomColor: "rgba(42, 42, 42, 0.6)",
  },
  backButton: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  title: { flex: 1, paddingHorizontal: 4, color: palette.foreground, fontFamily: family.extrabold, fontSize: 17, letterSpacing: -0.425 },

  // px-4 pb-8 pt-2, gap-4
  page: { paddingHorizontal: 16, paddingTop: 8, gap: 16 },
  bars: { flexDirection: "row", gap: 6, paddingTop: 4 },
  bar: { flex: 1, height: 3, borderRadius: 999, backgroundColor: palette.border },
  barOn: { backgroundColor: palette.accent },
  barDone: { backgroundColor: "rgba(163, 230, 53, 0.4)" },

  pickCard: {
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 16,
    borderWidth: 2,
    borderStyle: "dashed",
    borderColor: palette.border,
    backgroundColor: palette.surface,
  },
  pickTitle: { color: palette.muted, fontFamily: family.normal, fontSize: type.sm },
  pickHint: { color: palette.faint, fontFamily: family.normal, fontSize: type.xs, textAlign: "center" },
  onlyWords: { color: palette.faint, fontFamily: family.normal, fontSize: type.xs, textAlign: "center" },

  hero: { alignSelf: "center", borderRadius: 16, overflow: "hidden" },
  overlayRound: {
    position: "absolute",
    top: 8,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(0, 0, 0, 0.6)",
    alignItems: "center",
    justifyContent: "center",
  },
  count: { position: "absolute", left: 8, bottom: 8, borderRadius: 999, backgroundColor: "rgba(0, 0, 0, 0.55)", paddingHorizontal: 8, paddingVertical: 2 },
  countText: { color: "#fff", fontFamily: family.semibold, fontSize: 11 },
  alt: { position: "absolute", right: 8, bottom: 8, borderRadius: 999, backgroundColor: "rgba(0, 0, 0, 0.55)", paddingHorizontal: 10, paddingVertical: 4 },
  altOn: { backgroundColor: palette.accent },
  altText: { color: "#fff", fontFamily: family.black, fontSize: 11, letterSpacing: 0.275 },
  altTextOn: { color: palette.accentInk },

  strip: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  // ring-2 ring-accent ring-offset-2: Tailwind draws the ring OUTSIDE the
  // 56px tile, after a 2px gap; RN borders draw inside, so the box grows by 8.
  thumbRing: { width: 64, height: 64, margin: -4, padding: 2, borderRadius: 16, borderWidth: 2, borderColor: "transparent" },
  thumbRingOn: { borderColor: palette.accent },
  thumb: { width: 56, height: 56, borderRadius: 12, backgroundColor: palette.surface },
  addTile: {
    width: 56,
    height: 56,
    borderRadius: 12,
    borderWidth: 2,
    borderStyle: "dashed",
    borderColor: palette.border,
    backgroundColor: palette.surface,
    alignItems: "center",
    justifyContent: "center",
  },

  shapeLabel: { marginBottom: 8, color: palette.muted, fontFamily: family.semibold, fontSize: type.xs },
  shapes: { flexDirection: "row", gap: 8 },
  shape: {
    flex: 1,
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingVertical: 10,
  },
  shapeOn: { borderColor: palette.accent, backgroundColor: "rgba(163, 230, 53, 0.1)" },
  shapeBoxRow: { height: 24, justifyContent: "center" },
  shapeBox: { borderRadius: 3, borderWidth: 2 },
  dashed: { borderStyle: "dashed" },
  shapeText: { color: palette.faint, fontFamily: family.bold, fontSize: type.tiny },
  shapeTextOn: { color: palette.accent },
  fileError: { color: palette.danger, fontFamily: family.normal, fontSize: type.xs },

  next: { height: 48, borderRadius: 12, backgroundColor: palette.accent, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  nextText: { color: palette.accentInk, fontFamily: family.bold, fontSize: type.sm },

  previewCard: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 16, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface, padding: 10 },
  previewThumb: { width: 56, height: 56, borderRadius: 12 },
  previewBlank: { backgroundColor: palette.elevated, alignItems: "center", justifyContent: "center" },
  previewWords: { flex: 1, minWidth: 0 },
  previewLine: { color: palette.faint, fontFamily: family.normal, fontSize: 11 },
  previewCaption: { color: palette.foreground, fontFamily: family.normal, fontSize: 13, lineHeight: 17 },
  faintText: { color: palette.faint },

  labelRow: { flexDirection: "row", alignItems: "baseline", gap: 8, marginBottom: 6 },
  label: { color: palette.foreground, fontFamily: family.bold, fontSize: type.xs },
  labelHint: { color: palette.faint, fontFamily: family.normal, fontSize: 11 },
  // The web's .input: min-height 3rem, rounded-2xl, border, surface, px-4 py-3, text-sm.
  input: {
    minHeight: 48,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingHorizontal: 16,
    paddingVertical: 12,
    color: palette.foreground,
    fontFamily: family.normal,
    fontSize: type.sm,
    textAlignVertical: "top",
  },
  counterRow: { marginTop: 2, flexDirection: "row", justifyContent: "space-between", gap: 8 },
  counter: { color: palette.faint, fontFamily: family.normal, fontSize: type.xs },
  right: { marginTop: 2, textAlign: "right" },
  tagLimit: { marginTop: 2, color: palette.danger, fontFamily: family.semibold, fontSize: type.xs },

  topics: { marginTop: 8 },
  topicsLabelRow: { flexDirection: "row", alignItems: "center", gap: 4, marginBottom: 6 },
  topicsLabel: { color: palette.faint, fontFamily: family.semibold, fontSize: 11, letterSpacing: 0.55 },
  topicChips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  topicChip: { borderRadius: 999, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface, paddingHorizontal: 10, paddingVertical: 4 },
  topicChipText: { color: palette.muted, fontFamily: family.medium, fontSize: type.xs },

  addMore: { alignSelf: "flex-start" },
  addMoreText: { color: palette.muted, fontFamily: family.semibold, fontSize: type.xs },

  parsed: { flexDirection: "row", flexWrap: "wrap", gap: 6, borderRadius: 12, backgroundColor: palette.surface, paddingHorizontal: 12, paddingVertical: 8 },
  parsedChip: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  parsedText: { fontFamily: family.semibold, fontSize: type.xs },
  hint: { color: palette.faint, fontFamily: family.normal, fontSize: type.xs },

  extras: { borderRadius: 16, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface, overflow: "hidden" },
  extraRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  extraDivider: { borderBottomWidth: 1, borderBottomColor: palette.border },
  extraTitle: { flex: 1, color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm },
  extraHint: { color: palette.faint, fontFamily: family.normal, fontSize: type.xs },
  poll: { gap: 8, padding: 12 },
  pollHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  pollLabel: { color: palette.faint, fontFamily: family.bold, fontSize: type.xs, letterSpacing: 1.2 },
  pollX: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  pollRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  pollInput: { flex: 1, minHeight: 40, height: 40, paddingVertical: 8 },
  pollRemove: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  addOption: { alignSelf: "flex-start", borderRadius: 999, borderWidth: 1, borderStyle: "dashed", borderColor: palette.border, paddingHorizontal: 12, paddingVertical: 6 },
  addOptionText: { color: palette.muted, fontFamily: family.semibold, fontSize: type.xs },
  pollHint: { color: palette.faint, fontFamily: family.normal, fontSize: 11 },
  // h-6 w-11 track, h-5 w-5 knob at left-0.5 / left-[22px].
  track: { width: 44, height: 24, borderRadius: 12, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border },
  trackOn: { backgroundColor: palette.accent, borderColor: palette.accent },
  knob: { position: "absolute", top: 1, width: 20, height: 20, borderRadius: 10, backgroundColor: "#fff" },

  postError: { borderRadius: 12, backgroundColor: "rgba(255, 69, 69, 0.1)", paddingHorizontal: 12, paddingVertical: 8, color: palette.danger, fontFamily: family.normal, fontSize: type.xs },
  postRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  backSquare: { width: 48, height: 48, borderRadius: 12, borderWidth: 1, borderColor: palette.border, alignItems: "center", justifyContent: "center" },
  postButton: { flex: 1, height: 48, borderRadius: 12, backgroundColor: palette.accent, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  disabled: { opacity: 0.4 },

  veil: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: "rgba(0, 0, 0, 0.7)" },
  sheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderTopColor: palette.border,
    backgroundColor: palette.elevated,
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  grip: { alignSelf: "center", width: 40, height: 6, borderRadius: 3, backgroundColor: palette.border, marginBottom: 12 },
  sheetHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingBottom: 8 },
  sheetTitle: { color: palette.foreground, fontFamily: family.bold, fontSize: type.base },
  sheetClose: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  altBody: { gap: 12, paddingHorizontal: 20, paddingBottom: 20 },
  altExplain: { color: palette.muted, fontFamily: family.normal, fontSize: type.xs, lineHeight: 19 },
  altFoot: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  save: { borderRadius: 999, backgroundColor: palette.accent, paddingHorizontal: 20, paddingVertical: 8 },
  saveText: { color: palette.accentInk, fontFamily: family.bold, fontSize: type.sm },
  // The web's PostLeaveSheet: rounded-t-3xl, elevated, px-5 pt-5, no border.
  leaveSheet: { borderTopWidth: 0, paddingTop: 20 },
  leaveTitle: { textAlign: "center", color: palette.foreground, fontFamily: family.extrabold, fontSize: type.base },
  leaveBody: { marginTop: 4, alignSelf: "center", maxWidth: 260, textAlign: "center", color: palette.muted, fontFamily: family.normal, fontSize: type.xs },
  leaveButtons: { marginTop: 16, gap: 8 },
  stayButton: { height: 48, borderRadius: 16, backgroundColor: palette.accent, alignItems: "center", justifyContent: "center" },
  stayText: { color: palette.accentInk, fontFamily: family.extrabold, fontSize: type.sm },
  leaveButton: { height: 48, borderRadius: 16, backgroundColor: "rgba(255, 69, 69, 0.15)", alignItems: "center", justifyContent: "center" },
  leaveText: { color: palette.danger, fontFamily: family.bold, fontSize: type.sm },
});
