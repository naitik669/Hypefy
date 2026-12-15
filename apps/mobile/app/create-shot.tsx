import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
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
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Globe,
  Hash,
  ImageIcon,
  Play,
  Scissors,
  Users,
  Volume2,
  VolumeX,
  X,
} from "lucide-react-native";
import { acceptCaptionEdit, captionTagsOk, tagCounter, TAG_LIMIT_MESSAGE } from "@hypefy/core/caption-tags";
import { availableTopics } from "@hypefy/core/topic-suggest";
import {
  DEFAULT_SHOT_SETTINGS,
  hasCustomSettings,
  shotSettingsReady,
  type ShotSettings,
} from "@hypefy/core/shot-settings";
import { MAX_SHOT_SECS, clampTrim, defaultTrim, fmtSecs, type Trim } from "@hypefy/core/shot-trim";
import { clampCoverTime } from "@hypefy/core/cover-time";
import type { ShowAudience } from "@hypefy/core/show-audience";
import { tolerate } from "@hypefy/core/query";
import type { Session } from "@supabase/supabase-js";
import { supabase, supabaseAnonKey } from "@/supabase";
import type { Render } from "@/create/photo-prep";
import { loadTopics } from "@/create/topics";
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
 * A Shot from the phone: edit the clip, then its details page, then post.
 *
 * Two screens, drawn as the web draws them (15 Dec 2026):
 * - the edit stage is the web's ShotEditor: a black screen, back arrow,
 *   "Edit", a lime Next; the clip filling a 9:16 box; a rail of tool
 *   buttons on the right; the open tool in a panel underneath; the length
 *   rule as a red bar over the clip with Next held until it is met.
 * - the caption stage is the web's ShotPreview details page, layout A:
 *   "Details" with its two-step bar, the cover in portrait with Preview and
 *   Edit cover on it, the caption beside it, topic chips, then one card of
 *   Who can watch, Comments and More settings, and a grey Post Shot.
 *
 * Not ported yet, and so missing from the rail or the card rather than
 * drawn and dead: Text (the web runs its Show editor over the clip, which
 * the phone does not have), Add sound (the song search and its preview
 * player are web-only), and Schedule (it needs a date and time picker,
 * which the phone's build does not include).
 *
 * Forced by the platform:
 * - the trim and cover bars are drawn with a PanResponder rather than the
 *   web's filmstrip of decoded frames, because pulling dozens of frames out
 *   of a clip on a phone costs seconds before the editor can be touched.
 *   The handles, limits and readouts are the web's.
 * - Post Shot waits here while the clip uploads. The web hands it to a
 *   background uploader that lives in its page shell; the phone has none,
 *   and a clip upload started from a screen that has gone would have
 *   nothing left to report its failure to.
 * - the back arrow on the edit stage goes back a screen, which is the
 *   Create screen when it handed the clip over, as the web's goes back to
 *   its camera.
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

/** Silences or unsilences the player, for the same reason as seek. */
function mute(player: VideoPlayer, on: boolean): void {
  player.muted = on;
}

type Stage =
  | { kind: "picking" }
  | { kind: "edit"; video: PickedVideo }
  | { kind: "caption"; video: PickedVideo }
  | { kind: "posting"; video: PickedVideo };

/** The web editor's Tool: nothing open until a rail button is pressed. */
type Tool = "trim" | "cover" | null;

/** The web's caption cap (the textarea's maxLength). */
const MAX_CAPTION = 280;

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
  const [tool, setTool] = useState<Tool>(null);
  const [caption, setCaption] = useState("");
  const [tagRefused, setTagRefused] = useState(false);
  const [audience, setAudience] = useState<ShowAudience>("everyone");
  const [closeComments, setCloseComments] = useState(false);
  const [settings, setSettings] = useState<ShotSettings>(DEFAULT_SHOT_SETTINGS);
  /** More settings, shown only once the database has the columns (0231). */
  const [settingsReady, setSettingsReady] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [topics, setTopics] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(handedProblem);

  // The topic chips and whether More settings can be offered, read once.
  useEffect(() => {
    let live = true;
    void (async () => {
      const ready = await shotSettingsReady(supabase as never);
      if (live) setSettingsReady(ready);
      const who: { data: { user: { id: string } | null }; error: unknown } = await supabase.auth.getUser();
      const uid = tolerate(who, "shot composer user").user?.id;
      if (!uid) return;
      const offered = await loadTopics(supabase as never, uid).catch(() => [] as string[]);
      if (live) setTopics(offered);
    })();
    return () => {
      live = false;
    };
  }, []);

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
      setTagRefused(refused);
      return text;
    });
  }, []);

  const offered = useMemo(() => availableTopics(topics, caption), [topics, caption]);

  const post = useCallback(async () => {
    if (stage.kind !== "caption") return;
    const video = stage.video;
    // The box already refuses a 7th tag; this covers one that got past it.
    if (!captionTagsOk(caption)) {
      setTagRefused(true);
      return;
    }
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
        commentsOff: closeComments,
        // Only once the columns exist; before that these are the defaults.
        settings: settingsReady ? settings : null,
      });
      if ("error" in result) {
        setError(result.error);
        // Back to the caption with the clip and every choice kept.
        setStage({ kind: "caption", video });
        return;
      }
      if (result.notice) Alert.alert(result.notice);
      // The Shots tab, where it will be. `replace`: going back to a
      // composer holding a posted clip is a way to post it twice.
      router.replace("/shots");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not post that Shot.");
      setStage({ kind: "caption", video });
    }
  }, [stage, coverTime, caption, trim, audience, closeComments, settingsReady, settings]);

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
        onBack={() => router.back()}
        onNext={async () => {
          const problem = trimProblem(trim);
          if (problem) {
            setError(problem);
            return;
          }
          setError(null);
          setTool(null);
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
  const video = stage.video;
  const backToEdit = () => setStage({ kind: "edit", video });
  return (
    <KeyboardAvoidingView style={base.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView
        contentContainerStyle={[
          styles.details,
          { paddingTop: Math.max(8, insets.top), paddingBottom: Math.max(12, insets.bottom) },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.detailsHead}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to edit"
            disabled={busy}
            onPress={backToEdit}
            style={styles.detailsBack}
          >
            <ChevronLeft size={24} strokeWidth={2.4} color="#fff" />
          </Pressable>
          <Text style={styles.detailsTitle}>Details</Text>
        </View>
        <View style={styles.steps}>
          <View style={[styles.step, styles.stepDone]} />
          <View style={styles.step} />
        </View>

        <View style={styles.coverRow}>
          <View style={styles.cover}>
            {cover && <Image source={{ uri: cover }} style={styles.coverImage} accessibilityLabel="Your Shot's cover" />}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Preview"
              onPress={() => setPreviewing(true)}
              style={styles.previewPill}
            >
              <Play size={11} color="#fff" fill="#fff" />
              <Text style={styles.pillText}>Preview</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Edit cover"
              disabled={busy}
              onPress={() => {
                setTool("cover");
                backToEdit();
              }}
              style={styles.editCoverPill}
            >
              <ImageIcon size={11} color="#000" />
              <Text style={[styles.pillText, styles.pillInk]}>Edit cover</Text>
            </Pressable>
          </View>
          <View style={styles.captionColumn}>
            <Text style={styles.captionLabel}>Caption</Text>
            <TextInput
              value={caption}
              onChangeText={onCaption}
              placeholder="Say something… #hashtags @mentions"
              placeholderTextColor="rgba(255,255,255,0.4)"
              multiline
              maxLength={MAX_CAPTION}
              editable={!busy}
              style={styles.captionInput}
              accessibilityLabel="Caption"
            />
            <View style={styles.counterRow}>
              <Text style={styles.counter}>{tagCounter(caption)}</Text>
              <Text style={styles.counter}>
                {caption.length}/{MAX_CAPTION}
              </Text>
            </View>
            {(tagRefused || !captionTagsOk(caption)) && <Text style={styles.tagLimit}>{TAG_LIMIT_MESSAGE}</Text>}
          </View>
        </View>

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
                    if (next.length <= MAX_CAPTION) onCaption(next);
                  }}
                  style={styles.topicChip}
                >
                  <Text style={styles.topicChipText}>#{t}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}

        <View style={styles.card}>
          {/* Who it goes to. The rule itself is in the shots select policy. */}
          <View style={[styles.cardRow, styles.cardRule, styles.roomRow]}>
            <Text style={styles.cardLabel}>Who can watch</Text>
            <View style={styles.rooms} accessibilityLabel="Who can see this Shot">
              <RoomButton label="Everyone" on={audience === "everyone"} disabled={busy} onPress={() => setAudience("everyone")} Icon={Globe} />
              <RoomButton label="Hype buddies" on={audience === "hypers"} disabled={busy} onPress={() => setAudience("hypers")} Icon={Users} />
            </View>
          </View>
          <Pressable
            accessibilityRole="switch"
            accessibilityLabel="Comments"
            accessibilityState={{ checked: !closeComments, disabled: busy }}
            disabled={busy}
            onPress={() => setCloseComments((v) => !v)}
            style={[styles.cardRow, settingsReady && styles.cardRule]}
          >
            <Text style={styles.cardLabel}>Comments</Text>
            <SwitchTrack on={!closeComments} />
          </Pressable>
          {settingsReady && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="More settings"
              disabled={busy}
              onPress={() => setMoreOpen(true)}
              style={styles.cardRow}
            >
              <Text style={styles.cardLabel}>More settings</Text>
              <View style={styles.cardValue}>
                <Text style={styles.cardValueText}>
                  {hasCustomSettings(settings) ? "Changed" : "Hype count, shares, rehypes"}
                </Text>
                <ChevronRight size={14} color="rgba(255,255,255,0.5)" />
              </View>
            </Pressable>
          )}
        </View>

        {error && <Text style={styles.postError}>{error}</Text>}

        <View style={styles.postRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to edit"
            disabled={busy}
            onPress={backToEdit}
            style={styles.backSquare}
          >
            <ChevronLeft size={20} color="#fff" />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Post Shot"
            accessibilityState={{ busy, disabled: busy }}
            disabled={busy}
            onPress={() => void post()}
            style={[styles.postButton, busy && styles.dim]}
          >
            <Text style={styles.postText}>{busy ? "Posting…" : "Post Shot"}</Text>
          </Pressable>
        </View>
      </ScrollView>

      <Modal visible={moreOpen} transparent animationType="slide" onRequestClose={() => setMoreOpen(false)}>
        <Pressable accessibilityLabel="Close" style={styles.veil} onPress={() => setMoreOpen(false)} />
        <View style={[styles.sheet, { paddingBottom: Math.max(16, insets.bottom) }]} accessibilityLabel="More settings">
          <View style={styles.grabber} />
          <Text style={styles.sheetTitle}>More settings</Text>
          <Text style={styles.sheetSub}>You still see your own counts.</Text>
          <SettingRow
            label="Hide hype count"
            on={settings.hideHypeCount}
            onToggle={() => setSettings((s) => ({ ...s, hideHypeCount: !s.hideHypeCount }))}
          />
          <SettingRow
            label="Hide share count"
            on={settings.hideShareCount}
            onToggle={() => setSettings((s) => ({ ...s, hideShareCount: !s.hideShareCount }))}
          />
          <SettingRow
            label="Allow rehypes"
            on={settings.allowRehype}
            onToggle={() => setSettings((s) => ({ ...s, allowRehype: !s.allowRehype }))}
            last
          />
          <Pressable accessibilityRole="button" onPress={() => setMoreOpen(false)} style={styles.sheetDone}>
            <Text style={styles.sheetDoneText}>Done</Text>
          </Pressable>
        </View>
      </Modal>

      {previewing && (
        <PreviewPlayer video={video} trim={trim} topInset={insets.top} onClose={() => setPreviewing(false)} />
      )}
    </KeyboardAvoidingView>
  );
}

/** The web's SwitchTrack: lime with the knob right when on. */
function SwitchTrack({ on }: { on: boolean }) {
  return (
    <View style={[styles.switchTrack, on && styles.trackOn]}>
      <View style={[styles.knob, { left: on ? 22 : 2 }]} />
    </View>
  );
}

/** One half of the web's two-way Who can watch switch, white when chosen. */
function RoomButton({
  label,
  on,
  disabled,
  onPress,
  Icon,
}: {
  label: string;
  on: boolean;
  disabled: boolean;
  onPress: () => void;
  Icon: typeof Globe;
}) {
  const ink = on ? "#000" : "rgba(255,255,255,0.7)";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: on, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.room, on && styles.roomOn]}
    >
      <Icon size={12} color={ink} />
      <Text style={[styles.roomText, { color: ink }]}>{label}</Text>
    </Pressable>
  );
}

/** One row of More settings: the words, then a switch. */
function SettingRow({ label, on, onToggle, last }: { label: string; on: boolean; onToggle: () => void; last?: boolean }) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: on }}
      onPress={onToggle}
      style={[styles.settingRow, !last && styles.cardRule]}
    >
      <Text style={styles.cardLabel}>{label}</Text>
      <SwitchTrack on={on} />
    </Pressable>
  );
}

/**
 * The Shot as the feed will play it: the trimmed window on a loop, whole
 * screen, with a close and a sound switch, as the web's Preview opens it.
 * It opens heard, as the web's does since 8 Dec.
 */
function PreviewPlayer({
  video,
  trim,
  topInset,
  onClose,
}: {
  video: PickedVideo;
  trim: Trim;
  topInset: number;
  onClose: () => void;
}) {
  const [muted, setMuted] = useState(false);
  const player = useVideoPlayer(video.uri, (p) => {
    p.loop = true;
    p.muted = false;
  });
  useEffect(() => {
    mute(player, muted);
  }, [muted, player]);
  useEffect(() => {
    seek(player, trim.start);
    player.play();
    const timer = setInterval(() => {
      if (player.currentTime >= trim.end || player.currentTime < trim.start - 0.25) seek(player, trim.start);
    }, 200);
    return () => clearInterval(timer);
  }, [trim.start, trim.end, player]);
  return (
    <Modal visible animationType="fade" onRequestClose={onClose}>
      <View style={styles.full}>
        <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} />
        <View style={[styles.previewTop, { paddingTop: Math.max(16, topInset) }]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close preview" onPress={onClose} style={styles.round}>
            <X size={20} color="#fff" />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={muted ? "Turn sound on" : "Turn sound off"}
            accessibilityState={{ selected: !muted }}
            onPress={() => setMuted((m) => !m)}
            style={styles.round}
          >
            {muted ? <VolumeX size={18} color="#fff" /> : <Volume2 size={18} color="#fff" />}
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

/** The clip in its 9:16 box, the tool rail beside it, the open tool under it. */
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
  const selected = trim.end - trim.start;
  // The web's rule, live: the red bar shows and Next holds while it fails.
  const blocked = trimProblem(trim);
  const [area, setArea] = useState({ width: 0, height: 0 });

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

  /*
   * The web's `aspect-[9/16] max-h-full w-full`: full width, as tall as
   * 9:16 makes it, cut off by the space there is. Measured, because RN's
   * aspectRatio does not give way to a maxHeight the way CSS's does.
   */
  const box = { width: area.width, height: Math.min((area.width * 16) / 9, area.height) };
  const toggle = (t: Exclude<Tool, null>) => onTool(tool === t ? null : t);

  return (
    <View style={styles.full}>
      <View style={[styles.topRow, { paddingTop: Math.max(12, topInset) }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={styles.round}>
          <ArrowLeft size={20} color="#fff" />
        </Pressable>
        <Text style={styles.editTitle}>Edit</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Next"
          accessibilityState={{ disabled: blocked !== null }}
          disabled={blocked !== null}
          onPress={onNext}
          style={[styles.next, blocked !== null && styles.nextOff]}
        >
          <Text style={styles.nextText}>Next</Text>
        </Pressable>
      </View>

      <View
        style={styles.stage}
        onLayout={(e) => setArea({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
      >
        <View style={[styles.clipBox, box]}>
          <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} />
        </View>

        {/* One button per thing you can change, a rail so the clip keeps the screen. */}
        <View style={styles.rail}>
          <ToolButton
            label="Trim"
            caption={duration > 0 ? fmtSecs(selected) : undefined}
            on={tool === "trim"}
            onPress={() => toggle("trim")}
            Icon={Scissors}
          />
          <ToolButton label="Cover" on={tool === "cover"} onPress={() => toggle("cover")} Icon={ImageIcon} />
        </View>

        {(blocked ?? error) && <Text style={styles.blocked}>{blocked ?? error}</Text>}
      </View>

      {tool && (
        <View style={[styles.panel, { paddingBottom: Math.max(12, bottomInset) }]}>
          <View style={styles.panelHead}>
            <Text style={styles.panelLabel}>{tool === "trim" ? "TRIM" : "COVER"}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Done" hitSlop={10} onPress={() => onTool(null)}>
              <Text style={styles.panelDone}>Done</Text>
            </Pressable>
          </View>
          {tool === "trim" ? (
            <RangeBar duration={duration} trim={trim} onChange={onTrim} />
          ) : (
            <PointBar duration={duration} at={clampCoverTime(coverTime ?? trim.start, duration)} onChange={onCover} />
          )}
          <Text style={styles.readout}>
            {tool === "trim"
              ? `${fmtSecs(trim.start)} – ${fmtSecs(trim.end)} · ${fmtSecs(selected)} of up to ${fmtSecs(MAX_SHOT_SECS)}`
              : `Cover at ${fmtSecs(clampCoverTime(coverTime ?? trim.start, duration))}`}
          </Text>
        </View>
      )}
      {!tool && <View style={{ height: bottomInset }} />}
    </View>
  );
}

/** The web's ToolButton: a 44 rounded tile, lime when on, a 10px label under it. */
function ToolButton({
  label,
  caption,
  on,
  onPress,
  Icon,
}: {
  label: string;
  caption?: string;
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
      style={styles.tool}
    >
      <View style={[styles.toolTile, on && styles.toolTileOn]}>
        <Icon size={19} color={on ? palette.accentInk : "#fff"} />
      </View>
      <Text style={styles.toolText}>{caption ?? label}</Text>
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

const WHITE_10 = "rgba(255,255,255,0.10)";
const RULE = "rgba(255,255,255,0.07)";

const styles = StyleSheet.create({
  full: { flex: 1, backgroundColor: "#000" },

  // The edit stage (ShotEditor).
  topRow: {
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
  editTitle: { color: "#fff", fontSize: type.sm, fontFamily: family.bold },
  // rounded-pill bg-accent px-5 py-2 text-sm font-bold, disabled:opacity-40
  next: { borderRadius: radius.pill, backgroundColor: palette.accent, paddingHorizontal: 20, paddingVertical: 8 },
  nextOff: { opacity: 0.4 },
  nextText: { color: palette.accentInk, fontSize: type.sm, fontFamily: family.bold },
  stage: { flex: 1, alignItems: "center", justifyContent: "center" },
  clipBox: { overflow: "hidden" },
  rail: { position: "absolute", right: 12, top: 16, gap: 12 },
  tool: { alignItems: "center", gap: 4 },
  toolTile: {
    width: 44,
    height: 44,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  toolTileOn: { backgroundColor: palette.accent },
  toolText: {
    color: "#fff",
    fontSize: type.tiny,
    fontFamily: family.bold,
    textShadowColor: "rgba(0,0,0,0.5)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  // bg-danger/90 rounded-xl px-3 py-2 text-xs font-semibold, over the clip.
  blocked: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 12,
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: "rgba(255,69,69,0.9)",
    paddingHorizontal: 12,
    paddingVertical: 8,
    color: "#fff",
    fontSize: type.xs,
    fontFamily: family.semibold,
    textAlign: "center",
  },
  panel: {
    borderTopWidth: 1,
    borderTopColor: WHITE_10,
    backgroundColor: palette.elevated,
    paddingHorizontal: 16,
    paddingTop: 12,
    gap: 10,
  },
  panelHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  // text-[11px] font-bold uppercase tracking-wider text-muted
  panelLabel: { color: palette.muted, fontSize: 11, fontFamily: family.bold, letterSpacing: 0.55 },
  panelDone: { color: palette.accent, fontSize: 11, fontFamily: family.bold },
  track: {
    height: 44,
    borderRadius: 10,
    backgroundColor: WHITE_10,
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
  readout: { color: palette.muted, fontSize: type.xs, fontFamily: family.normal, textAlign: "center" },

  // The details page (ShotPreview, layout A).
  details: { flexGrow: 1 },
  detailsHead: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingBottom: 8 },
  detailsBack: { width: 44, height: 44, marginLeft: -8, alignItems: "center", justifyContent: "center" },
  detailsTitle: { color: "#fff", fontSize: type.lg, fontFamily: family.extrabold },
  steps: { flexDirection: "row", gap: 6, paddingHorizontal: 16, paddingBottom: 16 },
  step: { flex: 1, height: 3, borderRadius: 999, backgroundColor: palette.accent },
  stepDone: { opacity: 0.4 },
  coverRow: { flexDirection: "row", gap: 12, paddingHorizontal: 16 },
  // w-[120px] aspect-[9/16] rounded-2xl bg-neutral-900
  cover: { width: 120, aspectRatio: 9 / 16, borderRadius: 16, overflow: "hidden", backgroundColor: "#171717" },
  coverImage: { ...StyleSheet.absoluteFill },
  previewPill: {
    position: "absolute",
    right: 6,
    top: 6,
    height: 28,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 999,
    backgroundColor: "rgba(0,0,0,0.6)",
    paddingLeft: 8,
    paddingRight: 10,
  },
  editCoverPill: {
    position: "absolute",
    left: 6,
    bottom: 6,
    height: 28,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.9)",
    paddingLeft: 8,
    paddingRight: 10,
  },
  pillText: { color: "#fff", fontSize: 11, fontFamily: family.bold },
  pillInk: { color: "#000" },
  captionColumn: { flex: 1, minWidth: 0, gap: 6 },
  captionLabel: { color: "rgba(255,255,255,0.7)", fontSize: type.xs, fontFamily: family.bold },
  captionInput: {
    flex: 1,
    minHeight: 150,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: WHITE_10,
    backgroundColor: "rgba(255,255,255,0.04)",
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: "#fff",
    fontSize: type.sm,
    fontFamily: family.normal,
    textAlignVertical: "top",
  },
  counterRow: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  counter: { color: "rgba(255,255,255,0.45)", fontSize: 11, fontFamily: family.normal },
  tagLimit: { color: palette.danger, fontSize: 11, fontFamily: family.semibold },
  topics: { paddingHorizontal: 16, paddingTop: 12 },
  topicsLabelRow: { flexDirection: "row", alignItems: "center", gap: 4, marginBottom: 6 },
  topicsLabel: { color: palette.faint, fontFamily: family.semibold, fontSize: 11, letterSpacing: 0.55 },
  topicChips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  topicChip: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  topicChipText: { color: palette.muted, fontFamily: family.medium, fontSize: type.xs },
  // mx-4 mt-3 rounded-2xl border border-white/10 bg-white/[0.03]
  card: {
    marginHorizontal: 16,
    marginTop: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: WHITE_10,
    backgroundColor: "rgba(255,255,255,0.03)",
  },
  cardRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  roomRow: { paddingVertical: 10 },
  cardRule: { borderBottomWidth: 1, borderBottomColor: RULE },
  cardLabel: { color: "#fff", fontSize: type.sm, fontFamily: family.semibold },
  cardValue: { flexDirection: "row", alignItems: "center", gap: 4 },
  cardValueText: { color: "rgba(255,255,255,0.5)", fontSize: type.xs, fontFamily: family.normal },
  rooms: { flexDirection: "row", borderRadius: 999, backgroundColor: "rgba(255,255,255,0.08)", padding: 3 },
  room: { height: 32, flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, paddingHorizontal: 10 },
  roomOn: { backgroundColor: "#fff" },
  roomText: { fontSize: type.xs, fontFamily: family.bold },
  // h-6 w-11 track, h-5 w-5 knob at left-0.5 / left-[22px].
  switchTrack: {
    width: 44,
    height: 24,
    borderRadius: 12,
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.border,
  },
  knob: { position: "absolute", top: 1, width: 20, height: 20, borderRadius: 10, backgroundColor: "#fff" },
  trackOn: { backgroundColor: palette.accent, borderColor: palette.accent },
  postError: {
    marginHorizontal: 16,
    marginTop: 12,
    borderRadius: 8,
    backgroundColor: "rgba(255,69,69,0.15)",
    paddingHorizontal: 12,
    paddingVertical: 8,
    color: palette.danger,
    fontSize: type.xs,
    fontFamily: family.normal,
  },
  postRow: { marginTop: "auto", flexDirection: "row", gap: 10, paddingHorizontal: 16, paddingTop: 16 },
  backSquare: {
    width: 52,
    height: 52,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: WHITE_10,
    backgroundColor: "rgba(255,255,255,0.04)",
    alignItems: "center",
    justifyContent: "center",
  },
  // Grey with no arrow, asked for 4 Dec: bg-white/[0.14] text-base font-extrabold.
  postButton: {
    flex: 1,
    height: 52,
    borderRadius: 16,
    backgroundColor: "rgba(255,255,255,0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  postText: { color: "#fff", fontSize: type.base, fontFamily: family.extrabold },
  dim: { opacity: 0.5 },

  // More settings sheet.
  veil: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)" },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    backgroundColor: palette.elevated,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  grabber: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.2)", marginBottom: 12 },
  sheetTitle: { color: "#fff", fontSize: type.base, fontFamily: family.extrabold, marginBottom: 4 },
  sheetSub: { color: "rgba(255,255,255,0.5)", fontSize: type.xs, fontFamily: family.normal, marginBottom: 12 },
  settingRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 14 },
  sheetDone: {
    marginTop: 12,
    height: 48,
    borderRadius: 16,
    backgroundColor: "rgba(255,255,255,0.08)",
    alignItems: "center",
    justifyContent: "center",
  },
  sheetDoneText: { color: "#fff", fontSize: type.sm, fontFamily: family.bold },

  // Preview.
  previewTop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
  },

  // The picking stage.
  primary: {
    marginTop: 16,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: radius.pill,
    backgroundColor: palette.accent,
  },
  primaryText: { color: palette.accentInk, fontSize: type.base, fontFamily: family.semibold },
  secondary: { marginTop: 10, paddingVertical: 10, paddingHorizontal: 20 },
  secondaryText: { color: palette.muted, fontSize: type.base, fontFamily: family.medium },
  gap: { marginTop: 10, marginBottom: 6, textAlign: "center", paddingHorizontal: 24 },
});
