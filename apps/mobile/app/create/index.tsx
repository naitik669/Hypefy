import { useCallback, useEffect, useRef, useState } from "react";
import { Linking, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { CameraView, useCameraPermissions, useMicrophonePermissions, type CameraType } from "expo-camera";
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import { AlertCircle, Camera, Images, Music, RefreshCw, Sparkles, Timer, Video, X, Zap, ZapOff } from "lucide-react-native";
import type { Track } from "@hypefy/core/track";
import { TrackPicker } from "@/music/TrackPicker";
import { MAX_SHOT_MB } from "@hypefy/core/poster-frames";
import { MAX_SHOT_SECS } from "@hypefy/core/shot-trim";
import { DURATIONS, fromAsset, nextDuration, soundFromParam, soundToParam, toParams, type Duration, type Handoff } from "@/create/handoff";
import { family, palette, type } from "@/theme";

/**
 * The creator: the web's CreateScreen (src/components/create/CreateScreen.tsx),
 * the screen the bar's (+) opens.
 *
 * It opens on Shot with nothing recording, a dashed "Choose a video" card
 * where the viewfinder would be; Record asks for the camera. Show opens on
 * its camera. Post goes to the photo composer (/create/post), as the web's
 * Post tab goes to /create/post. Live says it is not built, as on the web.
 *
 * What is picked or recorded is handed to the editor that finishes it
 * (create-shot, create-show) as route params (create/handoff.ts). The web
 * swaps to its editor in place; on the phone those editors are routes.
 *
 * The chrome is design CM2 (17 Dec 2026), on both: close and the flash at
 * the top, one tool column on the left, an 84px white shutter, and a black
 * foot with the gallery, the modes in capitals with a lime line under the
 * one you are on, and flip.
 *
 * The sound button (18 Dec 2026) is in the column on Shot, as on the web:
 * the song travels on to the Shot editor as a route param (handoff.ts).
 *
 * **Not here yet, each a platform gap and not a design choice:**
 *  - **The sound button on Show.** The phone's Show editor adds a song as
 *    a sticker of its own ("Add music"), and takes no song handed to it.
 *  - **Show's Text, Album and Filters** in that column. The phone's Show
 *    editor takes one photo or clip only, and has no live filters.
 *  - **Drafts.** The web keeps them in the browser's storage; the phone keeps none.
 *
 * **Recording is unverified on a device.** expo-camera records with the
 * microphone permission the 1.3.0 build declares; nothing here has been
 * run on a phone yet.
 */

type Mode = "shot" | "show";
type Source = "pick" | "camera";
type Note = "live" | "effects" | null;

/** The web's MODES, in its order. */
const MODES: { id: Mode | "post" | "live"; label: string }[] = [
  { id: "post", label: "Post" },
  { id: "shot", label: "Shot" },
  { id: "show", label: "Show" },
  { id: "live", label: "Live" },
];

/** The web's NOTE_MS: how long "In development" stays up. */
const NOTE_MS = 2600;

/** The web's PEEL: no plate behind a control, a shadow to keep it readable. */
const PEEL = {
  textShadowColor: "rgba(0, 0, 0, 0.6)",
  textShadowOffset: { width: 0, height: 1 },
  textShadowRadius: 3,
} as const;

export default function Create() {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  /*
   * ?mode=show&collab=<id>: arriving from an Add yours (the web's
   * /create?mode=show&collab=). Show mode, on its camera, and the collab
   * goes on to the Show editor so the answer lands in the shared Show.
   */
  const params = useLocalSearchParams<{ mode?: string; collab?: string; sound?: string }>();
  const [collab] = useState(() => (typeof params.collab === "string" ? params.collab : ""));
  const [mode, setMode] = useState<Mode>(() => (params.mode === "show" ? "show" : "shot"));
  const [source, setSource] = useState<Source>(() => (params.mode === "show" ? "camera" : "pick"));
  const [facing, setFacing] = useState<CameraType>("back");
  const [torch, setTorch] = useState(false);
  const [maxSeconds, setMaxSeconds] = useState<Duration>(DURATIONS[0]);
  // Arriving from the + button's Live (its hold menu), the note says Live
  // is not built yet, as tapping Live here does.
  const [note, setNote] = useState<Note>(() => (params.mode === "live" ? "live" : null));
  const [pickError, setPickError] = useState<string | null>(null);
  /** ?sound=: "Use this sound" on a sound's page or in the Library (sounds/page.ts). */
  const [track, setTrack] = useState<Track | null>(() => soundFromParam(params.sound));
  const [songsOpen, setSongsOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [recording, setRecording] = useState(false);
  const [progress, setProgress] = useState(0);
  const [camPermission, requestCam] = useCameraPermissions();
  const [micPermission, requestMic] = useMicrophonePermissions();
  const camera = useRef<CameraView>(null);
  const noteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** Show lands on its camera; Shot asks first (the web's `wantsCamera`). */
  const wantsCamera = source === "camera";
  const camDenied = wantsCamera && camPermission !== null && !camPermission.granted;

  // Asked for on the screen, when the camera is wanted, never at launch.
  useEffect(() => {
    if (wantsCamera && camPermission && !camPermission.granted && camPermission.canAskAgain) void requestCam();
  }, [wantsCamera, camPermission, requestCam]);

  useEffect(() => {
    if (params.mode === "live") noteTimer.current = setTimeout(() => setNote(null), NOTE_MS);
    return () => {
      if (noteTimer.current) clearTimeout(noteTimer.current);
    };
  }, [params.mode]);

  function sayUnderConstruction(which: "live" | "effects") {
    setNote(which);
    if (noteTimer.current) clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => setNote(null), NOTE_MS);
  }

  /** On to the editor that finishes it. */
  const handOn = useCallback(
    (h: Handoff) => {
      if (mode === "show") {
        router.push({ pathname: "/create-show", params: { ...toParams(h), ...(collab ? { collab } : {}) } });
        return;
      }
      router.push({ pathname: "/create-shot", params: { ...toParams(h), ...(track ? { sound: soundToParam(track) } : {}) } });
    },
    [mode, collab, track],
  );

  /** The gallery: a video for a Shot, a photo or video for a Show (the web's `accept`). */
  const pick = useCallback(async () => {
    setPickError(null);
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: mode === "show" ? ["images", "videos"] : ["videos"],
      allowsMultipleSelection: false,
      quality: 1,
    });
    const asset = result.canceled ? null : result.assets[0];
    if (asset) handOn(fromAsset(asset));
  }, [mode, handOn]);

  /** The shutter: a photo for a Show, start or stop a recording for a Shot. */
  const onShutter = useCallback(async () => {
    const cam = camera.current;
    if (!cam || !ready) return;
    setPickError(null);
    if (mode === "show") {
      const photo = await cam.takePictureAsync({ quality: 0.9 });
      if (!photo) {
        setPickError("The camera did not return a photo. Try again.");
        return;
      }
      handOn({ uri: photo.uri, mime: "image/jpeg", size: null, duration: 0, isVideo: false, width: photo.width, height: photo.height });
      return;
    }
    if (recording) {
      cam.stopRecording();
      return;
    }
    if (!micPermission?.granted) {
      const asked = await requestMic();
      if (!asked.granted) {
        setPickError("Microphone access denied. Allow it in your phone's settings to record with sound.");
        return;
      }
    }
    const started = Date.now();
    setRecording(true);
    setProgress(0);
    try {
      const clip = await cam.recordAsync({ maxDuration: maxSeconds });
      // The recorder says where the file is, not how long it is, so the
      // clock does: to within the moment it took the recorder to start.
      const secs = Math.min(maxSeconds, (Date.now() - started) / 1000);
      if (clip?.uri) handOn({ uri: clip.uri, mime: "video/mp4", size: null, duration: secs, isVideo: true, width: 0, height: 0 });
    } catch (e) {
      setPickError(e instanceof Error ? e.message : "Could not record. Try again.");
    } finally {
      setRecording(false);
      setProgress(0);
    }
  }, [ready, mode, recording, micPermission, requestMic, maxSeconds, handOn]);

  // The ring that fills as the length cap is used up.
  useEffect(() => {
    if (!recording) return;
    const started = Date.now();
    const timer = setInterval(() => setProgress(Math.min(1, (Date.now() - started) / (maxSeconds * 1000))), 100);
    return () => clearInterval(timer);
  }, [recording, maxSeconds]);

  /** The viewfinder, framed at 9:16 as the web's is: the shape that is recorded. */
  const frameH = Math.min(height, (width * 16) / 9);

  return (
    <View style={styles.screen}>
      {wantsCamera ? (
        <View style={styles.fillCentre}>
          <View style={{ width, height: frameH, overflow: "hidden" }}>
            {camPermission?.granted && (
              <CameraView
                ref={camera}
                style={StyleSheet.absoluteFill}
                facing={facing}
                mode={mode === "show" ? "picture" : "video"}
                enableTorch={torch && facing === "back"}
                onCameraReady={() => setReady(true)}
                onMountError={(e) => setPickError(e.message)}
              />
            )}
          </View>
        </View>
      ) : (
        // The web's bg-gradient-to-b from-elevated to-black.
        <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" preserveAspectRatio="none">
          <Defs>
            <LinearGradient id="pickBg" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={palette.elevated} />
              <Stop offset="1" stopColor="#000000" />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="100%" height="100%" fill="url(#pickBg)" />
        </Svg>
      )}

      {/* Choose a clip, where the viewfinder would be. */}
      {!wantsCamera && (
        <View style={styles.pickLayer} pointerEvents="box-none">
          <Pressable
            accessibilityRole="button"
            onPress={() => void pick()}
            style={({ pressed }) => [styles.pickCard, pressed && styles.pickCardPressed]}
          >
            <View style={styles.pickIcon}>
              <Video size={26} color="#ffffff" />
            </View>
            <Text style={styles.pickTitle}>{mode === "show" ? "Choose a photo or video" : "Choose a video"}</Text>
            <Text style={styles.pickHint}>
              {mode === "show"
                ? "From your gallery"
                : `MP4 · WebM · MOV · up to ${MAX_SHOT_MB}MB · trimmed to ${MAX_SHOT_SECS}s`}
            </Text>
          </Pressable>
        </View>
      )}

      {camDenied && (
        <View style={styles.camError}>
          <AlertCircle size={40} color={palette.danger} />
          <Text style={styles.camErrorText}>
            Camera access denied. Allow it in your phone’s settings, then retry.
          </Text>
          <View style={styles.camErrorRow}>
            <Pressable
              accessibilityRole="button"
              onPress={() => void (camPermission?.canAskAgain ? requestCam() : Linking.openSettings())}
              style={styles.retry}
            >
              <Text style={styles.retryText}>Retry</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => void pick()} style={styles.useGallery}>
              <Text style={styles.useGalleryText}>Use your gallery</Text>
            </Pressable>
          </View>
        </View>
      )}

      {/* ── Top bar (design CM2, 17 Dec 2026): close, the flash, and a
          spacer where the design's settings gear sits, as on the web. ── */}
      <View style={[styles.top, { paddingTop: Math.max(16, insets.top) }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={wantsCamera && mode !== "show" ? "Close the camera" : "Close"}
          disabled={recording}
          // A Shot's camera steps back to choosing a clip; anything else leaves.
          onPress={() => {
            setTorch(false);
            if (wantsCamera && mode !== "show") setSource("pick");
            else router.back();
          }}
          style={({ pressed }) => [styles.topButton, recording && styles.dim, pressed && styles.pressed]}
        >
          <X size={28} strokeWidth={2.6} color="#ffffff" />
        </Pressable>
        {/*
          The flash, as the camera's torch. The web shows it only where the
          browser says the camera has one; expo-camera has no such question,
          so the phone shows it for the back camera, which on a phone is the
          one with the light, and not for the front.
        */}
        {wantsCamera && !camDenied && facing === "back" ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={torch ? "Flash on" : "Flash off"}
            accessibilityState={{ selected: torch }}
            onPress={() => setTorch((t) => !t)}
            style={({ pressed }) => [styles.topButton, pressed && styles.pressed]}
          >
            {torch ? (
              <Zap size={26} strokeWidth={2.2} color={palette.accent} />
            ) : (
              <ZapOff size={26} strokeWidth={2.2} color="#ffffff" />
            )}
          </Pressable>
        ) : (
          <View style={styles.topButton} />
        )}
        <View style={styles.topButton} />
      </View>

      {/* ── Left tools: one column (design CM2). The web's Show tools (Text,
          Album, Filters) and its sound button are not on the phone; see the
          header. ── */}
      {mode === "shot" && (
        <View style={styles.leftTools}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={track ? `Sound: ${track.title}` : "Add sound"}
            disabled={recording}
            onPress={() => setSongsOpen(true)}
            style={({ pressed }) => [styles.soundButton, recording && styles.dim, pressed && styles.pressed]}
          >
            <Music size={26} strokeWidth={2.4} color={track ? palette.accent : "#ffffff"} />
            {track ? (
              <Text numberOfLines={1} style={styles.soundLabel}>
                {track.title}
              </Text>
            ) : null}
          </Pressable>
          {wantsCamera && !camDenied && (
          <>
          <RailButton
            label={`Length: ${maxSeconds} seconds`}
            caption={`${maxSeconds}s`}
            onPress={() => setMaxSeconds(nextDuration)}
            disabled={recording}
          >
            <Timer size={26} strokeWidth={2.5} color="#ffffff" />
          </RailButton>
          <View>
            <RailButton label="Effects" onPress={() => sayUnderConstruction("effects")}>
              <Sparkles size={26} strokeWidth={2.5} color="#ffffff" />
            </RailButton>
            {note === "effects" && <ConstructionNote side="right" />}
          </View>
          </>
          )}
        </View>
      )}

      {/* ── Bottom: the shutter, then the foot (gallery · modes · flip) ── */}
      <View style={styles.bottom}>
        <View style={styles.shutterRow}>
          {source === "pick" ? (
            <Pressable accessibilityRole="button" onPress={() => setSource("camera")} style={({ pressed }) => [styles.recordPill, pressed && styles.pressed]}>
              <Camera size={18} color="#000000" />
              <Text style={styles.recordPillText}>{mode === "show" ? "Take one" : "Record"}</Text>
            </Pressable>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={mode === "show" ? "Take photo" : recording ? "Stop recording" : "Start recording"}
              disabled={!ready || camDenied}
              onPress={() => void onShutter()}
              style={({ pressed }) => [styles.shutter, (!ready || camDenied) && styles.disabled, pressed && styles.pressed]}
            >
              {recording && <Wedge progress={progress} />}
              <View style={recording ? styles.shutterStop : styles.shutterDot} />
            </Pressable>
          )}
        </View>

        {pickError && (
          <Text accessibilityRole="alert" style={styles.pickError}>
            {pickError}
          </Text>
        )}

        {/* The foot: gallery, the modes with the lime line under the one
            you are on, and flip. */}
        <View style={[styles.foot, { paddingBottom: Math.max(16, insets.bottom) }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Gallery"
            onPress={() => void pick()}
            style={({ pressed }) => [styles.gallery, pressed && styles.pressed]}
          >
            <Images size={22} strokeWidth={2.25} color="#ffffff" />
          </Pressable>

          <View style={styles.modes}>
            {MODES.map((m) => (
              <View key={m.id}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={m.id === "live" ? undefined : { selected: mode === m.id }}
                  disabled={recording}
                  onPress={() => {
                    if (m.id === "live") {
                      sayUnderConstruction("live");
                      return;
                    }
                    if (m.id === "post") {
                      router.push("/create/post");
                      return;
                    }
                    setSource(m.id === "show" ? "camera" : "pick");
                    setPickError(null);
                    setReady(false);
                    setTorch(false);
                    setMode(m.id);
                  }}
                  style={styles.mode}
                >
                  <Text style={[styles.modeText, mode === m.id ? styles.modeTextOn : m.id === "live" && styles.modeTextLive]}>
                    {m.label}
                  </Text>
                  <View style={[styles.modeLine, mode === m.id && styles.modeLineOn]} />
                </Pressable>
                {m.id === "live" && note === "live" && <ConstructionNote side="above" />}
              </View>
            ))}
          </View>

          {wantsCamera && !camDenied ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Flip camera"
              disabled={recording}
              onPress={() => {
                setTorch(false);
                setFacing((f) => (f === "back" ? "front" : "back"));
              }}
              style={({ pressed }) => [styles.flip, recording && styles.dim, pressed && styles.pressed]}
            >
              <RefreshCw size={28} strokeWidth={2.2} color="#ffffff" />
            </Pressable>
          ) : (
            <View style={styles.flip} />
          )}
        </View>
      </View>

      {songsOpen && (
        <TrackPicker
          bottomInset={insets.bottom}
          onClose={() => setSongsOpen(false)}
          onSelect={(t) => {
            setTrack(t);
            setSongsOpen(false);
          }}
        />
      )}
    </View>
  );
}

/** The web's RailButton on this screen: w-14 py-2, a 26px icon, an 11px bold caption. */
function RailButton({
  label,
  caption,
  onPress,
  disabled,
  children,
}: {
  label: string;
  caption?: string;
  onPress: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.railButton, disabled && styles.dim, pressed && styles.pressed]}
    >
      {children}
      {caption ? <Text style={styles.sideLabel}>{caption}</Text> : null}
    </Pressable>
  );
}

/** The web's ConstructionNote: a white card that says a control is not built yet. */
function ConstructionNote({ side }: { side: "above" | "left" | "right" }) {
  const place = side === "above" ? styles.noteAbove : side === "left" ? styles.noteLeft : styles.noteRight;
  return (
    <View accessibilityRole="alert" pointerEvents="none" style={[styles.note, place]}>
      <Text style={styles.noteTitle}>🚧 In development</Text>
      <Text style={styles.noteBody}>Oops, you just tried to enter a construction area.</Text>
    </View>
  );
}

/**
 * The accent wedge behind the stop square as the length cap is used up:
 * the web's conic-gradient over the whole 84px shutter (inset -5 inside
 * its 5px ring).
 */
function Wedge({ progress }: { progress: number }) {
  const r = 42;
  const a = Math.min(progress, 0.9999) * 2 * Math.PI;
  const x = r + r * Math.sin(a);
  const y = r - r * Math.cos(a);
  const large = a > Math.PI ? 1 : 0;
  return (
    <Svg width={84} height={84} style={styles.wedge} pointerEvents="none">
      <Path d={`M ${r} ${r} L ${r} 0 A ${r} ${r} 0 ${large} 1 ${x} ${y} Z`} fill={palette.accent} />
    </Svg>
  );
}

const FILL = { position: "absolute", left: 0, right: 0, top: 0, bottom: 0 } as const;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#000000" },
  fillCentre: { ...FILL, alignItems: "center", justifyContent: "center" },

  pickLayer: { ...FILL, zIndex: 5, alignItems: "center", justifyContent: "center", gap: 20, paddingHorizontal: 32 },
  pickCard: { width: "100%", maxWidth: 300, alignItems: "center", gap: 12, borderRadius: 24, borderWidth: 2, borderStyle: "dashed", borderColor: "rgba(255, 255, 255, 0.2)", backgroundColor: "rgba(255, 255, 255, 0.03)", paddingHorizontal: 24, paddingVertical: 40 },
  pickCardPressed: { transform: [{ scale: 0.99 }] },
  pickIcon: { width: 56, height: 56, borderRadius: 16, backgroundColor: "rgba(255, 255, 255, 0.1)", alignItems: "center", justifyContent: "center" },
  pickTitle: { color: "#ffffff", fontFamily: family.bold, fontSize: 15, textAlign: "center" },
  pickHint: { color: "rgba(255, 255, 255, 0.45)", fontFamily: family.normal, fontSize: 11, lineHeight: 18, textAlign: "center" },

  camError: { ...FILL, zIndex: 20, alignItems: "center", justifyContent: "center", gap: 16, backgroundColor: "rgba(0, 0, 0, 0.9)", paddingHorizontal: 32 },
  camErrorText: { color: "rgba(255, 255, 255, 0.8)", fontFamily: family.normal, fontSize: type.sm, textAlign: "center" },
  camErrorRow: { flexDirection: "row", gap: 8 },
  retry: { borderRadius: 12, backgroundColor: palette.accent, paddingHorizontal: 20, paddingVertical: 10 },
  retryText: { color: palette.accentInk, fontFamily: family.bold, fontSize: type.sm },
  useGallery: { borderRadius: 12, backgroundColor: "rgba(255, 255, 255, 0.1)", paddingHorizontal: 20, paddingVertical: 10 },
  useGalleryText: { color: "#ffffff", fontFamily: family.bold, fontSize: type.sm },

  top: { zIndex: 10, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 10 },
  topButton: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },

  leftTools: { position: "absolute", left: 12, top: "50%", transform: [{ translateY: "-50%" }], zIndex: 30, alignItems: "center", gap: 14 },
  // The web's sound button: w-14 py-1 gap-0.5, its title in 10px bold, lime once chosen.
  soundButton: { width: 56, alignItems: "center", gap: 2, paddingVertical: 4 },
  soundLabel: { maxWidth: 56, color: palette.accent, fontFamily: family.bold, fontSize: 10, ...PEEL },
  railButton: { width: 56, alignItems: "center", gap: 2, paddingVertical: 8 },
  sideLabel: { color: "#ffffff", fontFamily: family.bold, fontSize: 11, ...PEEL },

  bottom: { zIndex: 10, marginTop: "auto", gap: 16 },
  shutterRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", paddingHorizontal: 24, paddingBottom: 8 },

  recordPill: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 999, backgroundColor: "#ffffff", paddingHorizontal: 24, paddingVertical: 14 },
  recordPillText: { color: "#000000", fontFamily: family.bold, fontSize: type.sm },

  shutter: { width: 84, height: 84, borderRadius: 42, borderWidth: 5, borderColor: "#ffffff", alignItems: "center", justifyContent: "center" },
  shutterDot: { width: 64, height: 64, borderRadius: 32, backgroundColor: "#ffffff" },
  shutterStop: { width: 28, height: 28, borderRadius: 6, backgroundColor: palette.danger },
  wedge: { position: "absolute", left: -5, top: -5 },

  pickError: { marginHorizontal: 24, borderRadius: 12, backgroundColor: "rgba(255, 69, 69, 0.15)", paddingHorizontal: 12, paddingVertical: 8, textAlign: "center", color: palette.danger, fontFamily: family.normal, fontSize: type.xs },

  foot: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: "#000000", paddingHorizontal: 22, paddingTop: 12 },
  gallery: { width: 44, height: 44, borderRadius: 14, borderWidth: 2, borderColor: "#ffffff", alignItems: "center", justifyContent: "center" },
  flip: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },

  modes: { flexDirection: "row", alignItems: "flex-start", gap: 13 },
  mode: { alignItems: "center", paddingHorizontal: 2 },
  modeText: { color: "rgba(255, 255, 255, 0.6)", fontFamily: family.bold, fontSize: 13, letterSpacing: 1.56, textTransform: "uppercase" },
  modeTextOn: { color: "#ffffff", fontFamily: family.extrabold },
  modeTextLive: { color: "rgba(255, 255, 255, 0.5)" },
  modeLine: { marginTop: 6, width: 18, height: 3, borderRadius: 999, backgroundColor: "transparent" },
  modeLineOn: { backgroundColor: palette.accent },

  note: { position: "absolute", zIndex: 30, width: 208, borderRadius: 16, backgroundColor: "#ffffff", paddingHorizontal: 14, paddingVertical: 10, shadowColor: "#000000", shadowOpacity: 0.25, shadowRadius: 12, elevation: 8 },
  noteAbove: { bottom: "100%", right: 0, marginBottom: 10 },
  noteLeft: { right: "100%", top: 0, marginRight: 10 },
  noteRight: { left: "100%", top: 0, marginLeft: 10 },
  noteTitle: { color: "#000000", fontFamily: family.extrabold, fontSize: 13 },
  noteBody: { marginTop: 2, color: "rgba(0, 0, 0, 0.65)", fontFamily: family.medium, fontSize: 11, lineHeight: 15 },

  pressed: { transform: [{ scale: 0.9 }] },
  disabled: { opacity: 0.4 },
  dim: { opacity: 0.35 },
});
