"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Scissors, ImageIcon, Music, Type, Volume2, VolumeX, X } from "lucide-react";
import dynamic from "next/dynamic";
import { ShotTrimmer } from "@/components/post/ShotTrimmer";
import { ShotCoverScrubber } from "@/components/create/ShotCoverScrubber";
import { BLANK_POSTER } from "@/lib/blank-poster";
import { useObjectUrl } from "@/lib/object-url";
import {
  MAX_SHOT_SECS,
  MIN_SHOT_SECS,
  clampTrim,
  defaultTrim,
  fmtSecs,
  playbackWindow,
  tooShort,
  trimToStore,
  type Trim,
} from "@/lib/shot-trim";
import { claimPreview, type Track } from "@/lib/music";
import { DEFAULT_CLIP_UNDER_SONG, shotSound } from "@hypefy/core/shot-playback";
import { playOrSilence, setClipVolume } from "@/lib/clip-volume";
import { clampCoverTime } from "@/lib/cover-time";
import type { ShowLayer } from "@/lib/show-layers";
import { ShotLayers } from "@/components/shots/ShotLayers";

// The Show editor, run over the clip: only loaded once Text is pressed.
const ShowEditor = dynamic(() => import("@/components/shows/ShowEditor").then((m) => m.ShowEditor), {
  ssr: false,
});

export type Tool = "trim" | "cover" | null;

/**
 * The edit stage: the clip, and the three things you can do to it.
 *
 * Split out from the caption step because the two halves want opposite
 * layouts — editing is direct manipulation and wants the screen, describing
 * is a form. It is also where the length rule lives. The camera-first path
 * had no trim and no cap at all, so a three-minute clip picked from the
 * gallery went straight to publish; the rule existed only on the other route
 * into the same content type.
 *
 * Every tool opens over the video rather than replacing it, so you can always
 * see what you are changing.
 */
export function ShotEditor({
  file,
  track,
  onPickSound,
  onClearSound,
  initial,
  onEdit,
  onBack,
  onNext,
  maxSecs = MAX_SHOT_SECS,
  what = "Shot",
  layers,
  onLayers,
  clipVolume,
  onClipVolume,
  openTool = null,
}: {
  /**
   * The clip's own sound under its song, 0 to 1, and its setter. It lives
   * with the song here, where the song is chosen; it sat on the caption
   * screen until 4 Dec, where nobody looks for a sound control.
   */
  clipVolume?: number;
  onClipVolume?: (level: number) => void;
  /** A tool to open on arrival: "Edit cover" on the caption screen opens Cover. */
  openTool?: Tool;
  /**
   * Words and emoji over the clip. Only a Shot passes these; without them
   * there is no Text tool, which is how a video Show goes without.
   */
  layers?: ShowLayer[];
  onLayers?: (layers: ShowLayer[]) => void;
  file: File;
  /**
   * The edit to open on: coming back from the caption, or picking a draft
   * back up. Without it the trim and cover went back to their defaults every
   * time you stepped back to this screen.
   */
  initial?: { trim: Trim; coverTime: number | null } | null;
  /** Told of every change, so leaving from here can keep what was done. */
  onEdit?: (edit: { duration: number; trim: Trim; coverTime: number | null }) => void;
  track: Track | null;
  /** Opens the track picker, which the creator owns. */
  onPickSound: () => void;
  onClearSound: () => void;
  onBack: () => void;
  onNext: (edit: { duration: number; trim: Trim; coverTime: number | null }) => void;
  /**
   * The longest window this may select, and what to call the thing.
   *
   * A video Show comes through here too since it gained a trim, and it
   * caps at 30s because that is all its viewer ever plays. Defaulted to
   * the Shot values so the Shot path is untouched.
   */
  maxSecs?: number;
  what?: string;
}) {
  const url = useObjectUrl(file);

  const video = useRef<HTMLVideoElement>(null);
  const [duration, setDuration] = useState(0);
  const [trim, setTrim] = useState<Trim>({ start: 0, end: 0 });
  const [coverTime, setCoverTime] = useState<number | null>(initial?.coverTime ?? null);
  const [tool, setTool] = useState<Tool>(openTool);
  /*
   * Whether the clip is heard. On by default (8 Dec: "the playback of shots
   * doesnt play sound"): it used to start silent, and the only way to hear
   * it was a switch inside the Sound tool, so most people never heard their
   * Shot at all. Getting here took taps (picking or recording the clip),
   * which is what lets a browser play sound; where it still refuses, the
   * effect below falls back to silent and the switch turns it on.
   * Same rule as the feed and the caption preview (shotSound), so what is
   * heard while the slider moves is what will be posted.
   */
  const [listening, setListening] = useState(true);
  const mixLevel = clipVolume ?? DEFAULT_CLIP_UNDER_SONG;
  const sound = shotSound({ hasSong: !!track, muted: !listening, clipVolume: mixLevel });
  useEffect(() => setClipVolume(video.current, sound.clipVolume), [sound.clipVolume]);
  useEffect(() => {
    const el = video.current;
    if (el) playOrSilence(el, () => setListening(false));
    // Once per clip: a later choice to listen is the person's own tap.
  }, [url]);
  const trackId = track?.id;
  useEffect(() => {
    if (!track || !sound.songAudible) return;
    return claimPreview(track, { loop: true, audible: true });
    // The id, not the object: a re-render must not restart the song.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackId, sound.songAudible]);
  const [decorating, setDecorating] = useState(false);

  /** The clip's length, and the window that starts selected. */
  function readMeta(el: HTMLVideoElement) {
    const secs = el.duration;
    if (!Number.isFinite(secs) || secs <= 0) return;
    setDuration(secs);
    // Clamped against this clip, in case what was kept does not fit it.
    setTrim(
      initial && initial.trim.end > initial.trim.start
        ? clampTrim(initial.trim.start, initial.trim.end, secs, maxSecs)
        : defaultTrim(secs, maxSecs),
    );
  }

  /*
   * The browser can have read the clip before anything was listening: the
   * file was already read once on the camera screen, so its metadata can
   * arrive before loadedmetadata has a handler, and then the event is gone.
   * Seen 3 Dec at phone width in Chromium: the clip played, the editor held
   * a length of 0, Trim opened empty and Next would have sent 0 with no
   * check against the limit. So it is also read once the element exists.
   */
  useEffect(() => {
    const el = video.current;
    if (el && el.readyState >= 1) readMeta(el);
    // Once per clip; readMeta only reads the element and sets state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  useEffect(() => {
    if (duration > 0) onEdit?.({ duration, trim, coverTime });
    // onEdit is the parent's to keep stable; this follows the edit itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duration, trim, coverTime]);

  const selected = trim.end - trim.start;
  const blocked =
    duration > 0 && tooShort(duration)
      ? `${what}s need to be at least ${MIN_SHOT_SECS}s.`
      : duration > 0 && selected > maxSecs + 0.001
        ? `That is ${fmtSecs(selected)}. Trim it to ${fmtSecs(maxSecs)} or less.`
        : null;

  // The clip plays the part that will become the Shot, on a loop, so the
  // trim is something you watch rather than something you compute.
  const window0 = playbackWindow(trimToStore(trim, duration));

  /*
   * Choosing a cover: the big player stops and holds the frame under the
   * scrubber, so the cover is seen at full size. Leaving Cover plays again.
   */
  const choosingCover = useRef(false);
  useEffect(() => {
    const el = video.current;
    if (!el) return;
    if (tool !== "cover") {
      // Only on the way out of Cover: playback otherwise starts on its own.
      if (choosingCover.current) {
        choosingCover.current = false;
        el.currentTime = window0.start;
        void el.play().catch(() => {});
      }
      return;
    }
    choosingCover.current = true;
    el.pause();
    el.currentTime = clampCoverTime(coverTime ?? 0, duration);
    // window0 is read only on the way out; following it would re-run this
    // on every trim change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool, coverTime, duration]);

  return (
    <div data-desktop-frame className="fixed inset-0 z-[200] flex flex-col bg-black">
      <div className="flex items-center justify-between px-4 pt-[max(0.75rem,var(--sat))]">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="flex h-10 w-10 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm active:scale-95"
        >
          <ArrowLeft size={20} />
        </button>
        <span className="text-sm font-bold text-white">Edit</span>
        <button
          type="button"
          onClick={() => onNext({ duration, trim, coverTime })}
          disabled={blocked !== null}
          className="rounded-pill bg-accent px-5 py-2 text-sm font-bold text-accent-ink transition-transform active:scale-95 disabled:opacity-40"
        >
          Next
        </button>
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center">
        <div className="relative aspect-[9/16] max-h-full w-full overflow-hidden">
          <video
            ref={video}
            src={url}
            poster={BLANK_POSTER}
            className="h-full w-full object-cover"
            autoPlay
            loop={window0.end === null}
            muted={sound.clipMuted}
            playsInline
            onLoadedMetadata={(e) => {
              readMeta(e.currentTarget);
              setClipVolume(e.currentTarget, sound.clipVolume);
            }}
            onTimeUpdate={(e) => {
              // Held on the cover frame while choosing it, which may lie
              // outside the trimmed window: no looping back then.
              if (tool === "cover") return;
              // Looping the chosen window rather than the file. The native
              // loop only knows about the whole clip.
              const v = e.currentTarget;
              if (v.currentTime < window0.start - 0.25) v.currentTime = window0.start;
              else if (window0.end !== null && v.currentTime >= window0.end) {
                v.currentTime = window0.start;
              }
            }}
          />
          {/* What has been placed, drawn as the feed will draw it. */}
          {layers && layers.length > 0 && <ShotLayers layers={layers} />}
        </div>

        {/* One button per thing you can change. A rail rather than a row of
            panels, so the clip keeps the screen while you work on it. */}
        <div className="absolute right-3 top-4 z-10 flex flex-col gap-3">
          <ToolButton
            label="Trim"
            icon={Scissors}
            caption={duration > 0 ? fmtSecs(selected) : undefined}
            active={tool === "trim"}
            onClick={() => setTool((t) => (t === "trim" ? null : "trim"))}
          />
          <ToolButton
            label="Cover"
            icon={ImageIcon}
            active={tool === "cover"}
            onClick={() => setTool((t) => (t === "cover" ? null : "cover"))}
          />
          {onLayers && (
            <ToolButton
              label="Text"
              icon={Type}
              active={!!layers?.length}
              onClick={() => {
                setTool(null);
                setDecorating(true);
              }}
            />
          )}
          <ToolButton
            label={track ? "Sound" : "Add sound"}
            icon={Music}
            active={!!track}
            onClick={onPickSound}
          />
        </div>

        {blocked && (
          <p className="absolute inset-x-4 bottom-3 z-10 rounded-xl bg-danger/90 px-3 py-2 text-center text-xs font-semibold text-white">
            {blocked}
          </p>
        )}
      </div>

      {/* The chosen song, where you can see it is chosen and drop it. */}
      {track && !tool && (
        <div className="flex flex-col gap-2.5 border-t border-white/10 px-4 py-3" data-sound-row>
          <div className="flex items-center gap-2.5">
            <Music size={16} className="shrink-0 text-accent" />
            <span className="min-w-0 flex-1 truncate text-sm font-semibold text-white">
              {track.title}
              {track.artist && <span className="font-normal text-white/50"> · {track.artist}</span>}
            </span>
            <button
              type="button"
              onClick={() => setListening((v) => !v)}
              aria-label={listening ? "Stop listening" : "Listen to the mix"}
              aria-pressed={listening}
              className="shrink-0 rounded-full p-1 text-white/70 active:scale-90"
            >
              {listening ? <Volume2 size={16} /> : <VolumeX size={16} />}
            </button>
            <button
              type="button"
              onClick={onClearSound}
              aria-label="Remove sound"
              className="shrink-0 rounded-full p-1 text-white/50 active:scale-90"
            >
              <X size={16} />
            </button>
          </div>
          {/* The mix: how loud the clip plays under the song. Heard here
              as it will be heard in the feed (shotSound). */}
          {onClipVolume && (
            <label className="flex items-center gap-2.5 text-xs font-bold text-white/80" data-clip-mix>
              <span className="shrink-0">Clip sound</span>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={Math.round(mixLevel * 100)}
                onChange={(e) => onClipVolume(Number(e.target.value) / 100)}
                aria-label="Clip sound under the song"
                className="h-1 min-w-0 flex-1 accent-accent"
              />
              <span className="w-9 shrink-0 text-right tabular-nums text-white/60">{Math.round(mixLevel * 100)}%</span>
            </label>
          )}
        </div>
      )}

      {tool && (
        <div className="border-t border-white/10 bg-elevated px-4 pb-[max(0.75rem,var(--sab))] pt-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted">
              {tool === "trim" ? "Trim" : "Cover"}
            </span>
            <button
              type="button"
              onClick={() => setTool(null)}
              aria-label="Done"
              className="text-[11px] font-bold text-accent"
            >
              Done
            </button>
          </div>
          {tool === "trim" && duration > 0 && (
            <ShotTrimmer
              src={url}
              duration={duration}
              value={trim}
              onChange={setTrim}
              maxSecs={maxSecs}
            />
          )}
          {tool === "cover" && duration > 0 && (
            <ShotCoverScrubber key={url} src={url} duration={duration} value={coverTime} onChange={setCoverTime} />
          )}
        </div>
      )}

      {decorating && onLayers && url && (
        <ShowEditor
          photoUrl=""
          clip={{ src: url, start: window0.start, end: window0.end }}
          initial={layers ?? []}
          onCancel={() => setDecorating(false)}
          onPublish={(next) => {
            onLayers(next);
            setDecorating(false);
          }}
        />
      )}
    </div>
  );
}

function ToolButton({
  label,
  icon: Icon,
  caption,
  active,
  onClick,
}: {
  label: string;
  icon: typeof Scissors;
  caption?: string;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={active}
      className="flex flex-col items-center gap-1 active:scale-95"
    >
      <span
        className={`flex h-11 w-11 items-center justify-center rounded-2xl backdrop-blur-sm transition-colors ${
          active ? "bg-accent text-accent-ink" : "bg-black/45 text-white"
        }`}
      >
        <Icon size={19} />
      </span>
      <span className="text-[10px] font-bold text-white drop-shadow">
        {caption ?? label}
      </span>
    </button>
  );
}
