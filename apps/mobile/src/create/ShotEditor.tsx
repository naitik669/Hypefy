import { useEffect, useRef, useState } from "react";
import { PanResponder, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from "react-native";
import { VideoView, useVideoPlayer, type VideoPlayer } from "expo-video";
import { ArrowLeft, ImageIcon, Music, Scissors, Volume2, VolumeX, X } from "lucide-react-native";
import { DEFAULT_CLIP_UNDER_SONG, shotSound } from "@hypefy/core/shot-playback";
import type { Track } from "@hypefy/core/track";
import { preview } from "@/music/preview";
import { mixAfterDrag } from "@/shots/song";
import { MAX_SHOT_SECS, clampTrim, fmtSecs, type Trim } from "@hypefy/core/shot-trim";
import { clampCoverTime } from "@hypefy/core/cover-time";
import { trimProblem, type PickedVideo } from "@/create/shot";
import { palette, type, family, radius } from "@/theme";

/**
 * The web's ShotEditor (src/components/create/ShotEditor.tsx): the clip in
 * a 9:16 box, Trim and Cover on a rail beside it, the open tool's panel
 * under it. Moved out of app/create-shot.tsx so the Show creator can use
 * it too, as the web's video Show goes through the same editor with
 * `maxSecs` set to MAX_SHOW_SECS, because a Show plays only 30 seconds.
 *
 * Sound (18 Dec 2026), when the caller passes `onPickSound`: the rail's
 * "Add sound" opens the creator's song picker; the chosen song sits in a
 * row under the clip with a listen switch, a remove and the Clip sound
 * level, heard here as the feed will play it (shotSound). Only the Shot
 * creator passes it: the phone's Show editor adds its song as a sticker.
 */

/**
 * Moves the player. A function of its own because the player is a hook's
 * value, which the React compiler will not let a component assign to.
 */
export function seek(player: VideoPlayer, secs: number): void {
  player.currentTime = secs;
}

/** The web editor's Tool: nothing open until a rail button is pressed. */
export type Tool = "trim" | "cover" | null;

/** The clip in its 9:16 box, the tool rail beside it, the open tool under it. */
export function Editor({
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
  maxSecs = MAX_SHOT_SECS,
  track = null,
  onPickSound,
  onClearSound,
  clipVolume,
  onClipVolume,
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
  /** The longest window it may select: a Shot's 60, a Show's 30 (the web's maxSecs). */
  maxSecs?: number;
  /** The chosen song, if any. */
  track?: Track | null;
  /** Opens the song picker, which the creator owns. No Sound button without it. */
  onPickSound?: () => void;
  onClearSound?: () => void;
  /** The clip's level under its song, 0 to 1, and its setter. */
  clipVolume?: number;
  onClipVolume?: (v: number) => void;
}) {
  const player = useVideoPlayer(video.uri, (p) => {
    p.loop = true;
    p.muted = false;
  });
  const duration = video.duration;
  const selected = trim.end - trim.start;
  // The web's rule, live: the red bar shows and Next holds while it fails.
  const blocked = trimProblem(trim, maxSecs);
  const [area, setArea] = useState({ width: 0, height: 0 });
  /*
   * The web's `listening`: on from the start, so the mix is heard as it will
   * be. The same rule as the feed (shotSound), and the song plays round
   * while it is audible; leaving the editor lets it go.
   */
  const [listening, setListening] = useState(true);
  const mixLevel = clipVolume ?? DEFAULT_CLIP_UNDER_SONG;
  const sound = shotSound({ hasSong: !!track, muted: !listening, clipVolume: mixLevel });
  useEffect(() => {
    setClipSound(player, sound.clipMuted, sound.clipVolume);
  }, [player, sound.clipMuted, sound.clipVolume]);
  const songId = track?.id ?? null;
  useEffect(() => {
    if (!track || !sound.songAudible) return;
    return preview.claim(track, { loop: true });
    // The id, not the object: a re-render must not restart the song.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [songId, sound.songAudible]);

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
          {onPickSound && (
            <ToolButton label={track ? "Sound" : "Add sound"} on={!!track} onPress={onPickSound} Icon={Music} />
          )}
        </View>

        {(blocked ?? error) && <Text style={styles.blocked}>{blocked ?? error}</Text>}
      </View>

      {/* The chosen song, where you can see it is chosen and drop it. */}
      {track && !tool && (
        <View style={[styles.soundRow, { paddingBottom: Math.max(12, bottomInset) }]}>
          <View style={styles.soundLine}>
            <Music size={16} color={palette.accent} />
            <Text numberOfLines={1} style={styles.soundTitle}>
              {track.title}
              {track.artist ? <Text style={styles.soundArtist}> · {track.artist}</Text> : null}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={listening ? "Stop listening" : "Listen to the mix"}
              accessibilityState={{ selected: listening }}
              hitSlop={6}
              onPress={() => setListening((v) => !v)}
              style={styles.soundIcon}
            >
              {listening ? <Volume2 size={16} color="rgba(255,255,255,0.7)" /> : <VolumeX size={16} color="rgba(255,255,255,0.7)" />}
            </Pressable>
            {onClearSound && (
              <Pressable accessibilityRole="button" accessibilityLabel="Remove sound" hitSlop={6} onPress={onClearSound} style={styles.soundIcon}>
                <X size={16} color="rgba(255,255,255,0.5)" />
              </Pressable>
            )}
          </View>
          {onClipVolume && <MixBar level={mixLevel} onChange={onClipVolume} />}
        </View>
      )}

      {tool && (
        <View style={[styles.panel, { paddingBottom: Math.max(12, bottomInset) }]}>
          <View style={styles.panelHead}>
            <Text style={styles.panelLabel}>{tool === "trim" ? "TRIM" : "COVER"}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Done" hitSlop={10} onPress={() => onTool(null)}>
              <Text style={styles.panelDone}>Done</Text>
            </Pressable>
          </View>
          {tool === "trim" ? (
            <RangeBar duration={duration} trim={trim} maxSecs={maxSecs} onChange={onTrim} />
          ) : (
            <PointBar duration={duration} at={clampCoverTime(coverTime ?? trim.start, duration)} onChange={onCover} />
          )}
          <Text style={styles.readout}>
            {tool === "trim"
              ? `${fmtSecs(trim.start)} – ${fmtSecs(trim.end)} · ${fmtSecs(selected)} of up to ${fmtSecs(maxSecs)}`
              : `Cover at ${fmtSecs(clampCoverTime(coverTime ?? trim.start, duration))}`}
          </Text>
        </View>
      )}
      {!tool && !track && <View style={{ height: bottomInset }} />}
    </View>
  );
}

/** Writes the clip's sound, outside the component (the compiler forbids writing to a hook's value). */
function setClipSound(player: VideoPlayer, muted: boolean, volume: number) {
  player.muted = muted;
  player.volume = volume;
}

/**
 * The web's "Clip sound" range: how loud the clip plays under the song,
 * 0 to 100% in steps of 5, with the number beside it.
 */
function MixBar({ level, onChange }: { level: number; onChange: (v: number) => void }) {
  const [width, onLayout] = useBarWidth();
  const at = useRef({ level, width, from: level, onChange });
  useEffect(() => {
    Object.assign(at.current, { level, width, onChange });
  });
  const pan = useMixPan(at);
  const pct = Math.round(level * 100);
  return (
    <View style={styles.mixRow}>
      <Text style={styles.mixLabel}>Clip sound</Text>
      <View
        style={styles.mixTrack}
        onLayout={onLayout}
        {...pan.panHandlers}
        accessibilityRole="adjustable"
        accessibilityLabel="Clip sound under the song"
        accessibilityValue={{ min: 0, max: 100, now: pct }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={(e) => onChange(Math.min(1, Math.max(0, Math.round((level + (e.nativeEvent.actionName === "increment" ? 0.05 : -0.05)) * 20) / 20)))}
      >
        <View style={styles.mixRail} />
        <View style={[styles.mixFill, { width: `${pct}%` }]} />
        <View style={[styles.mixThumb, { left: Math.max(0, (width * pct) / 100 - 8) }]} />
      </View>
      <Text style={styles.mixValue}>{pct}%</Text>
    </View>
  );
}

/** A PanResponder made once; it reads the bar's state when a drag happens, never during render. */
function useMixPan(at: { current: { level: number; width: number; from: number; onChange: (v: number) => void } }) {
  const [pan] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        at.current.from = at.current.level;
      },
      onPanResponderMove: (_, g) => at.current.onChange(mixAfterDrag(at.current.from, g.dx, at.current.width)),
    }),
  );
  return pan;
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
type DragState = { trim: Trim; at: number; width: number; duration: number; maxSecs: number; from: Trim; fromAt: number };

function useDrag(values: { trim: Trim; at: number; width: number; duration: number; maxSecs: number }) {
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
function RangeBar({
  duration,
  trim,
  maxSecs,
  onChange,
}: {
  duration: number;
  trim: Trim;
  maxSecs: number;
  onChange: (t: Trim) => void;
}) {
  const [width, onLayout] = useBarWidth();
  const drag = useDrag({ trim, at: 0, width, duration, maxSecs });
  const start = usePan(drag, (d, dx) => {
    if (!d.width || !d.duration) return;
    onChange(clampTrim(d.from.start + (dx / d.width) * d.duration, d.from.end, d.duration, d.maxSecs));
  });
  const end = usePan(drag, (d, dx) => {
    if (!d.width || !d.duration) return;
    onChange(clampTrim(d.from.start, d.from.end + (dx / d.width) * d.duration, d.duration, d.maxSecs));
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
  const drag = useDrag({ trim: { start: 0, end: 0 }, at, width, duration, maxSecs: MAX_SHOT_SECS });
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
  // The sound row: border-t border-white/10 px-4 py-3, gap-2.5.
  soundRow: { borderTopWidth: 1, borderTopColor: WHITE_10, paddingHorizontal: 16, paddingTop: 12, gap: 10 },
  soundLine: { flexDirection: "row", alignItems: "center", gap: 10 },
  soundTitle: { flex: 1, minWidth: 0, color: "#fff", fontSize: type.sm, fontFamily: family.semibold },
  soundArtist: { color: "rgba(255,255,255,0.5)", fontFamily: family.normal },
  soundIcon: { padding: 4, borderRadius: 999 },
  mixRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  mixLabel: { color: "rgba(255,255,255,0.8)", fontSize: type.xs, fontFamily: family.bold },
  // A tall touch area around the web's 4px track.
  mixTrack: { flex: 1, minWidth: 0, height: 24, justifyContent: "center" },
  mixRail: { position: "absolute", left: 0, right: 0, height: 4, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.2)" },
  mixFill: { position: "absolute", left: 0, height: 4, borderRadius: 2, backgroundColor: palette.accent },
  mixThumb: { position: "absolute", width: 16, height: 16, borderRadius: 8, backgroundColor: palette.accent },
  mixValue: { width: 36, textAlign: "right", color: "rgba(255,255,255,0.6)", fontSize: type.xs, fontFamily: family.normal, fontVariant: ["tabular-nums"] },
  readout: { color: palette.muted, fontSize: type.xs, fontFamily: family.normal, textAlign: "center" },
});
