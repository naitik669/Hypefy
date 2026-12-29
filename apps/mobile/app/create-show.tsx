import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { fromAsset, fromParams, type HandoffParams } from "@/create/handoff";
import { giveBackUploads } from "@/media/give-back";
import * as ImagePicker from "expo-image-picker";
import * as VideoThumbnails from "expo-video-thumbnails";
import * as FileSystem from "expo-file-system/legacy";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { VideoView, useVideoPlayer } from "expo-video";
import { ChevronLeft, Clock, Globe } from "lucide-react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { SHOW_LIFETIMES, type ShowAudience, type ShowLifetime } from "@hypefy/core/show-audience";
import { MAX_SHOW_SECS, defaultTrim, type Trim } from "@hypefy/core/shot-trim";
import { acceptCaptionEdit, captionTagsOk, tagCounter, TAG_LIMIT_MESSAGE } from "@hypefy/core/caption-tags";
import { UPLOAD_MAX_EDGE, UPLOAD_QUALITY, fitWithin } from "@hypefy/core/upload-size";
import { tolerate } from "@hypefy/core/query";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/supabase";
import { signedIn } from "@/auth/who";
import { hashOf, type Render } from "@/create/photo-prep";
import { preparePoster, trimProblem, type GrabFrame } from "@/create/shot";
import { uploadVideo } from "@/create/upload-video";
import { Editor, seek, type Tool } from "@/create/ShotEditor";
import { publishPhoneShow, showFailureMessage, showProblem, type PickedShow, type ShowMedia } from "@/create/show";
import { HypeIcon } from "@/glyphs";
import { takeCarried } from "@/shows/carry";
import { LayerStack, type LiveState } from "@/shows/LayerStack";
import { ShowArrange } from "@/create/ShowArrange";
import { CLIP_LEAVE_COPY, STILL_SHARING } from "@/create/compose";
import { LeaveSheet } from "@/create/LeaveSheet";
import { useBack } from "@/nav/use-back";
import { toast } from "@/ui/toast";
import { EMPTY_STICKER_STATE } from "@hypefy/core/show-stickers";
import type { ShowLayer } from "@hypefy/core/show-layers";
import type { Stroke } from "@hypefy/core/draw-brushes";
import type { Drawing } from "@hypefy/core/draw-svg";
import { paintOnServer } from "@/create/draw";
import { siteOrigin } from "@/site";
import { base, palette, type, family, radius } from "@/theme";

/**
 * A Show from the phone's gallery: a photo or a clip, a caption, how long
 * it stays up, and one of the web's two share buttons, Your Show or Hype
 * buddies. The web's ShotPreview in Show mode, in the same words.
 *
 * Drawn as the web's Show preview (15 Dec 2026): a black screen with the
 * picture in a rounded frame, a back chevron over it, the caption at its
 * foot over a dark scrim, the 24h/48h chips under it, then the two share
 * buttons, each a dark icon tile and the words.
 *
 * What the web has that this does not yet is listed in create/show.ts,
 * and with it two things on this screen: the Hide from chooser beside the
 * share buttons, and the song chip at the top, which both wait on the
 * phone having those features.
 *
 * A clip goes through the Shot editor first, as the web's video Show does
 * (CreateScreen passes ShotEditor maxSecs = MAX_SHOW_SECS): Trim picks
 * which 30 seconds play, Next holds while the window is longer, and the
 * window is stored as the web stores it (trimToStore), with the poster at
 * its first frame (the web's capturePoster at trim.start). The editor's
 * Cover tool is the web's too; the web does not use it for a Show's
 * poster either. The back chevron here goes back to that editor for a
 * clip, and back a screen for a photo, to the Create screen that handed
 * it over, as the web's goes back to its camera, once you have said you
 * mean to leave. Android's own Back does what the arrow on each step does.
 */

/** The web's caption cap (the textarea's maxLength). */
const MAX_CAPTION = 280;

const render: Render = async (uri, size, format, quality) => {
  const context = ImageManipulator.manipulate(uri);
  context.resize(size);
  const image = await context.renderAsync();
  const saved = await image.saveAsync({
    format: format === "png" ? SaveFormat.PNG : SaveFormat.JPEG,
    compress: quality,
  });
  const res = await fetch(saved.uri);
  return res.arrayBuffer();
};

const grab: GrabFrame = async (uri, secs) => {
  const frame = await VideoThumbnails.getThumbnailAsync(uri, { time: Math.round(secs * 1000), quality: 1 });
  return { uri: frame.uri, width: frame.width, height: frame.height };
};

/**
 * The photo with the drawing painted in, saved where the rest of the flow
 * reads photos from; null if it could not be done. Sent at the size it will
 * be posted at, so the round trip carries no more than the upload will.
 */
async function paintDrawing(
  photo: { uri: string; width: number; height: number },
  drawing: Drawing,
): Promise<{ uri: string; width: number; height: number } | null> {
  try {
    const context = ImageManipulator.manipulate(photo.uri);
    context.resize(fitWithin(photo.width, photo.height, UPLOAD_MAX_EDGE));
    const image = await context.renderAsync();
    const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: UPLOAD_QUALITY, base64: true });
    if (!saved.base64) return null;
    const { session } = tolerate<{ session: Session | null }>(await supabase.auth.getSession(), "session");
    const got = await paintOnServer({
      fetch: (url, init) => fetch(url, init),
      origin: siteOrigin(),
      token: session?.access_token ?? null,
      photo: saved.base64,
      drawing,
    });
    if (!got) return null;
    const uri = `${FileSystem.cacheDirectory}show-drawn-${Date.now()}.jpg`;
    await FileSystem.writeAsStringAsync(uri, got.image, { encoding: FileSystem.EncodingType.Base64 });
    return { uri, width: got.width, height: got.height };
  } catch {
    return null;
  }
}


type Picked = PickedShow & { width: number; height: number; duration: number };

export default function CreateShow() {
  const insets = useSafeAreaInsets();
  /*
   * What the create screen handed over (a photo just taken, or a pick),
   * read once, as the screen's starting state. Nothing handed over opens
   * the gallery instead, as before the create screen existed.
   */
  const params = useLocalSearchParams<Record<keyof HandoffParams | "collab", string>>();
  const [handed] = useState(() => fromParams(params));
  /*
   * Answering an Add yours: the shared Show this one goes into, and the
   * sticker carried from the Show answered. Taken once, as the web's
   * ShowArrange takes it, and forgotten in the taking, so it belongs to
   * this one Show.
   */
  const [collabId] = useState(() => (typeof params.collab === "string" && params.collab ? params.collab : null));
  const [carried] = useState<ShowLayer[]>(() => (collabId ? takeCarried(collabId) : []));
  /*
   * A photo is arranged before it is captioned (the web's ShowArrange);
   * null until Next. Back from the caption opens the arranging again with
   * everything as it was left. The web's own comment says that step "keeps
   * everything", but its editor remounts from the carried sticker alone and
   * drops the rest: the phone does what the comment says.
   */
  const [arranged, setArranged] = useState<ShowLayer[] | null>(null);
  /** What was last arranged, so going back to arrange starts from it. */
  const [kept, setKept] = useState<ShowLayer[] | null>(null);
  /*
   * What was drawn, and the photo with it painted in. The web paints it on a
   * canvas as Next is pressed (CreateScreen flattenDrawing); the phone asks
   * the site to (src/create/draw.ts). The strokes are kept so going back to
   * arrange draws them again over the photo as it was picked.
   */
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [drawn, setDrawn] = useState<{ uri: string; width: number; height: number } | null>(null);
  const [painting, setPainting] = useState(false);
  const [frame, setFrame] = useState({ width: 0, height: 0 });
  const handedProblem = handed ? showProblem(handed) : null;
  const [picked, setPicked] = useState<Picked | null>(() => (handed && !handedProblem ? handed : null));
  /** A clip starts in the editor; a photo has nothing to trim. */
  const [editing, setEditing] = useState(() => !!handed && !handedProblem && handed.isVideo);
  const [trim, setTrim] = useState<Trim>(() =>
    handed?.isVideo ? defaultTrim(handed.duration, MAX_SHOW_SECS) : { start: 0, end: 0 },
  );
  const [coverTime, setCoverTime] = useState<number | null>(null);
  const [tool, setTool] = useState<Tool>(null);
  const [caption, setCaption] = useState("");
  const [lifetime, setLifetime] = useState<ShowLifetime>(24);
  const [busy, setBusy] = useState<ShowAudience | null>(null);
  const [error, setError] = useState<string | null>(handedProblem);
  /** Set when a 7th hashtag was just refused; cleared by the next edit that goes in. */
  const [tagRefused, setTagRefused] = useState(false);
  const [leaving, setLeaving] = useState(false);

  /** A photo or clip for the Show, from the gallery or handed over by the create screen. */
  const accept = useCallback((next: Picked) => {
    const problem = showProblem(next);
    if (problem) {
      setError(problem);
      setPicked(null);
      return;
    }
    setError(null);
    setTrim(next.isVideo ? defaultTrim(next.duration, MAX_SHOW_SECS) : { start: 0, end: 0 });
    setCoverTime(null);
    setTool(null);
    setEditing(next.isVideo);
    setArranged(null);
    setKept(null);
    setStrokes([]);
    setDrawn(null);
    setPicked(next);
  }, []);

  const pick = useCallback(async () => {
    setError(null);
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images", "videos"],
      allowsMultipleSelection: false,
      quality: 1,
    });
    const asset = result.canceled ? null : result.assets[0];
    if (!asset) {
      router.back();
      return;
    }
    accept(fromAsset(asset));
  }, [accept]);

  const onCaption = useCallback((next: string) => {
    setCaption((prev) => {
      const { text, refused } = acceptCaptionEdit(prev, next);
      setTagRefused(refused);
      return text;
    });
  }, []);

  // The gallery opens on arrival when nothing was handed over. From a
  // timer, so the picker is a callback and not part of the effect's own
  // render; the cleanup means Strict Mode's second run opens it once.
  useEffect(() => {
    if (handed) return;
    const timer = setTimeout(() => void pick(), 0);
    return () => clearTimeout(timer);
  }, [handed, pick]);

  const publish = useCallback(
    async (room: ShowAudience) => {
      if (!picked || busy) return;
      // The box already refuses a 7th tag; this covers one that got past it.
      if (!captionTagsOk(caption)) {
        setTagRefused(true);
        return;
      }
      setBusy(room);
      setError(null);
      try {
        const user = signedIn(await supabase.auth.getUser());
        if (!user) {
          router.replace("/");
          return;
        }
        let media: ShowMedia;
        if (picked.isVideo) {
          const video = { uri: picked.uri, mime: picked.mime, size: picked.size, duration: picked.duration };
          // At the frame the Show starts on, as the web's poster is.
          media = { kind: "video", video, poster: await preparePoster(video, trim.start, grab, render) };
        } else {
          // The photo with its drawing in it, when something was drawn.
          const still = drawn ?? picked;
          const size = fitWithin(still.width, still.height, UPLOAD_MAX_EDGE);
          media = {
            kind: "photo",
            bytes: await render(still.uri, size, "jpeg", UPLOAD_QUALITY),
            hash: await hashOf(still.uri, render),
          };
        }
        const result = await publishPhoneShow(supabase as never, {
          release: giveBackUploads,
          userId: user.id,
          media,
          caption,
          audience: room,
          lifetimeHours: lifetime,
          upload: uploadVideo,
          ...(picked.isVideo ? { trim, duration: picked.duration } : {}),
          // The carried sticker rides on a photo only: the web lays layers
          // out on a still, and its video Show skips that step.
          collabId,
          layers: picked.isVideo ? [] : (arranged ?? []),
        });
        if (!result.ok) {
          // The picture and the caption stay, so trying again is one tap.
          setError(showFailureMessage(result.reason));
          setBusy(null);
          return;
        }
        router.replace("/home");
      } catch {
        setError(showFailureMessage("upload"));
        setBusy(null);
      }
    },
    [picked, busy, caption, lifetime, trim, collabId, arranged, drawn],
  );

  const arranging = !!picked && !picked.isVideo && arranged === null;
  const backToEditing = () => (picked?.isVideo ? setEditing(true) : setArranged(null));
  useBack(() => {
    // Nothing chosen yet, or the arranging, which answers for its own sheets.
    if (!picked || arranging) return false;
    if (busy) toast(STILL_SHARING);
    else if (!picked.isVideo || !editing) backToEditing();
    else if (tool) setTool(null);
    else setLeaving(true);
    return true;
  });
  const leave = (
    <LeaveSheet
      open={leaving}
      title="Leave this Show?"
      body={CLIP_LEAVE_COPY}
      bottomInset={insets.bottom}
      onStay={() => setLeaving(false)}
      onLeave={() => router.back()}
    />
  );

  if (!picked) {
    return (
      <View style={[base.screen, base.centre, { paddingTop: insets.top }]}>
        {error ? (
          <>
            <Text style={[base.body, styles.gap]}>{error}</Text>
            <Pressable accessibilityRole="button" style={styles.retry} onPress={() => void pick()}>
              <Text style={styles.retryText}>Choose another</Text>
            </Pressable>
            <Pressable accessibilityRole="button" style={styles.secondary} onPress={() => router.back()}>
              <Text style={styles.secondaryText}>Go back</Text>
            </Pressable>
          </>
        ) : (
          <ActivityIndicator color={palette.accent} />
        )}
      </View>
    );
  }

  if (picked.isVideo && editing) {
    const video = { uri: picked.uri, mime: picked.mime, size: picked.size, duration: picked.duration };
    return (
      <>
      <Editor
        video={video}
        trim={trim}
        onTrim={setTrim}
        coverTime={coverTime}
        onCover={setCoverTime}
        tool={tool}
        onTool={setTool}
        onBack={() => setLeaving(true)}
        onNext={() => {
          if (trimProblem(trim, MAX_SHOW_SECS)) return;
          setTool(null);
          setEditing(false);
        }}
        error={error}
        topInset={insets.top}
        bottomInset={insets.bottom}
        maxSecs={MAX_SHOW_SECS}
      />
      {leave}
      </>
    );
  }

  if (arranging) {
    return (
      <>
      <ShowArrange
        photoUri={picked.uri}
        initial={kept ?? carried}
        initialStrokes={strokes}
        busy={painting}
        onCancel={() => setLeaving(true)}
        onDone={(layers, drawing) => {
          setKept(layers);
          setStrokes(drawing?.strokes ?? []);
          if (!drawing) {
            setDrawn(null);
            setArranged(layers);
            return;
          }
          setPainting(true);
          void paintDrawing(picked, drawing).then((got) => {
            setPainting(false);
            if (!got) {
              // Said, not swallowed: going on would post the photo without
              // what was drawn on it.
              Alert.alert("Your drawing didn't go on", "Check your connection and press Next again.");
              return;
            }
            setDrawn(got);
            setArranged(layers);
          });
        }}
        topInset={insets.top}
        bottomInset={insets.bottom}
      />
      {leave}
      </>
    );
  }

  return (
    <KeyboardAvoidingView
      style={[styles.screen, { paddingTop: Math.max(8, insets.top), paddingBottom: Math.max(12, insets.bottom) }]}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      {/* The picture as people will see it: rounded, the caption over a scrim. */}
      <View
        style={styles.frame}
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          setFrame((was) => (was.width === width && was.height === height ? was : { width, height }));
        }}
      >
        {picked.isVideo ? (
          <ShowClip uri={picked.uri} trim={trim} />
        ) : (
          <Image source={{ uri: (drawn ?? picked).uri }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityLabel="Your Show" />
        )}
        {!picked.isVideo && arranged && arranged.length > 0 && <LayerStack layers={arranged} frame={frame} live={PREVIEW} />}
        <Svg style={styles.scrim} pointerEvents="none">
          <Defs>
            <LinearGradient id="showScrim" x1="0" y1="1" x2="0" y2="0">
              <Stop offset="0" stopColor="#000" stopOpacity={0.7} />
              <Stop offset="1" stopColor="#000" stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#showScrim)" />
        </Svg>
        <View style={styles.topRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to editing"
            disabled={!!busy}
            onPress={backToEditing}
            style={styles.back}
          >
            <ChevronLeft size={28} strokeWidth={2.6} color="#fff" style={styles.backGlyph} />
          </Pressable>
        </View>
        <View style={styles.bottom}>
          {error && <Text style={styles.error}>{error}</Text>}
          {(tagRefused || !captionTagsOk(caption)) && (
            <Text style={styles.tagLimit}>
              {TAG_LIMIT_MESSAGE} {tagCounter(caption)}
            </Text>
          )}
          <TextInput
            value={caption}
            onChangeText={onCaption}
            placeholder="Say something… use #hashtags"
            placeholderTextColor="rgba(255,255,255,0.45)"
            multiline
            maxLength={MAX_CAPTION}
            editable={!busy}
            style={styles.caption}
            accessibilityLabel="Caption"
          />
        </View>
      </View>

      {/* How long it stays up; expires_at is computed from this by a trigger. */}
      <View style={styles.lifetimes}>
        <Clock size={13} color="rgba(255,255,255,0.4)" />
        {SHOW_LIFETIMES.map((h) => (
          <Pressable
            key={h}
            accessibilityRole="button"
            accessibilityState={{ selected: lifetime === h }}
            accessibilityLabel={`Stays up ${h} hours`}
            disabled={!!busy}
            onPress={() => setLifetime(h)}
            style={[styles.lifetime, lifetime === h ? styles.lifetimeOn : styles.lifetimeOff]}
          >
            <Text style={[styles.lifetimeText, lifetime === h && styles.lifetimeTextOn]}>{h}h</Text>
          </Pressable>
        ))}
      </View>

      <View style={styles.share}>
        {collabId ? (
          // Answering an Add yours: one button, into the shared Show, as
          // the web's ShotPreview shows when it has a collabId.
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add to the shared Show"
            disabled={!!busy}
            onPress={() => void publish("everyone")}
            style={[styles.shareButton, styles.shareLime, !!busy && styles.dim]}
          >
            <View style={styles.shareTile}>
              <Globe size={15} color={palette.accent} />
            </View>
            <Text style={styles.shareText}>{busy ? "Posting…" : "Add to the shared Show"}</Text>
          </Pressable>
        ) : (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Your Show"
              disabled={!!busy}
              onPress={() => void publish("everyone")}
              style={[styles.shareButton, styles.shareWhite, !!busy && styles.dim]}
            >
              <View style={styles.shareTile}>
                <Globe size={15} color="#fff" />
              </View>
              <Text style={styles.shareText}>{busy === "everyone" ? "Posting…" : "Your Show"}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Hype buddies"
              disabled={!!busy}
              onPress={() => void publish("hypers")}
              style={[styles.shareButton, styles.shareLime, !!busy && styles.dim]}
            >
              <View style={styles.shareTile}>
                <HypeIcon size={15} color={palette.accent} fill={palette.accent} />
              </View>
              <Text style={styles.shareText}>{busy === "hypers" ? "Posting…" : "Hype buddies"}</Text>
            </Pressable>
          </>
        )}
      </View>
    </KeyboardAvoidingView>
  );
}

/** The carried sticker on the preview: drawn, and not answered (web `preview`). */
const PREVIEW: LiveState = {
  showId: "",
  polls: {},
  answers: {},
  stickers: EMPTY_STICKER_STATE,
  isAuthor: false,
  hyped: false,
  onHype: () => {},
  preview: true,
};

/** The clip as the viewer will play it: the trimmed window, on a loop. */
function ShowClip({ uri, trim }: { uri: string; trim: Trim }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = false;
    p.play();
  });
  useEffect(() => {
    seek(player, trim.start);
    const timer = setInterval(() => {
      if (player.currentTime >= trim.end || player.currentTime < trim.start - 0.25) seek(player, trim.start);
    }, 250);
    return () => clearInterval(timer);
  }, [player, trim.start, trim.end]);
  return <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} />;
}

const styles = StyleSheet.create({
  // fixed inset-0 bg-black px-2, the safe areas above and below.
  screen: { flex: 1, backgroundColor: "#000", paddingHorizontal: 8 },
  // relative flex-1 overflow-hidden rounded-[26px] bg-neutral-900
  frame: { flex: 1, overflow: "hidden", borderRadius: 26, backgroundColor: "#171717" },
  // h-40 bg-gradient-to-t from-black/70 to-transparent
  scrim: { position: "absolute", left: 0, right: 0, bottom: 0, height: 160 },
  topRow: { position: "absolute", top: 0, left: 0, right: 0, flexDirection: "row", padding: 8 },
  back: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  // The web's drop-shadow filter, as near as a glyph gets.
  backGlyph: { shadowColor: "#000", shadowOpacity: 0.6, shadowRadius: 1.5, shadowOffset: { width: 0, height: 1 } },
  bottom: { position: "absolute", left: 12, right: 12, bottom: 12, gap: 8 },
  // rounded-2xl border border-white/15 bg-black/50 px-4 py-3 text-sm
  caption: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.15)",
    backgroundColor: "rgba(0,0,0,0.5)",
    paddingHorizontal: 16,
    paddingVertical: 12,
    color: "#fff",
    fontSize: type.sm,
    fontFamily: family.normal,
    maxHeight: 120,
  },
  tagLimit: {
    borderRadius: 8,
    overflow: "hidden",
    backgroundColor: "rgba(0,0,0,0.6)",
    paddingHorizontal: 12,
    paddingVertical: 8,
    color: palette.danger,
    fontSize: type.xs,
    fontFamily: family.semibold,
  },
  lifetimes: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 4, marginTop: 12 },
  lifetime: { height: 28, paddingHorizontal: 10, borderRadius: radius.pill, justifyContent: "center" },
  lifetimeOn: { backgroundColor: "#fff" },
  lifetimeOff: { borderWidth: 1, borderColor: "rgba(255,255,255,0.25)" },
  lifetimeText: { fontSize: 11, fontFamily: family.bold, color: "rgba(255,255,255,0.7)" },
  lifetimeTextOn: { color: "#000" },
  share: { flexDirection: "row", justifyContent: "flex-end", gap: 8, paddingHorizontal: 4, marginTop: 8 },
  // h-11 rounded-[15px] pl-1.5 pr-3.5 text-[13px] font-extrabold text-black
  shareButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 44,
    paddingLeft: 6,
    paddingRight: 14,
    borderRadius: 15,
  },
  // h-8 w-8 rounded-[11px] bg-black
  shareTile: { width: 32, height: 32, borderRadius: 11, backgroundColor: "#000", alignItems: "center", justifyContent: "center" },
  shareWhite: { backgroundColor: "#fff" },
  shareLime: { backgroundColor: palette.accent },
  shareText: { color: "#000", fontSize: 13, fontFamily: family.extrabold },
  dim: { opacity: 0.5 },
  error: {
    borderRadius: 8,
    overflow: "hidden",
    backgroundColor: "rgba(255,69,69,0.15)",
    paddingHorizontal: 12,
    paddingVertical: 8,
    color: palette.danger,
    fontSize: type.xs,
    fontFamily: family.normal,
  },
  retry: {
    marginTop: 16,
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: radius.pill,
    backgroundColor: palette.accent,
  },
  retryText: { color: palette.accentInk, fontSize: type.base, fontFamily: family.semibold },
  secondary: { marginTop: 10, paddingVertical: 10, paddingHorizontal: 20 },
  secondaryText: { color: palette.muted, fontSize: type.base, fontFamily: family.medium },
  gap: { marginTop: 10, marginBottom: 6, textAlign: "center", paddingHorizontal: 24 },
});
