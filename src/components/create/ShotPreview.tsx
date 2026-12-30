"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Clock, Globe, ImageIcon, Music, Play, Users, Volume2, VolumeX, X } from "lucide-react";
import { SchedulePicker } from "@/components/post/SchedulePicker";
import { scheduleState } from "@/lib/post-compose";
import { SwitchTrack } from "@/components/ui/SwitchTrack";
import { TopicSuggestions } from "@/components/post/TopicSuggestions";
import { DEFAULT_SHOT_DETAILS, type ShotDetails } from "@/lib/shot-details";
import { hasCustomSettings, shotSettingsReady, type ShotSettings } from "@/lib/shot-settings";
import { createClient } from "@/lib/supabase/client";
import { useToast } from "@/components/ui/ToastProvider";
import { extractHashtags, extractMentions } from "@/lib/content-utils";
import { TAG_LIMIT_MESSAGE, acceptCaptionEdit, captionTagsOk, tagCounter } from "@/lib/caption-tags";
import { MAX_SHOT_MB, MAX_SHOW_MB } from "@/lib/video-poster";
import {
  SuggestionDropdown,
  applySuggestion,
  useMentionHashtag,
} from "@/components/ui/MentionHashtagPicker";
import { claimPreview, type Track } from "@/lib/music";
import { playbackWindow, trimToStore, type Trim } from "@/lib/shot-trim";
import { DEFAULT_CLIP_UNDER_SONG, shotSound, windowSeek } from "@hypefy/core/shot-playback";
import { playOrSilence, setClipVolume } from "@/lib/clip-volume";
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
import { useWideShots } from "@/lib/wide-shots";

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
  initialDetails = DEFAULT_SHOT_DETAILS,
  onDetailsChange,
  onBack,
  onDone,
  layers = [],
  collabId,
  clipVolume,
  onEditCover,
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
  /** Who can watch and the other choices, as they were last time. */
  initialDetails?: ShotDetails;
  /** Told of every change to them, so a draft and a step back keep them too. */
  onDetailsChange?: (details: ShotDetails) => void;
  onBack: () => void;
  onDone: () => void;
  /** What was arranged on a Show, if anything was. */
  layers?: ShowLayer[];
  /** The shared Show this one is being added to, if any. */
  collabId?: string;
  /** A Shot's own sound under its song, 0 to 1. Set in the editor's Sound row. */
  clipVolume?: number;
  /** Back to the editor with Cover open. */
  onEditCover?: () => void;
}) {
  const supabase = useMemo(() => createClient(), []);
  const toast = useToast();
  const { uploadShot } = useUpload();
  const [caption, setCaptionState] = useState(initialCaption);
  /** Set when a 7th hashtag was just refused; cleared by the next edit that goes in. */
  const [tagRefused, setTagRefused] = useState(false);
  /** Every edit to the caption, typed, picked or pasted, comes through here. */
  function setCaption(next: string) {
    const { text, refused } = acceptCaptionEdit(caption, next);
    setTagRefused(refused);
    if (refused) return;
    setCaptionState(text);
    onCaptionChange?.(text);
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
  const [closeComments, setCloseComments] = useState(initialDetails.closeComments);
  const [busy, setBusy] = useState(false);
  /** Who the Show goes to, and who it is kept from. Shows only. */
  const [audience, setAudience] = useState<ShowAudience>(initialDetails.audience);
  /** When it should go up, or null for now. Shots only. */
  const [scheduleAt, setScheduleAt] = useState<string | null>(initialDetails.scheduleAt);
  /** How long a Show stays up. Shows only; a Shot does not expire. */
  const [lifetime, setLifetime] = useState<ShowLifetime>(initialDetails.lifetime);
  const [schedulePicker, setSchedulePicker] = useState(false);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [hiddenFrom, setHiddenFrom] = useState<string[]>(initialDetails.hiddenFrom);
  /** The Shot playing full screen, opened from the cover's Preview. */
  const [previewing, setPreviewing] = useState(false);
  /** More settings (0231). Shown only once the database has the columns. */
  const [moreOpen, setMoreOpen] = useState(false);
  const [settings, setSettings] = useState<ShotSettings>(initialDetails.settings);
  useEffect(() => {
    onDetailsChange?.({ audience, closeComments, scheduleAt, settings, lifetime, hiddenFrom });
  }, [onDetailsChange, audience, closeComments, scheduleAt, settings, lifetime, hiddenFrom]);
  const [settingsReady, setSettingsReady] = useState(false);
  useEffect(() => {
    if (mode !== "shot") return;
    let live = true;
    void shotSettingsReady(supabase).then((ok) => {
      if (live) setSettingsReady(ok);
    });
    return () => {
      live = false;
    };
  }, [mode, supabase]);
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
    // The box already refuses a 7th tag; this covers a caption that
    // arrived over the limit (a draft carried in from before it).
    if (!captionTagsOk(caption)) {
      setTagRefused(true);
      return;
    }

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
        // Only once the columns exist; before that the switches are hidden
        // and these are the defaults, which write nothing.
        settings: settingsReady ? settings : null,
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

  /** Desktop studio (U1): see the wide branch of the details page below. */
  const wide = useWideShots();

  const captionField = (
    <div className={mode === "shot" ? "relative flex-1" : "relative"}>
      {/* On a Show the field sits at the bottom of the picture, so the
          suggestions open above it; on a Shot it is at the top of the
          page, so they open below. */}
      {suggestions.length > 0 && (
        <div className={`absolute left-0 right-0 z-20 ${mode === "shot" ? "top-full mt-2" : "bottom-full mb-2"}`}>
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
        placeholder={mode === "shot" ? "Say something… #hashtags @mentions" : "Say something… use #hashtags"}
        aria-label="Caption"
        className={
          mode === "shot"
            ? "h-full min-h-[150px] w-full resize-none rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-sm text-white outline-none transition placeholder:text-white/40 focus:border-white/30"
            : "w-full resize-none rounded-2xl border border-white/15 bg-black/50 px-4 py-3 text-sm text-white outline-none backdrop-blur-sm transition placeholder:text-white/45 focus:border-white/35"
        }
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
      <div data-desktop-frame className="fixed inset-0 z-[200] flex flex-col bg-black px-2 pb-[max(0.75rem,var(--sab))] pt-[max(0.5rem,var(--sat))]">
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
            {(tagRefused || !captionTagsOk(caption)) && (
              <p role="status" className="mb-2 rounded-lg bg-black/60 px-3 py-2 text-xs font-semibold text-danger" data-tag-limit>
                {TAG_LIMIT_MESSAGE} {tagCounter(caption)}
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

  /*
   * The Shot's details page, layout A (picked 4 Dec): the cover in portrait
   * on the left with Preview at its top right and Edit cover at its bottom
   * left, the caption beside it, and the settings in a card below, the same
   * rows and switch as a post's Details page.
   *
   * Preview opens the Shot full screen, played by the feed's rules (trim,
   * song, clip under the song) — the guarantee this screen used to give by
   * being that player itself.
   */
  /* The details page's parts, named so the phone page and the desktop
     studio draw the same pieces, one arrangement each. */
  const cover = (
        <div className={`relative aspect-[9/16] ${wide ? "h-full max-h-[820px] ring-1 ring-white/10" : "w-[120px]"} shrink-0 overflow-hidden rounded-2xl bg-neutral-900`} data-cover>
          {isVideo ? (
            <video
              src={url}
              poster={BLANK_POSTER}
              muted
              playsInline
              preload="metadata"
              className="absolute inset-0 h-full w-full object-cover"
              // The cover, not a player: held on the chosen frame.
              onLoadedMetadata={(e) => {
                e.currentTarget.currentTime = coverTime ?? playWindow.start;
              }}
            />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={url} alt="" className="absolute inset-0 h-full w-full object-cover" />
          )}
          {mode === "shot" && <ShotLayers layers={layers} />}
          {isVideo && (
            <button
              type="button"
              // Opening Preview is a tap, which lets a browser play sound, so
              // it opens heard (8 Dec: it opened silent, with the speaker
              // the only way to hear it). Refused anyway, it falls back below.
              onClick={() => {
                setPreviewMuted(false);
                setPreviewing(true);
              }}
              className="absolute right-1.5 top-1.5 flex h-7 items-center gap-1 rounded-pill bg-black/60 pl-2 pr-2.5 text-[11px] font-bold text-white backdrop-blur-sm active:scale-95"
            >
              <Play size={11} className="fill-current" />
              Preview
            </button>
          )}
          {isVideo && onEditCover && (
            <button
              type="button"
              onClick={onEditCover}
              className="absolute bottom-1.5 left-1.5 flex h-7 items-center gap-1 rounded-pill bg-white/90 pl-2 pr-2.5 text-[11px] font-bold text-black active:scale-95"
            >
              <ImageIcon size={11} />
              Edit cover
            </button>
          )}
        </div>
  );
  const captionColumn = (
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span className="text-xs font-bold text-white/70">Caption</span>
          {captionField}
          <span className="flex justify-between gap-2 text-[11px] text-white/45">
            <span data-tag-counter>{tagCounter(caption)}</span>
            <span>{caption.length}/280</span>
          </span>
          {(tagRefused || !captionTagsOk(caption)) && (
            <span role="status" className="text-[11px] font-semibold text-danger" data-tag-limit>
              {TAG_LIMIT_MESSAGE}
            </span>
          )}
        </div>
  );
  const settingsBlock = (
    <>
      <div className="px-4 pt-3">
        <TopicSuggestions
          caption={caption}
          onPick={(tag) => {
            const next = caption.trimEnd() + (caption.trim() ? " " : "") + "#" + tag;
            if (next.length <= 280) setCaption(next);
          }}
        />
      </div>

      {(tooBig || badType) && (
        <p className="mx-4 mt-3 rounded-lg bg-danger/15 px-3 py-2 text-xs text-danger">
          {tooBig
            ? `That clip is ${(file.size / 1024 / 1024).toFixed(0)}MB — the limit is ${maxMb}MB.`
            : "That video format isn't supported."}
        </p>
      )}

      <div className="mx-4 mt-3 flex flex-col rounded-2xl border border-white/10 bg-white/[0.03]" data-settings-card>
        {/*
          Who it goes to. The rule itself is in the shots select policy
          (0210), not here. This only decides what gets written.
        */}
        <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] px-3.5 py-2.5">
          <span className="text-sm font-semibold text-white">Who can watch</span>
          <div className="flex rounded-pill bg-white/[0.08] p-[3px]" role="group" aria-label="Who can see this Shot">
            <RoomButton label="Everyone" active={audience === "everyone"} onClick={() => setAudience("everyone")}>
              <Globe size={12} />
            </RoomButton>
            <RoomButton label="Hype buddies" active={audience === "hypers"} onClick={() => setAudience("hypers")}>
              <Users size={12} />
            </RoomButton>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={!closeComments}
          aria-label="Comments"
          onClick={() => setCloseComments((v) => !v)}
          className="flex items-center justify-between border-b border-white/[0.07] px-3.5 py-3 text-left"
        >
          <span className="text-sm font-semibold text-white">Comments</span>
          <SwitchTrack on={!closeComments} />
        </button>
        <button
          type="button"
          onClick={() => setSchedulePicker(true)}
          className={`flex items-center justify-between px-3.5 py-3 text-left ${settingsReady ? "border-b border-white/[0.07]" : ""}`}
        >
          <span className="text-sm font-semibold text-white">Schedule</span>
          <span className="flex items-center gap-1 text-xs text-white/50">
            {scheduleAt ? "Scheduled" : "Post now"}
            <ChevronRight size={14} />
          </span>
        </button>
        {settingsReady && (
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            className="flex items-center justify-between px-3.5 py-3 text-left"
            data-more-settings
          >
            <span className="text-sm font-semibold text-white">More settings</span>
            <span className="flex items-center gap-1 text-xs text-white/50">
              {hasCustomSettings(settings) ? "Changed" : "Hype count, shares, rehypes"}
              <ChevronRight size={14} />
            </span>
          </button>
        )}
      </div>
      {scheduleAt && (
        <button
          type="button"
          onClick={() => {
            setScheduleAt(null);
            setScheduleError(null);
          }}
          className="mx-4 mt-2 self-end text-xs font-semibold text-white/50"
        >
          Post now instead
        </button>
      )}
      {scheduleError && (
        <p className="mx-4 mt-2 rounded-lg bg-danger/15 px-3 py-2 text-xs text-danger">{scheduleError}</p>
      )}
    </>
  );
  const overlays = (
    <>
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

      {moreOpen && (
        <div data-desktop-frame className="fixed inset-0 z-[210] flex items-end bg-black/60" onClick={() => setMoreOpen(false)}>
          <div
            role="dialog"
            aria-label="More settings"
            onClick={(e) => e.stopPropagation()}
            className="w-full rounded-t-3xl bg-elevated px-4 pb-[max(1rem,var(--sab))] pt-3"
          >
            <div aria-hidden className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/20" />
            <h2 className="mb-1 text-base font-extrabold text-white">More settings</h2>
            <p className="mb-3 text-xs text-white/50">You still see your own counts.</p>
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
            />
            <button
              type="button"
              onClick={() => setMoreOpen(false)}
              className="mt-3 h-12 w-full rounded-2xl bg-white/[0.08] text-sm font-bold text-white"
            >
              Done
            </button>
          </div>
        </div>
      )}

      {/*
        The Shot as the feed will play it: the trimmed window on a loop, and
        with a song, the song with the clip under it at the chosen level
        (shotSound). Starts silent because a browser refuses to autoplay with
        sound; the sound button is a gesture, so it is allowed.
      */}
      {previewing && isVideo && (
        <div data-desktop-frame className="fixed inset-0 z-[220] bg-black" data-shot-preview-player>
          <video poster={BLANK_POSTER}
            ref={clipRef}
            src={url}
            className="absolute inset-0 h-full w-full object-contain"
            autoPlay
            // Native loop runs to the end of the file, past the trim, so a
            // trimmed clip loops in onTimeUpdate instead, as the feed's does.
            loop={playWindow.end === null}
            muted={sound.clipMuted}
            playsInline
            onLoadedMetadata={(e) => {
              setClipVolume(e.currentTarget, sound.clipVolume);
              if (playWindow.start > 0) e.currentTarget.currentTime = playWindow.start;
              if (!sound.clipMuted) void playOrSilence(e.currentTarget, () => setPreviewMuted(true));
            }}
            onTimeUpdate={(e) => {
              const to = windowSeek(e.currentTarget.currentTime, playWindow);
              if (to !== null) e.currentTarget.currentTime = to;
            }}
          />
          <ShotLayers layers={layers} />
          <div className="absolute inset-x-0 top-0 flex items-center justify-between px-4 pt-[max(1rem,var(--sat))]">
            <button
              type="button"
              onClick={() => {
                setPreviewing(false);
                setPreviewMuted(true);
              }}
              aria-label="Close preview"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm active:scale-95"
            >
              <X size={20} />
            </button>
            <div className="flex items-center gap-2">
              {track && (
                <span className="flex items-center gap-1.5 rounded-pill bg-black/45 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-sm">
                  <Music size={13} />
                  <span className="max-w-[160px] truncate">{track.title}</span>
                </span>
              )}
              <button
                type="button"
                onClick={() => setPreviewMuted((m) => !m)}
                aria-label={previewMuted ? "Turn sound on" : "Turn sound off"}
                aria-pressed={!previewMuted}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm active:scale-95"
              >
                {previewMuted ? <VolumeX size={18} /> : <Volume2 size={18} />}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
  const postLabel = busy ? (scheduleAt ? "Scheduling…" : "Posting…") : scheduleAt ? "Schedule" : "Post Shot";

  /*
   * Desktop studio (U1, picked 9 Dec): the cover big on the left, the caption
   * and settings on the right, Post Shot in the header. A platform-forced
   * difference under the parity rule: a phone has no room for two panes, so
   * phones (and the Expo app) keep layout A below. Only with a mouse on a
   * window 1024px or wider (useWideShots). Covers the rail, as the editor
   * before it does, so the flow can't be left half-way by a stray click.
   */
  if (wide) {
    return (
      <div className="fixed inset-0 z-[200] flex flex-col bg-background" data-shot-details data-shot-studio>
        <div className="flex h-16 shrink-0 items-center gap-2 border-b border-border/60 px-4">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to edit"
            className="flex h-10 w-10 items-center justify-center rounded-full text-white transition-colors hover:bg-white/5"
          >
            <ChevronLeft size={24} strokeWidth={2.4} />
          </button>
          <h1 className="flex-1 text-lg font-extrabold text-white">Details</h1>
          <button
            type="button"
            onClick={() => publish()}
            disabled={busy || tooBig || badType}
            className="h-11 rounded-2xl bg-white/[0.14] px-7 text-sm font-extrabold text-white transition hover:bg-white/[0.2] disabled:opacity-50"
            data-post-shot
          >
            {postLabel}
          </button>
        </div>
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_420px]">
          <div className="flex min-h-0 items-center justify-center p-8" data-studio-media>
            {cover}
          </div>
          <div className="no-scrollbar flex min-h-0 flex-col overflow-y-auto border-l border-border/60 py-6" data-studio-details>
            <div className="flex min-h-[180px] px-4">{captionColumn}</div>
            {settingsBlock}
          </div>
        </div>
        {overlays}
      </div>
    );
  }

  return (
    <div data-desktop-frame className="fixed inset-0 z-[200] flex flex-col overflow-y-auto bg-background pb-[max(0.75rem,var(--sab))] pt-[max(0.5rem,var(--sat))]" data-shot-details>
      <div className="flex items-center gap-2 px-4 pb-2">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to edit"
          className="-ml-2 flex h-11 w-11 items-center justify-center text-white active:scale-95"
        >
          <ChevronLeft size={24} strokeWidth={2.4} />
        </button>
        <h1 className="text-lg font-extrabold text-white">Details</h1>
      </div>
      <div aria-hidden className="flex gap-1.5 px-4 pb-4">
        <span className="h-[3px] flex-1 rounded-full bg-accent/40" />
        <span className="h-[3px] flex-1 rounded-full bg-accent" />
      </div>

      <div className="flex gap-3 px-4">
{cover}
{captionColumn}
      </div>

{settingsBlock}

      <div className="mt-auto flex gap-2.5 px-4 pt-4">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to edit"
          className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] text-white active:scale-95"
        >
          <ChevronLeft size={20} />
        </button>
        {/* Grey with no arrow, asked for 4 Dec. */}
        <button
          type="button"
          onClick={() => publish()}
          disabled={busy || tooBig || badType}
          className="h-[52px] flex-1 rounded-2xl bg-white/[0.14] text-base font-extrabold text-white transition active:scale-[0.98] disabled:opacity-50"
          data-post-shot
        >
          {postLabel}
        </button>
      </div>

{overlays}
    </div>
  );
}

/** One row of More settings: the words, then a switch. */
function SettingRow({ label, on, onToggle }: { label: string; on: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={onToggle}
      className="flex w-full items-center justify-between border-b border-white/[0.07] py-3.5 text-left last:border-b-0"
    >
      <span className="text-sm font-semibold text-white">{label}</span>
      <SwitchTrack on={on} />
    </button>
  );
}

/** Which room a Shot goes to: one half of a two-way switch, lit when chosen. */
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
      className={`flex h-8 items-center gap-1 rounded-pill px-2.5 text-xs font-bold transition active:scale-95 ${
        active ? "bg-white text-black" : "text-white/70"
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
