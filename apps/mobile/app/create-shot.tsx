import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type LayoutChangeEvent,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { fromAsset, fromParams, type HandoffParams } from "@/create/handoff";
import * as ImagePicker from "expo-image-picker";
import * as VideoThumbnails from "expo-video-thumbnails";
import * as FileSystem from "expo-file-system/legacy";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { VideoView, useVideoPlayer, type VideoPlayer } from "expo-video";
import { ArrowLeft, Globe, ImageIcon, Scissors, Star, X } from "lucide-react-native";
import { acceptCaptionEdit, tagCounter, TAG_LIMIT_MESSAGE } from "@hypefy/core/caption-tags";
import { MAX_SHOT_SECS, clampTrim, defaultTrim, fmtSecs, type Trim } from "@hypefy/core/shot-trim";
import { clampCoverTime } from "@hypefy/core/cover-time";
import type { ShowAudience } from "@hypefy/core/show-audience";
import { tolerate } from "@hypefy/core/query";
import type { Session } from "@supabase/supabase-js";
import { supabase, supabaseAnonKey } from "@/supabase";
import type { Render } from "@/create/photo-prep";
import {
  preparePoster,
  publishShot,
  shotProblem,
  trimProblem,
  type GrabFrame,
  type PickedVideo,
  type UploadVideo,
} from "@/create/shot";
import { base, palette, type, family, radius } from "@/theme";

/**
 * A Shot from the phone's gallery: pick a clip, trim it, choose its cover,
 * write a caption, choose who sees it, post.
 *
 * The web's composer (CreateScreen, ShotEditor, ShotPreview) in the same
 * order and words. What it has that this does not, yet, is listed in
 * create/shot.ts: a song, words and emoji over the clip, scheduling,
 * closed comments, the More settings, and recording in the app.
 *
 * Forced by the platform: the trim and cover bars are drawn here with a
 * PanResponder rather than the web's filmstrip of decoded frames, because
 * pulling dozens of frames out of a clip on a phone costs seconds before
 * the editor can be touched. The handles, limits and readouts are the web's.
 */

/** A picture rendered at a size, as bytes (expo-image-manipulator). */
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
 * Streamed from disk to the signed URL. The headers are the ones
 * supabase-js's uploadToSignedUrl sends; x-upsert false, as the web's.
 */
const uploadVideo: UploadVideo = async (signedUrl, uri, contentType) => {
  try {
    // Without a session the signed URL still works; the header is a courtesy.
    const { session } = tolerate<{ session: Session | null }>(await supabase.auth.getSession(), "session");
    const res = await FileSystem.uploadAsync(signedUrl, uri, {
      httpMethod: "PUT",
      uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
      headers: {
        "content-type": contentType,
        "x-upsert": "false",
        "cache-control": "max-age=3600",
        apikey: supabaseAnonKey,
        ...(session ? { authorization: `Bearer ${session.access_token}` } : {}),
      },
    });
    if (res.status >= 200 && res.status < 300) return { ok: true };
    let message = `Upload failed (${res.status}).`;
    try {
      const body = JSON.parse(res.body) as { message?: string; error?: string };
      message = body.message || body.error || message;
    } catch {
      /* not JSON; keep the status */
    }
    return { ok: false, error: message };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Could not upload that clip." };
  }
};

/**
 * Moves the player. A function of its own because the player is a hook's
 * value, which the React compiler will not let a component assign to.
 */
function seek(player: VideoPlayer, secs: number): void {
  player.currentTime = secs;
}

type Stage =
  | { kind: "picking" }
  | { kind: "edit"; video: PickedVideo }
  | { kind: "caption"; video: PickedVideo }
  | { kind: "posting"; video: PickedVideo };

type Tool = "trim" | "cover";

export default function CreateShot() {
  const insets = useSafeAreaInsets();
  /*
   * What the create screen handed over (a picked or recorded clip), read
   * once, as the screen's starting state. Nothing handed over opens the
   * gallery instead, as before the create screen existed.
   */
  const params = useLocalSearchParams<Record<keyof HandoffParams, string>>();
  const [handed] = useState<PickedVideo | null>(() => {
    const h = fromParams(params);
    return h?.isVideo ? { uri: h.uri, mime: h.mime, size: h.size, duration: h.duration } : null;
  });
  const handedProblem = handed ? shotProblem(handed) : null;
  const [stage, setStage] = useState<Stage>(() =>
    handed && !handedProblem ? { kind: "edit", video: handed } : { kind: "picking" },
  );
  const [trim, setTrim] = useState<Trim>(() =>
    handed ? defaultTrim(handed.duration, MAX_SHOT_SECS) : { start: 0, end: 0 },
  );
  const [coverTime, setCoverTime] = useState<number | null>(null);
  const [cover, setCover] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>("trim");
  const [caption, setCaption] = useState("");
  const [audience, setAudience] = useState<ShowAudience>("everyone");
  const [error, setError] = useState<string | null>(handedProblem);

  /** A clip to edit, from the gallery or handed over by the create screen. */
  const accept = useCallback((video: PickedVideo) => {
    const problem = shotProblem(video);
    if (problem) {
      setError(problem);
      setStage({ kind: "picking" });
      return;
    }
    setError(null);
    setTrim(defaultTrim(video.duration, MAX_SHOT_SECS));
    setCoverTime(null);
    setCover(null);
    setStage({ kind: "edit", video });
  }, []);

  const pick = useCallback(async () => {
    setError(null);
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["videos"],
      allowsMultipleSelection: false,
      quality: 1,
    });
    const asset = result.canceled ? null : result.assets[0];
    if (!asset) {
      router.back();
      return;
    }
    const h = fromAsset(asset);
    accept({ uri: h.uri, mime: h.mime, size: h.size, duration: h.duration });
  }, [accept]);

  // The gallery opens on arrival when nothing was handed over. From a
  // timer, so the picker is a callback and not part of the effect's own
  // render; the cleanup means Strict Mode's second run opens it once.
  useEffect(() => {
    if (handed) return;
    const timer = setTimeout(() => void pick(), 0);
    return () => clearTimeout(timer);
  }, [handed, pick]);

  const onCaption = useCallback((next: string) => {
    setCaption((prev) => {
      const { text, refused } = acceptCaptionEdit(prev, next);
      setError(refused ? TAG_LIMIT_MESSAGE : null);
      return text;
    });
  }, []);

  const post = useCallback(async () => {
    if (stage.kind !== "caption") return;
    const video = stage.video;
    setError(null);
    setStage({ kind: "posting", video });
    try {
      const { data, error: authError } = await supabase.auth.getUser();
      if (authError || !data.user) {
        router.replace("/");
        return;
      }
      const poster = await preparePoster(video, coverTime, grab, render);
      const result = await publishShot(supabase as never, {
        userId: data.user.id,
        video,
        poster,
        caption,
        trim,
        audience,
        upload: uploadVideo,
      });
      if ("error" in result) {
        setError(result.error);
        // Back to the caption with the clip and every choice kept.
        setStage({ kind: "caption", video });
        return;
      }
      // The Shots tab, where it will be. `replace`: going back to a
      // composer holding a posted clip is a way to post it twice.
      router.replace("/shots");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not post that Shot.");
      setStage({ kind: "caption", video });
    }
  }, [stage, coverTime, caption, trim, audience]);

  if (stage.kind === "picking") {
    return (
      <View style={[base.screen, base.centre, { paddingTop: insets.top }]}>
        {error ? (
          <>
            <Text style={[base.body, styles.gap]}>{error}</Text>
            <Pressable accessibilityRole="button" style={styles.primary} onPress={() => void pick()}>
              <Text style={styles.primaryText}>Choose another clip</Text>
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

  if (stage.kind === "edit") {
    return (
      <Editor
        video={stage.video}
        trim={trim}
        onTrim={setTrim}
        coverTime={coverTime}
        onCover={(t) => {
          setCoverTime(t);
          setCover(null);
        }}
        tool={tool}
        onTool={setTool}
        onBack={() => void pick()}
        onNext={async () => {
          const problem = trimProblem(trim);
          if (problem) {
            setError(problem);
            return;
          }
          setError(null);
          setStage({ kind: "caption", video: stage.video });
          try {
            const at = clampCoverTime(coverTime ?? trim.start, stage.video.duration);
            setCover((await grab(stage.video.uri, at))?.uri ?? null);
          } catch {
            setCover(null);
          }
        }}
        error={error}
        topInset={insets.top}
        bottomInset={insets.bottom}
      />
    );
  }

  const busy = stage.kind === "posting";
  return (
    <KeyboardAvoidingView style={base.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={[styles.bar, { paddingTop: insets.top + 8 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to editing"
          hitSlop={10}
          disabled={busy}
          onPress={() => setStage({ kind: "edit", video: stage.video })}
          style={styles.back}
        >
          <ArrowLeft size={22} color={palette.foreground} />
        </Pressable>
        <Text style={styles.barTitle}>New Shot</Text>
        <View style={styles.back} />
      </View>

      <ScrollView contentContainerStyle={styles.captionBody} keyboardShouldPersistTaps="handled">
        <View style={styles.captionRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Edit cover"
            disabled={busy}
            onPress={() => {
              setTool("cover");
              setStage({ kind: "edit", video: stage.video });
            }}
            style={styles.coverBox}
          >
            {cover ? (
              <Image source={{ uri: cover }} style={styles.coverImage} accessibilityLabel="Your Shot's cover" />
            ) : (
              <ImageIcon size={22} color={palette.muted} />
            )}
            <Text style={styles.coverLabel}>Edit cover</Text>
          </Pressable>
          <TextInput
            value={caption}
            onChangeText={onCaption}
            placeholder="Say something… #hashtags @mentions"
            placeholderTextColor={palette.muted}
            multiline
            editable={!busy}
            style={styles.captionInput}
            accessibilityLabel="Caption"
          />
        </View>
        <Text style={styles.count}>
          {fmtSecs(trim.end - trim.start)} · {tagCounter(caption)}
        </Text>

        <Text style={styles.section}>Who can see this</Text>
        <View style={styles.audienceRow}>
          {(
            [
              { value: "everyone", label: "Everyone", hint: "Anybody who can already see you", Icon: Globe },
              { value: "hypers", label: "Hype buddies", hint: "Only your closest people", Icon: Star },
            ] as const
          ).map(({ value, label, hint, Icon }) => {
            const on = audience === value;
            return (
              <Pressable
                key={value}
                accessibilityRole="radio"
                accessibilityState={{ selected: on, disabled: busy }}
                accessibilityLabel={`${label}. ${hint}`}
                disabled={busy}
                onPress={() => setAudience(value)}
                style={[styles.audience, on && styles.audienceOn]}
              >
                <Icon size={18} color={on ? palette.foreground : palette.muted} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.audienceLabel}>{label}</Text>
                  <Text style={styles.audienceHint}>{hint}</Text>
                </View>
              </Pressable>
            );
          })}
        </View>

        {error && <Text style={styles.composerError}>{error}</Text>}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Post Shot"
          accessibilityState={{ busy, disabled: busy }}
          disabled={busy}
          onPress={() => void post()}
          style={[styles.primary, styles.wide, busy && styles.dim]}
        >
          {busy ? <ActivityIndicator color={palette.accentInk} /> : <Text style={styles.primaryText}>Post Shot</Text>}
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

/** The clip, playing its window, with Trim and Cover over it. */
function Editor({
  video,
  trim,
  onTrim,
  coverTime,
  onCover,
  tool,
  onTool,
  onBack,
  onNext,
  error,
  topInset,
  bottomInset,
}: {
  video: PickedVideo;
  trim: Trim;
  onTrim: (t: Trim) => void;
  coverTime: number | null;
  onCover: (t: number) => void;
  tool: Tool;
  onTool: (t: Tool) => void;
  onBack: () => void;
  onNext: () => void;
  error: string | null;
  topInset: number;
  bottomInset: number;
}) {
  const player = useVideoPlayer(video.uri, (p) => {
    p.loop = true;
    p.muted = false;
  });
  const duration = video.duration;

  // Trim plays the window on a loop, so the trim is something you watch;
  // Cover holds the chosen frame still, as the web's editor does.
  useEffect(() => {
    if (tool === "cover") {
      player.pause();
      seek(player, clampCoverTime(coverTime ?? trim.start, duration));
      return;
    }
    seek(player, trim.start);
    player.play();
    const timer = setInterval(() => {
      if (player.currentTime >= trim.end || player.currentTime < trim.start - 0.25) seek(player, trim.start);
    }, 200);
    return () => clearInterval(timer);
  }, [tool, trim.start, trim.end, coverTime, duration, player]);

  return (
    <View style={styles.full}>
      <VideoView player={player} style={styles.full} contentFit="contain" nativeControls={false} />
      <View style={[styles.topRow, { paddingTop: topInset + 8 }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Choose another clip" hitSlop={10} onPress={onBack} style={styles.round}>
          <X size={22} color={palette.foreground} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Next" onPress={onNext} style={[styles.primary, styles.next]}>
          <Text style={styles.primaryText}>Next</Text>
        </Pressable>
      </View>

      <View style={[styles.tools, { paddingBottom: bottomInset + 16 }]}>
        {error && <Text style={styles.composerError}>{error}</Text>}
        {tool === "trim" ? (
          <RangeBar duration={duration} trim={trim} onChange={onTrim} />
        ) : (
          <PointBar duration={duration} at={clampCoverTime(coverTime ?? trim.start, duration)} onChange={onCover} />
        )}
        <Text style={styles.readout}>
          {tool === "trim"
            ? `${fmtSecs(trim.start)} – ${fmtSecs(trim.end)} · ${fmtSecs(trim.end - trim.start)} of up to ${fmtSecs(MAX_SHOT_SECS)}`
            : `Cover at ${fmtSecs(clampCoverTime(coverTime ?? trim.start, duration))}`}
        </Text>
        <View style={styles.toolRow}>
          <ToolButton label="Trim" on={tool === "trim"} onPress={() => onTool("trim")} Icon={Scissors} />
          <ToolButton label="Cover" on={tool === "cover"} onPress={() => onTool("cover")} Icon={ImageIcon} />
        </View>
      </View>
    </View>
  );
}

function ToolButton({
  label,
  on,
  onPress,
  Icon,
}: {
  label: string;
  on: boolean;
  onPress: () => void;
  Icon: typeof Scissors;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.tool, on && styles.toolOn]}
    >
      <Icon size={18} color={palette.foreground} />
      <Text style={styles.toolText}>{label}</Text>
    </Pressable>
  );
}

/** Width of the bar, measured, so a drag in points becomes seconds. */
function useBarWidth(): [number, (e: LayoutChangeEvent) => void] {
  const [width, setWidth] = useState(0);
  return [width, (e) => setWidth(e.nativeEvent.layout.width)];
}

/** The values a drag reads, kept current after each render. */
type DragState = { trim: Trim; at: number; width: number; duration: number; from: Trim; fromAt: number };

function useDrag(values: { trim: Trim; at: number; width: number; duration: number }) {
  const ref = useRef<DragState>({ ...values, from: values.trim, fromAt: values.at });
  useEffect(() => {
    Object.assign(ref.current, values);
  });
  return ref;
}

/**
 * A PanResponder made once; its callbacks read the drag state when a drag
 * happens, never during render.
 */
function usePan(
  drag: { current: DragState },
  onMove: (state: DragState, dx: number) => void,
): ReturnType<typeof PanResponder.create> {
  const [pan] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        drag.current.from = drag.current.trim;
        drag.current.fromAt = drag.current.at;
      },
      onPanResponderMove: (_, g) => onMove(drag.current, g.dx),
    }),
  );
  return pan;
}

/** Two handles over the clip's length; the window between them plays. */
function RangeBar({ duration, trim, onChange }: { duration: number; trim: Trim; onChange: (t: Trim) => void }) {
  const [width, onLayout] = useBarWidth();
  const drag = useDrag({ trim, at: 0, width, duration });
  const start = usePan(drag, (d, dx) => {
    if (!d.width || !d.duration) return;
    onChange(clampTrim(d.from.start + (dx / d.width) * d.duration, d.from.end, d.duration, MAX_SHOT_SECS));
  });
  const end = usePan(drag, (d, dx) => {
    if (!d.width || !d.duration) return;
    onChange(clampTrim(d.from.start, d.from.end + (dx / d.width) * d.duration, d.duration, MAX_SHOT_SECS));
  });

  const left = duration ? (trim.start / duration) * width : 0;
  const right = duration ? (trim.end / duration) * width : width;
  return (
    <View style={styles.track} onLayout={onLayout} accessibilityLabel="Trim">
      <View style={[styles.window, { left, width: Math.max(0, right - left) }]} />
      <View
        {...start.panHandlers}
        accessibilityRole="adjustable"
        accessibilityLabel={`Start, ${fmtSecs(trim.start)}`}
        style={[styles.handle, { left: left - 12 }]}
      />
      <View
        {...end.panHandlers}
        accessibilityRole="adjustable"
        accessibilityLabel={`End, ${fmtSecs(trim.end)}`}
        style={[styles.handle, { left: right - 12 }]}
      />
    </View>
  );
}

/** One handle over the clip's length: the cover frame. */
function PointBar({ duration, at, onChange }: { duration: number; at: number; onChange: (t: number) => void }) {
  const [width, onLayout] = useBarWidth();
  const drag = useDrag({ trim: { start: 0, end: 0 }, at, width, duration });
  const pan = usePan(drag, (d, dx) => {
    if (!d.width || !d.duration) return;
    onChange(clampCoverTime(d.fromAt + (dx / d.width) * d.duration, d.duration));
  });
  const x = duration ? (at / duration) * width : 0;
  return (
    <View style={styles.track} onLayout={onLayout} accessibilityLabel="Cover">
      <View
        {...pan.panHandlers}
        accessibilityRole="adjustable"
        accessibilityLabel={`Cover, ${fmtSecs(at)}`}
        style={[styles.handle, styles.coverHandle, { left: x - 12 }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  full: { flex: 1, backgroundColor: "#000" },
  topRow: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
  },
  round: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  next: { marginTop: 0, paddingVertical: 8, paddingHorizontal: 18 },
  tools: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 20,
    paddingTop: 16,
    backgroundColor: "rgba(0,0,0,0.55)",
    gap: 10,
  },
  track: {
    height: 44,
    borderRadius: 10,
    backgroundColor: "rgba(255,255,255,0.10)",
    justifyContent: "center",
  },
  window: {
    position: "absolute",
    top: 0,
    bottom: 0,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: palette.accent,
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  handle: {
    position: "absolute",
    width: 24,
    top: -4,
    bottom: -4,
    borderRadius: 8,
    backgroundColor: palette.accent,
  },
  coverHandle: { backgroundColor: palette.foreground },
  readout: { color: palette.muted, fontSize: type.sm, fontFamily: family.normal, textAlign: "center" },
  toolRow: { flexDirection: "row", justifyContent: "center", gap: 12 },
  tool: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
  },
  toolOn: { backgroundColor: "rgba(255,255,255,0.10)" },
  toolText: { color: palette.foreground, fontSize: type.sm, fontFamily: family.medium },
  bar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingBottom: 8,
  },
  back: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  barTitle: { color: palette.foreground, fontSize: type.base, fontFamily: family.semibold },
  captionBody: { padding: 16, gap: 12 },
  captionRow: { flexDirection: "row", gap: 12 },
  coverBox: {
    width: 96,
    height: 160,
    borderRadius: 14,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.06)",
  },
  coverImage: { ...StyleSheet.absoluteFill },
  coverLabel: {
    position: "absolute",
    bottom: 6,
    color: palette.foreground,
    fontSize: type.xs,
    fontFamily: family.medium,
    backgroundColor: "rgba(0,0,0,0.5)",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    overflow: "hidden",
  },
  captionInput: {
    flex: 1,
    minHeight: 160,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.10)",
    backgroundColor: "rgba(255,255,255,0.04)",
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: palette.foreground,
    fontSize: type.sm,
    fontFamily: family.normal,
    textAlignVertical: "top",
  },
  count: { color: palette.muted, fontSize: type.xs, fontFamily: family.normal },
  section: { color: palette.foreground, fontSize: type.sm, fontFamily: family.semibold, marginTop: 8 },
  audienceRow: { gap: 8 },
  audience: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.10)",
  },
  audienceOn: { borderColor: "rgba(255,255,255,0.45)", backgroundColor: "rgba(255,255,255,0.06)" },
  audienceLabel: { color: palette.foreground, fontSize: type.sm, fontFamily: family.medium },
  audienceHint: { color: palette.muted, fontSize: type.xs, fontFamily: family.normal },
  composerError: { color: palette.danger, fontSize: type.sm, fontFamily: family.normal, textAlign: "center" },
  footer: { paddingHorizontal: 16, paddingTop: 8 },
  primary: {
    marginTop: 16,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: radius.pill,
    backgroundColor: palette.accent,
  },
  wide: { alignSelf: "stretch", marginTop: 0 },
  dim: { opacity: 0.6 },
  primaryText: { color: palette.accentInk, fontSize: type.base, fontFamily: family.semibold },
  secondary: { marginTop: 10, paddingVertical: 10, paddingHorizontal: 20 },
  secondaryText: { color: palette.muted, fontSize: type.base, fontFamily: family.medium },
  gap: { marginTop: 10, marginBottom: 6, textAlign: "center", paddingHorizontal: 24 },
});
