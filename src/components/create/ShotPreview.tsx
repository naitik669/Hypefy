"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ChevronLeft, Clock, Globe, MessageCircle, MessageCircleOff, Music, Users, Volume2, VolumeX, X } from "lucide-react";
import { SchedulePicker } from "@/components/post/SchedulePicker";
import { scheduleState } from "@/lib/post-compose";
import { SwitchTrack } from "@/components/ui/SwitchTrack";
import { SendIcon } from "@/components/ui/ShareIcon";
import { createClient } from "@/lib/supabase/client";
import { useToast } from "@/components/ui/ToastProvider";
import { extractHashtags, extractMentions } from "@/lib/content-utils";
import { MAX_SHOT_MB, MAX_SHOW_MB } from "@/lib/video-poster";
import {
  SuggestionDropdown,
  applySuggestion,
  useMentionHashtag,
} from "@/components/ui/MentionHashtagPicker";
import { claimPreview, type Track } from "@/lib/music";
import { playbackWindow, trimToStore, type Trim } from "@/lib/shot-trim";
import { DEFAULT_CLIP_UNDER_SONG, shotSound, windowSeek } from "@hypefy/core/shot-playback";
import { setClipVolume } from "@/lib/clip-volume";
import { BLANK_POSTER } from "@/lib/blank-poster";
import { useObjectUrl } from "@/lib/object-url";
import { isAllowedVideo, isVideoFile } from "@/lib/video-mime";
import { useUpload } from "@/components/upload/UploadProvider";
import { DESIGN_WIDTH, type ShowLayer } from "@/lib/show-layers";
import { ShotLayers } from "@/components/shots/ShotLayers";
import { LayerStack } from "@/components/shows/LayerView";
import { publishFailureMessage, publishShow } from "@/lib/show-publish";
import { ShowAudienceBar } from "@/components/shows/ShowAudienceBar";
import { SHOW_LIFETIMES, type ShowAudience, type ShowLifetime } from "@/lib/show-audience";
import { HypeIcon } from "@/components/ui/HypeIcon";

/**
 * Preview and publish step for the camera-first creator.
 *
 * The media fills the screen the way the reel feed will show it, with the
 * caption over a gradient scrim rather than in a form below — what you see
 * here is what the Shot looks like.
 */
export function ShotPreview({
  file,
  mode,
  track,
  userId,
  edit,
  initialCaption = "",
  onCaptionChange,
  onBack,
  onDone,
  layers = [],
  collabId,
  clipVolume,
  onClipVolume,
}: {
  file: File;
  mode: "shot" | "show";
  track: Track | null;
  userId: string;
  /**
   * What the edit stage decided: the clip's length, the window that plays,
   * and which frame is the cover.
   *
   * Absent for a PHOTO Show, which has none of them. A video Show now
   * comes through the same editor and carries all three — it reached
   * publishShow with no edit at all before 0216, which is why its still
   * was always frame zero and its first 30 seconds were always the ones
   * that played.
   */
  edit?: { duration: number; trim: Trim; coverTime: number | null };
  /** What was written last time, when this is a draft or a step back. */
  initialCaption?: string;
  /** Told of every keystroke, so leaving can keep the words too. */
  onCaptionChange?: (caption: string) => void;
  onBack: () => void;
  onDone: () => void;
  /** What was arranged on a Show, if anything was. */
  layers?: ShowLayer[];
  /** The shared Show this one is being added to, if any. */
  collabId?: string;
  /** A Shot's own sound under its song, 0 to 1. Unset is the default mix. */
  clipVolume?: number;
  onClipVolume?: (level: number) => void;
}) {
  const supabase = useMemo(() => createClient(), []);
  const toast = useToast();
  const { uploadShot } = useUpload();
  const [caption, setCaptionState] = useState(initialCaption);
  function setCaption(next: string) {
    setCaptionState(next);
    onCaptionChange?.(next);
  }
  const [cursor, setCursor] = useState(0);
  /** The caption screen was hard-muted, so you wrote the caption against a
   *  silent clip. Starts true only because autoplay demands it; the sound
   *  button is a gesture, which is what lets it be turned on. */
  const [previewMuted, setPreviewMuted] = useState(true);
  /*
   * What the Shots feed will play, played here first.
   *
   * The feed loops only the trimmed window and, with a song, plays the song
   * with the clip silent. This screen looped the whole file with the clip's
   * own sound and never played the song, so the person posting heard
   * something nobody else would. Same rules as the feed now, from
   * @hypefy/core/shot-playback; the sound button still silences both.
   */
  const playWindow = edit
    ? playbackWindow(trimToStore(edit.trim, edit.duration))
    : { start: 0, end: null };
  /** The level this screen plays and the level that is posted: one value. */
  const mixLevel = clipVolume ?? DEFAULT_CLIP_UNDER_SONG;
  const sound = shotSound({ hasSong: !!track, muted: previewMuted, clipVolume: mixLevel });
  const clipRef = useRef<HTMLVideoElement>(null);
  useEffect(() => setClipVolume(clipRef.current, sound.clipVolume), [sound.clipVolume]);
  const trackId = track?.id;
  useEffect(() => {
    if (mode !== "shot" || !track || !sound.songAudible) return;
    return claimPreview(track, { loop: true, audible: true });
    // The id, not the object: a re-render must not restart the song.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, trackId, sound.songAudible]);
  /**
   * Comments closed from the moment it exists (0215).
   *
   * Shots only. A Show has no comments_off column — the thing people
   * leave on a Show is a reply, which is a different table and a
   * different control, so offering this on the Show screen would be a
   * switch that silently did nothing.
   */
  const [closeComments, setCloseComments] = useState(false);
  const [busy, setBusy] = useState(false);
  /** Who the Show goes to, and who it is kept from. Shows only. */
  const [audience, setAudience] = useState<ShowAudience>("everyone");
  /** When it should go up, or null for now. Shots only. */
  const [scheduleAt, setScheduleAt] = useState<string | null>(null);
  /** How long a Show stays up. Shows only; a Shot does not expire. */
  const [lifetime, setLifetime] = useState<ShowLifetime>(24);
  const [schedulePicker, setSchedulePicker] = useState(false);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [hiddenFrom, setHiddenFrom] = useState<string[]>([]);
  /** The cover frame, in seconds, as the edit stage left it. It was asked
   *  for again on this screen, a second time for the same Shot. */
  const coverTime = edit?.coverTime ?? null;
  const inputRef = useRef<HTMLTextAreaElement>(null);
  /**
   * The Show's stickers, drawn where they were placed. This screen showed
   * the bare photo, so everything arranged on it looked lost the moment
   * "Add to your Show" was pressed — it was posted, just never shown here.
   */
  const frameRef = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState({ width: DESIGN_WIDTH, height: 844 });
  useEffect(() => {
    const el = frameRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const seen = new ResizeObserver(([entry]) => {
      setFrame({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    seen.observe(el);
    return () => seen.disconnect();
  }, []);

  const { suggestions, reset } = useMentionHashtag(caption, cursor);
  // Not file.type.startsWith: a gallery pick can arrive with no type at all,
  // and then a video was treated as an image.
  const isVideo = isVideoFile(file);

  // Object URLs leak until revoked, and a long session through the creator
  // can mint a lot of them — but revoking them in an effect cleanup breaks
  // every second reader of the same URL, which is what the cover picker is.
  const url = useObjectUrl(file);

  // Shows go to a bucket half the size of Shots. Using the Shot limit for both
  // meant a 40MB Show passed this check and was rejected on upload — reported
  // as "check your connection", because the catch below can't tell a 413 from
  // a dropped socket.
  const maxMb = mode === "show" ? MAX_SHOW_MB : MAX_SHOT_MB;
  const tooBig = file.size > maxMb * 1024 * 1024;
  // Compared on the base type. A clip recorded in the app is
  // "video/webm;codecs=vp9,opus", which is not any of the bare strings in the
  // allowed list — so every recorded Shot was refused here.
  const badType = isVideo && !isAllowedVideo(file);

  async function publish(room: ShowAudience = audience) {
    if (busy) return;

    if (tooBig) {
      toast(`That clip is over ${maxMb}MB. Try a shorter one.`);
      return;
    }
    if (badType) {
      toast("That video format isn't supported.");
      return;
    }

    // A Shot goes to the background uploader and you go back to the feed.
    // Publishing used to hold you here on a spinner for the whole file — up
    // to 50 MB on a phone — and a failure dropped the clip with it. The
    // uploader keeps the File, so a failure is a banner with a Retry.
    //
    // A Show stays inline: it is a photo, it is quick, and it has none of the
    // trim or poster work that makes the Shot path worth moving.
    if (mode === "shot") {
      // Checked here rather than only when it was picked: a composer left
      // open for ten minutes can carry a time that has since passed, and
      // a Shot scheduled for the past would sit in the table until the
      // next minute and then publish immediately with no warning.
      const when = scheduleState(scheduleAt);
      if (when === "passed") {
        setScheduleError("That time has passed. Pick another.");
        return;
      }
      uploadShot({
        userId,
        file,
        caption: caption.trim() || null,
        hashtags: extractHashtags(caption.trim()),
        mentions: extractMentions(caption.trim()),
        track,
        coverTime,
        duration: edit?.duration ?? 0,
        trim: edit?.trim ?? { start: 0, end: 0 },
        audience: room,
        scheduledAt: scheduleAt,
        commentsOff: closeComments,
        layers,
        clipVolume: mixLevel,
      });
      onDone();
      return;
    }

    setBusy(true);
    const result = await publishShow(supabase, {
      userId,
      file,
      caption,
      track,
      layers,
      audience: room,
      lifetimeHours: lifetime,
      // Which 30 seconds plays, for a video Show. Undefined for a photo
      // one, and for a video one that reached here without an editor —
      // both store null and play from the start, as every Show did
      // before 0216.
      trim: edit?.trim ?? null,
      duration: edit?.duration,
      hiddenFrom,
      collabId,
    });
    if (!result.ok) {
      setBusy(false);
      toast(publishFailureMessage(result.reason));
      return;
    }

    setBusy(false);
    onDone();
  }

  const captionField = (
    <div className="relative">
      {/* Suggestions open downward here: the field sits at the bottom of
          a fullscreen overlay, so the usual upward dropdown would run
          off the top of the caption area. */}
      {suggestions.length > 0 && (
        <div className="absolute bottom-full left-0 right-0 mb-2">
          <SuggestionDropdown
            suggestions={suggestions}
            onSelect={(s) => {
              const { newValue, newCursor } = applySuggestion(caption, cursor, s);
              setCaption(newValue);
              setCursor(newCursor);
              reset();
              requestAnimationFrame(() =>
                inputRef.current?.setSelectionRange(newCursor, newCursor),
              );
            }}
          />
        </div>
      )}

      <textarea
        ref={inputRef}
        value={caption}
        onChange={(e) => {
          setCaption(e.target.value);
          setCursor(e.target.selectionStart ?? 0);
        }}
        onKeyUp={(e) => setCursor(e.currentTarget.selectionStart ?? 0)}
        onClick={(e) => setCursor(e.currentTarget.selectionStart ?? 0)}
        rows={2}
        maxLength={280}
        placeholder="Say something… use #hashtags"
        aria-label="Caption"
        className="w-full resize-none rounded-2xl border border-white/15 bg-black/50 px-4 py-3 text-sm text-white outline-none backdrop-blur-sm transition placeholder:text-white/45 focus:border-white/35"
      />
    </div>
  );

  /**
   * A Show is shared from its own preview: the picture as people will see
   * it, stickers and all, and under it one row — who it is kept from, then
   * the two places it can go. Choosing the room is the button you press,
   * so there is no picker to set first.
   */
  if (mode === "show") {
    return (
      <div className="fixed inset-0 z-[200] flex flex-col bg-black px-2 pb-[max(0.75rem,var(--sab))] pt-[max(0.5rem,var(--sat))]">
        <div className="relative min-h-0 flex-1 overflow-hidden rounded-[26px] bg-neutral-900" data-show-preview>
          {isVideo ? (
            <video poster={BLANK_POSTER} src={url} className="absolute inset-0 h-full w-full object-cover" autoPlay loop muted playsInline />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={url} alt="" className="absolute inset-0 h-full w-full object-cover" />
          )}
          <div ref={frameRef} className="pointer-events-none absolute inset-0">
            <LayerStack layers={layers} frame={frame} editing />
          </div>
          <div aria-hidden className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-black/70 to-transparent" />

          <div className="absolute inset-x-0 top-0 flex items-center justify-between p-2">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to editing"
              className="flex h-11 w-11 items-center justify-center text-white [filter:drop-shadow(0_1px_1.5px_rgba(0,0,0,0.6))_drop-shadow(0_0_8px_rgba(0,0,0,0.3))] active:scale-90"
            >
              <ChevronLeft size={28} strokeWidth={2.6} />
            </button>
            {track && (
              <span className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white [filter:drop-shadow(0_1px_1.5px_rgba(0,0,0,0.6))]">
                <Music size={13} />
                <span className="max-w-[160px] truncate">{track.title}</span>
              </span>
            )}
          </div>

          <div className="absolute inset-x-3 bottom-3">
            {(tooBig || badType) && (
              <p className="mb-2 rounded-lg bg-danger/15 px-3 py-2 text-xs text-danger">
                {tooBig
                  ? `That photo is ${(file.size / 1024 / 1024).toFixed(0)}MB — the limit is ${maxMb}MB.`
                  : "That video format isn't supported."}
              </p>
            )}
            {captionField}
          </div>
        </div>

        {/* How long it stays up. Two for now; expires_at is computed from
            this by a trigger, so the browser never names its own expiry. */}
        <div className="mt-3 flex items-center gap-1.5 px-1">
          <Clock size={13} className="shrink-0 text-white/40" />
          {SHOW_LIFETIMES.map((h) => (
            <button
              key={h}
              type="button"
              onClick={() => setLifetime(h)}
              aria-pressed={lifetime === h}
              className={`h-7 rounded-pill px-2.5 text-[11px] font-bold transition active:scale-95 ${
                lifetime === h ? "bg-white text-black" : "border border-white/25 text-white/70"
              }`}
            >
              {h}h
            </button>
          ))}
        </div>

        <div className="mt-2 flex items-center gap-2 px-1" data-share-row>
          <ShowAudienceBar
            userId={userId}
            audience="everyone"
            onAudience={setAudience}
            hidden={hiddenFrom}
            onHidden={setHiddenFrom}
            compact
          />
          <span className="flex-1" />
          {collabId ? (
            <ShareButton label={busy ? "Posting…" : "Add to the shared Show"} tone="lime" disabled={busy || tooBig || badType} onClick={() => publish("everyone")}>
              <Globe size={15} />
            </ShareButton>
          ) : (
            <>
              <ShareButton label={busy && audience === "everyone" ? "Posting…" : "Your Show"} tone="white" disabled={busy || tooBig || badType} onClick={() => { setAudience("everyone"); void publish("everyone"); }}>
                <Globe size={15} />
              </ShareButton>
              <ShareButton label={busy && audience === "hypers" ? "Posting…" : "Hype buddies"} tone="lime" disabled={busy || tooBig || badType} onClick={() => { setAudience("hypers"); void publish("hypers"); }}>
                <HypeIcon size={15} className="fill-current" />
              </ShareButton>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[200] flex flex-col bg-black">
      {isVideo ? (
        <video poster={BLANK_POSTER}
          ref={clipRef}
          src={url}
          className="absolute inset-0 h-full w-full object-contain"
          autoPlay
          // Native loop runs to the end of the file, past the trim, so a
          // trimmed clip loops in onTimeUpdate instead, as the feed's does.
          loop={playWindow.end === null}
          // Starts silent because a browser refuses to autoplay a clip with
          // sound, and a refused play leaves a still frame rather than a
          // muted one. The control above turns it on, which is a gesture, so
          // it is allowed. Before this the caption screen was muted with no
          // way out of it: you wrote the caption to a silent clip.
          muted={sound.clipMuted}
          playsInline
          onLoadedMetadata={(e) => {
            setClipVolume(e.currentTarget, sound.clipVolume);
            if (playWindow.start > 0) e.currentTarget.currentTime = playWindow.start;
          }}
          onTimeUpdate={(e) => {
            const to = windowSeek(e.currentTarget.currentTime, playWindow);
            if (to !== null) e.currentTarget.currentTime = to;
          }}
        />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" className="absolute inset-0 h-full w-full object-contain" />
      )}
      {/* A Shot's words and emoji, where the feed will draw them. */}
      {mode === "shot" && <ShotLayers layers={layers} />}

      {/* Scrims so the controls stay readable over any footage. */}
      <div
        aria-hidden
        className="absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-black/70 to-transparent"
      />
      <div
        aria-hidden
        className="absolute inset-x-0 bottom-0 h-64 bg-gradient-to-t from-black/85 to-transparent"
      />

      <div className="relative z-10 flex items-center justify-between px-4 pt-[max(1rem,var(--sat))]">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to camera"
          className="flex h-10 w-10 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm active:scale-95"
        >
          <ArrowLeft size={20} />
        </button>
        <div className="flex items-center gap-2">
          {track && (
            <span className="flex items-center gap-1.5 rounded-pill bg-black/45 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-sm">
              <Music size={13} />
              <span className="max-w-[160px] truncate">{track.title}</span>
            </span>
          )}
          {isVideo && (
            <button
              type="button"
              onClick={() => setPreviewMuted((m) => !m)}
              aria-label={previewMuted ? "Turn sound on" : "Turn sound off"}
              aria-pressed={!previewMuted}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm active:scale-95"
            >
              {previewMuted ? <VolumeX size={18} /> : <Volume2 size={18} />}
            </button>
          )}
        </div>
      </div>

      <SchedulePicker
        open={schedulePicker}
        value={scheduleAt}
        onClose={() => setSchedulePicker(false)}
        onConfirm={(next) => {
          setScheduleAt(next);
          setScheduleError(null);
          setSchedulePicker(false);
        }}
      />

      <div className="relative z-10 mt-auto flex flex-col gap-3 px-4 pb-[max(1rem,var(--sab))]">
        {(tooBig || badType) && (
          <p className="rounded-lg bg-danger/15 px-3 py-2 text-xs text-danger">
            {tooBig
              ? `That clip is ${(file.size / 1024 / 1024).toFixed(0)}MB — the limit is ${maxMb}MB.`
              : "That video format isn't supported."}
          </p>
        )}

        {captionField}

        {/*
          Who it goes to.
        
          Shows have had this since they existed and a Shot never did —
          every one was public to whoever could already see you, with no
          say in it. Two buttons rather than a menu: there are two rooms,
          and a menu to choose between two things is a menu too many.
        
          The rule itself is in the shots select policy (0210), not here.
          This only decides what gets written.
        */}
        {/* The mix. Adding a song used to silence the clip outright; now
            both play, and this sets how loud the clip is under the song.
            Heard here as it will be heard in the feed (shotSound). */}
        {mode === "shot" && track && isVideo && (
          <label className="flex items-center gap-2.5 text-xs font-bold text-white/80" data-clip-mix>
            <Volume2 size={13} className="shrink-0" />
            <span className="shrink-0">Clip sound</span>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={Math.round(mixLevel * 100)}
              onChange={(e) => onClipVolume?.(Number(e.target.value) / 100)}
              aria-label="Clip sound under the song"
              className="h-1 min-w-0 flex-1 accent-accent"
            />
            <span className="w-9 shrink-0 text-right tabular-nums text-white/60">{Math.round(mixLevel * 100)}%</span>
          </label>
        )}

        <div className="flex items-center gap-2" role="group" aria-label="Who can see this Shot">
          <RoomButton
            label="Everyone"
            active={audience === "everyone"}
            onClick={() => setAudience("everyone")}
          >
            <Globe size={13} />
          </RoomButton>
          <RoomButton
            label="Hype buddies"
            active={audience === "hypers"}
            onClick={() => setAudience("hypers")}
          >
            <Users size={13} />
          </RoomButton>
          <span className="flex-1" />
          {/* Posts have had this since 0017 and Shots never did, which is
              the wrong way round if anything: a Shot is the thing people
              film in the evening and want out when somebody is awake. */}
          <RoomButton
            label={scheduleAt ? "Scheduled" : "Later"}
            active={!!scheduleAt}
            onClick={() => setSchedulePicker(true)}
          >
            <Clock size={13} />
          </RoomButton>
          {scheduleAt && (
            <button
              type="button"
              onClick={() => {
                setScheduleAt(null);
                setScheduleError(null);
              }}
              aria-label="Post now instead"
              className="text-white/50 transition-colors hover:text-white"
            >
              <X size={14} />
            </button>
          )}
        </div>

        {/* Its own line. The row above already holds four controls and a
            fifth overflows a 375px screen. */}
        <div className="flex items-center gap-2">
          {/* A switch, asked for 3 Dec, the same as on a new post. */}
          <button
            type="button"
            role="switch"
            aria-checked={!closeComments}
            aria-label="Comments"
            onClick={() => setCloseComments((v) => !v)}
            className="flex h-9 items-center gap-2 rounded-pill border border-white/25 pl-3 pr-1.5 text-xs font-bold text-white/80 transition active:scale-95"
          >
            {closeComments ? <MessageCircleOff size={13} /> : <MessageCircle size={13} />}
            Comments
            <SwitchTrack on={!closeComments} small />
          </button>
        </div>

        {scheduleError && (
          <p className="rounded-lg bg-danger/15 px-3 py-2 text-xs text-danger">{scheduleError}</p>
        )}

        <div className="flex items-center justify-between gap-3">
          <span className="text-[11px] text-white/50">
            {caption.length}/280
          </span>
          <button
            type="button"
            onClick={() => publish()}
            disabled={busy || tooBig || badType}
            className="flex items-center gap-2 rounded-pill bg-accent px-6 py-3 text-sm font-bold text-accent-ink transition active:scale-95 disabled:opacity-50"
          >
            {busy ? (scheduleAt ? "Scheduling…" : "Posting…") : scheduleAt ? "Schedule" : "Post Shot"}
            {!busy && <SendIcon size={15} weight="fill" />}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Which room a Shot goes to. Lit when chosen; outlined when not. */
function RoomButton({
  label,
  active,
  onClick,
  children,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex h-9 items-center gap-1.5 rounded-pill px-3 text-xs font-bold transition active:scale-95 ${
        active
          ? "bg-white text-black"
          : "border border-white/25 text-white/70"
      }`}
    >
      {children}
      {label}
    </button>
  );
}

/** One of the two places a Show can go: small, a dark icon tile then the words. */
function ShareButton({
  label,
  tone,
  disabled,
  onClick,
  children,
}: {
  label: string;
  tone: "white" | "lime";
  disabled: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`flex h-11 items-center gap-2 rounded-[15px] pl-1.5 pr-3.5 text-[13px] font-extrabold text-black transition active:scale-95 disabled:opacity-50 ${
        tone === "lime" ? "bg-accent" : "bg-white"
      }`}
    >
      <span aria-hidden className={`flex h-8 w-8 items-center justify-center rounded-[11px] bg-black ${tone === "lime" ? "text-accent" : "text-white"}`}>
        {children}
      </span>
      {label}
    </button>
  );
}
