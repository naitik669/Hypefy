"use client";

import { DEFAULT_CLIP_UNDER_SONG } from "@hypefy/core/shot-playback";
import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { safeBack } from "@/lib/safe-back";
import {
  X,
  RefreshCw,
  Timer,
  Music,
  Sparkles,
  Images,
  AlertCircle,
  Video,
  Camera,
  Plus,
  Blend,
  Zap,
  ZapOff,
} from "lucide-react";
import { canTorch, setTorch } from "@/lib/torch";
import { useCamera } from "@/lib/useCamera";
import { useVideoRecorder } from "@/lib/useVideoRecorder";
import { useOverlayBackButton } from "@/lib/overlay-stack";
import { haptics } from "@/lib/haptics";
/**
 * The three heavy screens behind the camera, loaded when reached.
 *
 * Each is already rendered conditionally — the song picker only while
 * it is open, the Shot editor only once a clip is in hand, the Show
 * editor only on the arrange step — so splitting them costs nothing
 * in behaviour and takes them out of the chunk that loads when the
 * camera opens, before the user has even chosen what they are making.
 * TrackPicker is the worst of the three to carry around: it is also
 * statically imported by six other files, including AnthemChip, which
 * puts it on every profile page.
 */
const TrackPicker = dynamic(
  () => import("@/components/music/TrackPicker").then((m) => m.TrackPicker),
  { ssr: false },
);
import { ShotPreview } from "@/components/create/ShotPreview";
const ShowEditor = dynamic(
  () => import("@/components/shows/ShowEditor").then((m) => m.ShowEditor),
  { ssr: false },
);
import { useObjectUrl } from "@/lib/object-url";
import type { ShowLayer } from "@/lib/show-layers";
import { takeCarried } from "@/lib/show-carry";
import { flattenDrawing } from "@/lib/draw";
import type { ShowDrawing } from "@/components/shows/ShowEditor";
const ShotEditor = dynamic(
  () => import("@/components/create/ShotEditor").then((m) => m.ShotEditor),
  { ssr: false },
);
import {
  FilterCarousel,
  useFilterState,
  viewfinderFilter,
} from "@/components/camera/FilterCarousel";
import type { Track } from "@/lib/music";
import { DEFAULT_SHOT_DETAILS, readShotDetails, type ShotDetails } from "@/lib/shot-details";
import { BLANK_POSTER } from "@/lib/blank-poster";
import { MAX_SHOT_MB } from "@/lib/video-poster";
import { MAX_SHOT_SECS, MAX_SHOW_SECS, type Trim } from "@/lib/shot-trim";
import { pickProblem } from "@/lib/pick-check";
import { capturePoster } from "@/lib/video-poster";
import { isVideoFile } from "@/lib/video-mime";
import { useToast } from "@/components/ui/ToastProvider";
import {
  MAX_DRAFTS,
  deleteDraft,
  listDrafts,
  saveDraft,
  type CreationDraft,
  type DraftEdit,
} from "@/lib/creation-drafts";
import { ConstructionNote, DraftStrip, LeaveSheet } from "@/components/create/CreateExtras";
import { TextShowComposer } from "@/components/shows/TextShowComposer";
import { AlbumSheet } from "@/components/shows/AlbumSheet";

export type CreateMode = "shot" | "show";

/**
 * The arrange step, wrapped so the blob URL is minted only when it is on
 * screen.
 *
 * useObjectUrl takes a File and cannot be called for a `captured` that
 * may be null, and a video Show never reaches the editor at all — so a
 * component of its own is both the simpler and the cheaper shape.
 */
function ShowArrange({
  file,
  collabId,
  onCancel,
  onDone,
}: {
  file: File;
  /** Answering a shared Show, so its sticker may be waiting to be carried. */
  collabId?: string;
  onCancel: () => void;
  onDone: (layers: ShowLayer[], drawing: ShowDrawing | null) => void;
}) {
  /*
   * Taken once, when the editor opens. `takeCarried` also forgets it, so
   * backing out and coming in again starts from a clean picture rather than
   * stacking the same sticker twice — it belongs to the one Show being made.
   */
  const [carried] = useState<ShowLayer[]>(() => (collabId ? takeCarried(collabId) : []));
  return (
    <ShowEditor
      photoUrl={useObjectUrl(file)}
      initial={carried}
      onCancel={onCancel}
      onPublish={onDone}
    />
  );
}

/** How long the note on an unbuilt control stays up. */
const NOTE_MS = 2600;

/**
 * Post is here to switch to, not to do: it leaves for the composer. Live is
 * here because it is coming: tapping it says so and changes nothing.
 */
const MODES: { id: CreateMode | "post" | "live"; label: string }[] = [
  { id: "post", label: "Post" },
  { id: "shot", label: "Shot" },
  { id: "show", label: "Show" },
  { id: "live", label: "Live" },
];

/** Duration caps, in the order the button cycles through them. */
const DURATIONS = [15, 30, 60];

/**
 * Fullscreen, camera-first creator.
 *
 * Replaces CreateSheet, which was a bottom-sheet carousel that only routed
 * elsewhere. The camera runs behind the whole UI and the mode switcher sits
 * along the bottom, so choosing what to make no longer means leaving the
 * screen and coming back.
 *
 * A state machine rather than sub-routes — the same shape /shows/add already
 * uses — because the camera stream must survive switching modes, and a route
 * change would tear it down and re-prompt for permission.
 */
export function CreateScreen({
  userId,
  initialMode = "shot",
  collabId,
  askedForLive = false,
  initialTrack = null,
}: {
  /** A song to start with: "Use this sound" from a sound's page. */
  initialTrack?: Track | null;
  userId: string;
  /** They chose Live from the (+) menu: open with the note on its tab. */
  askedForLive?: boolean;
  /**
   * Which mode to land in. Shot is the default because it is what the camera
   * is already pointed at; holding (+) picks a different one, and arriving on
   * the wrong tab and having to switch would undo the whole point of the
   * shortcut.
   */
  initialMode?: CreateMode;
  /** The shared Show this is being added to, from ?collab=. */
  collabId?: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [mode, setMode] = useState<CreateMode>(initialMode);
  const [maxSeconds, setMaxSeconds] = useState(DURATIONS[0]);
  const [track, setTrack] = useState<Track | null>(initialTrack);
  const [trackOpen, setTrackOpen] = useState(false);
  const [captured, setCaptured] = useState<File | null>(null);
  /**
   * Where this Shot is coming from.
   *
   * Opening the creator used to point a live camera at you before you had
   * said you wanted to record anything — and because useCamera started on
   * mount regardless, it did that in every mode, Post and Live included.
   * Most Shots are a clip somebody already has, so choosing one is the
   * landing state and the camera is a thing you ask for.
   *
   * A Show is the opposite: it is the moment, so its camera is already up
   * when you arrive, with the gallery, text and an album beside it.
   */
  const [source, setSource] = useState<"pick" | "camera">(initialMode === "show" ? "camera" : "pick");
  /** Writing a text Show, instead of taking one. */
  const [writing, setWriting] = useState(false);
  /** Files chosen for an album, while it is being put together. */
  const [albumFiles, setAlbumFiles] = useState<File[] | null>(null);
  const albumRef = useRef<HTMLInputElement>(null);
  /**
   * What the edit stage settled on, once it has been through. Null means the
   * clip has not been edited yet, which is what puts the editor on screen.
   */
  const [edited, setEdited] = useState<{
    duration: number;
    trim: Trim;
    coverTime: number | null;
  } | null>(null);
  /** Past the editor, on the caption. Kept apart from `edited` so stepping
   *  back to the editor does not throw the edit away. */
  const [captioning, setCaptioning] = useState(false);
  /**
   * What has been arranged on a photo Show, once the editor has been
   * through. Null means it has not, which is what puts the editor on
   * screen — the same shape `edited` uses for a Shot, and for the same
   * reason: stepping back to arrange again must not lose the layers.
   */
  const [arranged, setArranged] = useState<ShowLayer[] | null>(null);
  /**
   * Words and emoji placed over a Shot in the editor. Kept here rather than
   * in the editor so stepping on to the caption and back keeps them, and
   * so a draft can.
   */
  const [decor, setDecor] = useState<ShowLayer[]>([]);
  /** The clip's level under its song, set on the caption screen. */
  const [clipVolume, setClipVolume] = useState(DEFAULT_CLIP_UNDER_SONG);
  /** A tool the editor opens on: "Edit cover" on the caption screen asks for Cover. */
  const [editorTool, setEditorTool] = useState<"trim" | "cover" | null>(null);
  /** The photo with what was drawn on it painted in, when anything was. */
  const [drawn, setDrawn] = useState<File | null>(null);
  const [caption, setCaption] = useState("");
  /** Who can watch and the rest of the details page, kept here for the same reason. */
  const [details, setDetails] = useState<ShotDetails>(DEFAULT_SHOT_DETAILS);
  /** The edit as it stands in the editor right now, for a draft saved from there. */
  const liveEdit = useRef<DraftEdit | null>(null);
  /** Drafts kept on this device, and which one (if any) is open. */
  const [drafts, setDrafts] = useState<CreationDraft[]>([]);
  const [draftId, setDraftId] = useState<string | null>(null);
  /** The question asked before work in progress is left. */
  const [leaving, setLeaving] = useState(false);
  const [saving, setSaving] = useState(false);
  /** Which unbuilt control is saying so. */
  const [note, setNote] = useState<"live" | "effects" | null>(askedForLive ? "live" : null);
  const noteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Why the file just chosen cannot be used, said where it was chosen. */
  const [pickError, setPickError] = useState<string | null>(null);
  const galleryRef = useRef<HTMLInputElement>(null);

  const close = () => safeBack(router);

  /**
   * Back, one step at a time.
   *
   * The hardware Back button used to leave the creator from anywhere in it,
   * caption screen included, and the clip went with it. A clip recorded here
   * cannot be chosen again from the gallery.
   */
  function back() {
    if (leaving) return setLeaving(false);
    if (captured) {
      // Caption → editor keeps everything. Anything further back would drop
      // the clip, so that is asked about first.
      // A video Show steps back to its editor too, now that it has one.
      if (captioning && (mode === "shot" || isVideoFile(captured))) return setCaptioning(false);
      // A photo Show goes caption → arrange, which keeps everything.
      if (arranged && mode === "show" && !isVideoFile(captured)) {
        setDrawn(null);
        return setArranged(null);
      }
      return setLeaving(true);
    }
    if (albumFiles) return setAlbumFiles(null);
    if (writing) return setWriting(false);
    // A Show has no screen behind its camera: back leaves.
    if (source === "camera" && mode !== "show") return setSource("pick");
    close();
  }
  useOverlayBackButton(true, back);

  useEffect(() => {
    let live = true;
    void listDrafts(userId).then((d) => {
      if (live) setDrafts(d);
    });
    return () => {
      live = false;
      if (noteTimer.current) clearTimeout(noteTimer.current);
    };
  }, [userId]);

  // The note that greets someone who chose Live from the (+) menu goes away
  // on its own, like the ones raised by a tap.
  useEffect(() => {
    if (!askedForLive) return;
    noteTimer.current = setTimeout(() => setNote(null), NOTE_MS);
  }, [askedForLive]);

  function sayUnderConstruction(which: "live" | "effects") {
    haptics.tap();
    setNote(which);
    if (noteTimer.current) clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => setNote(null), NOTE_MS);
  }

  function noteEdit(edit: DraftEdit) {
    liveEdit.current = edit;
  }

  /** Put everything about the clip in hand down. */
  function clearWork() {
    setCaptured(null);
    setEdited(null);
    setCaptioning(false);
    setDecor([]);
    setClipVolume(DEFAULT_CLIP_UNDER_SONG);
    setCaption("");
    setDetails(DEFAULT_SHOT_DETAILS);
    setDraftId(null);
    setLeaving(false);
    liveEdit.current = null;
  }

  function startWith(file: File) {
    clearWork();
    setCaptured(file);
  }

  async function removeDraft(id: string) {
    await deleteDraft(id);
    setDrafts((prev) => prev.filter((d) => d.id !== id));
  }

  function discard() {
    // Opened from a draft, so discarding is deleting that draft.
    if (draftId) void removeDraft(draftId);
    clearWork();
  }

  async function keepAsDraft() {
    if (!captured || saving) return;
    setSaving(true);
    const isShot = mode === "shot";
    const edit = isShot ? (captioning ? edited : (liveEdit.current ?? edited)) : null;
    // A still to know it by. Never worth failing the save over.
    let thumb: Blob | null = null;
    if (isVideoFile(captured)) {
      const url = URL.createObjectURL(captured);
      thumb = await capturePoster(url, edit?.coverTime ?? null).catch(() => null);
      URL.revokeObjectURL(url);
    } else {
      thumb = captured;
    }
    const draft: CreationDraft = {
      id: draftId ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      userId,
      mode,
      file: captured,
      thumb,
      track,
      edit,
      caption,
      details,
      layers: decor,
      clipVolume,
      savedAt: Date.now(),
    };
    const result = await saveDraft(draft);
    setSaving(false);
    if (result === "full") {
      setLeaving(false);
      toast(`You have ${MAX_DRAFTS} drafts. Delete one to save another.`, "error");
      return;
    }
    if (result === "failed") {
      setLeaving(false);
      toast("This device couldn't store the draft.", "error");
      return;
    }
    setDrafts((prev) => [draft, ...prev.filter((d) => d.id !== draft.id)]);
    clearWork();
    toast("Saved to drafts", "success");
  }

  function resume(d: CreationDraft) {
    haptics.tap();
    clearWork();
    setMode(d.mode);
    setTrack(d.track);
    setEdited(d.edit);
    setCaption(d.caption);
    setDetails(readShotDetails(d.details));
    setDecor(d.layers ?? []);
    setClipVolume(d.clipVolume ?? DEFAULT_CLIP_UNDER_SONG);
    // Kept before drafts remembered who they were for, so it opens as
    // Everyone whatever was picked. Said, because posting it is public.
    if (!d.details) toast("This is an older draft. Check who can watch before you post.");
    // Back on the caption if it had got that far; otherwise the editor.
    setCaptioning(d.mode === "shot" && d.edit !== null);
    setDraftId(d.id);
    setCaptured(d.file);
  }

  /** Published: a draft it came from has done its job. */
  function finish() {
    if (draftId) void deleteDraft(draftId);
    router.replace(mode === "show" ? "/home" : "/shots");
  }

  // Only Shot and Show want a viewfinder. Live has nothing to show yet, so
  // running the camera for it would light the indicator for no reason.
  // Not while writing a text Show: the camera has nothing to do there, and
  // its light would stay on over a page of words.
  const wantsCamera = (mode === "shot" || mode === "show") && source === "camera" && !writing;
  const wantsAudio = mode === "shot";

  // enabled, so the stream is only ever opened once someone asks to record.
  const cam = useCamera({ portrait: true, audio: wantsAudio, enabled: wantsCamera });

  /*
   * The flash, as the camera's torch, where it has one (src/lib/torch.ts).
   * Asked once the camera is ready, and again after a flip: the front
   * camera rarely has one. Set from a promise, never during the effect.
   * Flash is not a separate photo flash: browsers give only the torch.
   */
  const [torchable, setTorchable] = useState(false);
  const [torch, setTorchOn] = useState(false);
  useEffect(() => {
    let dropped = false;
    void Promise.resolve().then(() => {
      if (dropped) return;
      setTorchable(cam.ready && canTorch(cam.streamRef.current?.getVideoTracks()[0]));
      // A new stream (or none) starts with its torch off.
      setTorchOn(false);
    });
    return () => {
      dropped = true;
    };
  }, [cam.ready, cam.facing, cam.streamRef]);
  async function toggleTorch() {
    const next = !torch;
    if (await setTorch(cam.streamRef.current?.getVideoTracks()[0], next)) setTorchOn(next);
  }
  // Filters are for photos, so Show mode only: a Shot records the raw stream.
  const filters = useFilterState();
  const filtering = mode === "show" && filters.open;
  const look = viewfinderFilter(filters.selected);
  const stream = cam.streamRef.current;

  const rec = useVideoRecorder({
    stream,
    maxSeconds,
    onComplete: startWith,
  });

  // Lock background scroll for as long as the creator is mounted.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  async function onShutter() {
    haptics.tap();
    if (mode === "show") {
      const photo = await cam.capturePhoto(`show-${Date.now()}.jpg`, filters.selected);
      if (photo) startWith(photo);
      return;
    }
    if (mode === "shot") {
      rec.recording ? rec.stop() : rec.start();
    }
  }

  function onGallery(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    // Now, not three screens later at the Post button.
    const problem = pickProblem(file, mode === "show" ? "show" : "shot");
    setPickError(problem);
    if (problem) return;
    startWith(file);
  }

  const songPicker = trackOpen ? (
    <TrackPicker
      open={trackOpen}
      onClose={() => setTrackOpen(false)}
      onSelect={(t) => {
        setTrack(t);
        setTrackOpen(false);
      }}
    />
  ) : null;

  // Edit step — trim, cover and sound, before anything is written about it.
  // A Show is a photo: none of these apply, so it goes straight to the
  // caption. A Shot goes through here, whichever way its clip arrived, which
  // is what makes the length rule true of both routes rather than only the
  // other composer.
  const leaveSheet = leaving ? (
    <LeaveSheet
      what={mode === "show" ? "Show" : "Shot"}
      resumed={draftId !== null}
      saving={saving}
      onSave={keepAsDraft}
      onDiscard={discard}
      onStay={() => setLeaving(false)}
    />
  ) : null;

  if (writing && !captured) {
    return (
      <TextShowComposer
        onCancel={() => setWriting(false)}
        onDone={(file) => {
          setWriting(false);
          // Into the same arrange step a photo goes through.
          startWith(file);
        }}
      />
    );
  }

  // The edit stage. A Shot has always come through here; a video Show
  // now does too, for its trim and its cover frame (0216). A photo Show
  // goes to the arrange step below instead — there is nothing to trim on
  // a still, and a cover frame is the still itself.
  if (captured && !captioning && (mode !== "show" || isVideoFile(captured))) {
    return (
      <>
        <ShotEditor
          file={captured}
          track={track}
          initial={edited}
          onEdit={noteEdit}
          onPickSound={() => setTrackOpen(true)}
          onClearSound={() => setTrack(null)}
          onBack={back}
          // A Show plays only its first 30 seconds whatever the file
          // holds, so the window it may pick is 30 — the editor and the
          // viewer agreeing is the whole point of passing this.
          maxSecs={mode === "show" ? MAX_SHOW_SECS : MAX_SHOT_SECS}
          what={mode === "show" ? "Show" : "Shot"}
          // Words and emoji are a Shot's: a video Show has no layer
          // renderer that plays over a clip.
          {...(mode === "shot" ? { layers: decor, onLayers: setDecor, clipVolume, onClipVolume: setClipVolume } : {})}
          openTool={editorTool}
          onNext={(edit) => {
            setEdited(edit);
            setEditorTool(null);
            setCaptioning(true);
          }}
        />
        {songPicker}
        {leaveSheet}
      </>
    );
  }

  // Arrange step — a photo Show is laid out before it is captioned.
  // Video Shows skip it: there is nothing to place on something that
  // moves, and the layer renderer is written against a still frame.
  if (captured && mode === "show" && !isVideoFile(captured) && arranged === null) {
    return (
      <>
        <ShowArrange
          file={captured}
          collabId={collabId}
          onCancel={back}
          onDone={(layers, drawing) => {
            if (!drawing || drawing.strokes.length === 0) return setArranged(layers);
            // The drawing goes into the photo itself before it is shown
            // or sent: there is nothing to keep it apart for.
            void flattenDrawing(captured, drawing.strokes, drawing.frame).then((file) => {
              setDrawn(file);
              setArranged(layers);
            });
          }}
        />
        {leaveSheet}
      </>
    );
  }

  // Preview step — the captured media, caption, hashtags and publish.
  if (captured) {
    return (
      <>
        <ShotPreview
          file={drawn ?? captured}
          mode={mode}
          track={track}
          userId={userId}
          edit={edited ?? undefined}
          initialCaption={caption}
          onCaptionChange={setCaption}
          initialDetails={details}
          onDetailsChange={setDetails}
          onBack={back}
          onDone={finish}
          layers={mode === "shot" ? decor : (arranged ?? [])}
          collabId={collabId}
          clipVolume={clipVolume}
          onEditCover={() => {
            setEditorTool("cover");
            setCaptioning(false);
          }}
        />
        {leaveSheet}
      </>
    );
  }

  return (
    <div data-desktop-frame className="fixed inset-0 z-[200] flex flex-col bg-black">
      {/*
        Viewfinder, framed at the shape it will actually be recorded in.

        It used to be full-bleed with object-cover, and that is why it looked
        zoomed in. A phone screen is about 20:9; no camera is. Covering a
        screen that tall with even a perfect 9:16 stream throws away ~18-20%
        of the WIDTH — and if the device hands back landscape, which plenty do
        in a WebView, it throws away about 75%. Measured, on a 390x844 screen:
        1080x1920 leaves 82% of the width, 1280x720 leaves 26%.

        The framing was also dishonest. MediaRecorder captures the stream
        verbatim, so the crop was never applied to the recording — you framed
        a shot against a picture that was not what you were about to save.

        Letterboxed to 9:16 instead: the whole frame is visible, it matches
        what gets stored, and the black bands are where the chrome already
        sits.
      */}
      {wantsCamera ? (
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="relative aspect-[9/16] max-h-full w-full overflow-hidden">
            <video poster={BLANK_POSTER}
              ref={cam.videoRef}
              autoPlay
              playsInline
              muted
              // A landscape stream (a phone that didn't rotate it) is shown
              // whole rather than cut down to its middle third.
              className={`h-full w-full ${cam.isLandscape ? "object-contain" : "object-cover"} ${
                cam.mirrored ? "[transform:scaleX(-1)]" : ""
              }`}
              style={{ filter: look.filter }}
            />
            {look.tint && (
              <div aria-hidden className="pointer-events-none absolute inset-0" style={{ background: look.tint }} />
            )}
          </div>
        </div>
      ) : (
        <div className="absolute inset-0 bg-gradient-to-b from-elevated to-black" />
      )}

      {/* Choose a clip. Sits where the viewfinder would be, so the thing you
          are most likely to want is the thing under your eyes — and nothing
          is recording while you decide. */}
      {!wantsCamera && (mode === "shot" || mode === "show") && (
        <div className="absolute inset-0 z-[5] flex flex-col items-center justify-center gap-5 px-8">
          <button
            type="button"
            onClick={() => galleryRef.current?.click()}
            className="flex w-full max-w-[300px] flex-col items-center gap-3 rounded-3xl border-2 border-dashed border-white/20 bg-white/[0.03] px-6 py-10 text-center transition-colors hover:border-accent/50 hover:bg-white/[0.06] active:scale-[0.99]"
          >
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/10">
              <Video size={26} className="text-white" />
            </span>
            <span className="text-[15px] font-bold text-white">
              {mode === "show" ? "Choose a photo or video" : "Choose a video"}
            </span>
            <span className="text-[11px] leading-relaxed text-white/45">
              {mode === "show"
                ? "From your gallery"
                : `MP4 · WebM · MOV · up to ${MAX_SHOT_MB}MB · trimmed to ${MAX_SHOT_SECS}s`}
            </span>
          </button>
          <DraftStrip
            drafts={drafts.filter((d) => d.mode === mode)}
            onResume={resume}
            onDelete={(d) => void removeDraft(d.id)}
          />
        </div>
      )}

      {wantsCamera && cam.error && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 bg-black/90 px-8 text-center">
          <AlertCircle size={40} className="text-danger" />
          <p className="text-sm text-white/80">{cam.error}</p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={cam.retry}
              className="rounded-xl bg-accent px-5 py-2.5 text-sm font-bold text-accent-ink"
            >
              Retry
            </button>
            {/* Without the camera a Show can still be words or a photo you
                already have: the rail beside this stays usable too. */}
            <button
              type="button"
              onClick={() => galleryRef.current?.click()}
              className="rounded-xl bg-white/10 px-5 py-2.5 text-sm font-bold text-white"
            >
              Use your gallery
            </button>
          </div>
        </div>
      )}

      {/* ── Top bar (design CM2, 17 Dec 2026): close, the flash, and a
          spacer where the design's settings gear sits — there are no camera
          settings to open yet, and a gear that opens nothing is worse than
          none. ───────────────────────────────────────────────────── */}
      <div className="relative z-10 flex items-center justify-between px-2.5 pt-[max(1rem,var(--sat))]">
        <button
          type="button"
          // A Shot's camera steps back to choosing a clip; anything else leaves.
          onClick={() => (wantsCamera && mode !== "show" ? setSource("pick") : close())}
          aria-label={wantsCamera && mode !== "show" ? "Close the camera" : "Close"}
          disabled={rec.recording}
          className={`flex h-12 w-12 items-center justify-center text-white active:scale-90 disabled:opacity-35 ${PEEL}`}
        >
          <X size={28} strokeWidth={2.6} />
        </button>

        {wantsCamera && torchable ? (
          <button
            type="button"
            onClick={() => void toggleTorch()}
            aria-pressed={torch}
            aria-label={torch ? "Flash on" : "Flash off"}
            className={`flex h-12 w-12 items-center justify-center active:scale-90 ${torch ? "text-accent" : "text-white"} ${PEEL}`}
          >
            {torch ? <Zap size={26} strokeWidth={2.2} /> : <ZapOff size={26} strokeWidth={2.2} />}
          </button>
        ) : (
          <span className="h-12 w-12" aria-hidden />
        )}

        <span className="h-12 w-12" aria-hidden />
      </div>

      {/* ── Left tools: one column, every mode (design CM2). ────────
          Above the camera's error screen (z-30), so a refused camera still
          leaves ways to make a Show. The design's Loop and Layout are not
          built, so they are not here. */}
      {!filtering && (
        <div className={`absolute left-3 top-1/2 z-30 flex -translate-y-1/2 flex-col items-center gap-3.5 ${PEEL}`} data-create-tools>
          {mode === "show" && (
            <>
              <button
                type="button"
                aria-label="Text"
                onClick={() => {
                  haptics.tap();
                  setWriting(true);
                }}
                className="flex h-12 w-12 items-center justify-center text-[24px] font-extrabold tracking-[-0.06em] text-white active:scale-90"
              >
                Aa
              </button>
              <button
                type="button"
                aria-label="Album"
                onClick={() => {
                  haptics.tap();
                  albumRef.current?.click();
                }}
                className="flex h-12 w-12 items-center justify-center text-white active:scale-90"
              >
                {/* A little stack of pictures, the album tile from design C. */}
                <span aria-hidden className="relative block h-[30px] w-[30px]">
                  <span className="absolute left-[6px] top-0 block h-[22px] w-[22px] rotate-[9deg] rounded-md bg-white/45" />
                  <span className="absolute left-0 top-[6px] flex h-[22px] w-[22px] items-center justify-center rounded-md border-2 border-white bg-black/30">
                    <Plus size={13} strokeWidth={3} />
                  </span>
                </span>
              </button>
              {wantsCamera && (
                <button
                  type="button"
                  onClick={() => filters.toggle(cam.snapshot)}
                  aria-pressed={filters.open}
                  aria-label={filters.open ? "Hide filters" : "Filters"}
                  className={`flex h-12 w-12 items-center justify-center active:scale-90 ${filters.open ? "text-accent" : "text-white"}`}
                >
                  <Blend size={26} strokeWidth={2.4} />
                </button>
              )}
            </>
          )}
          <button
            type="button"
            aria-label={track ? `Sound: ${track.title}` : "Add sound"}
            onClick={() => setTrackOpen(true)}
            className={`flex w-14 flex-col items-center gap-0.5 py-1 active:scale-90 ${track ? "text-accent" : "text-white"}`}
          >
            <Music size={26} strokeWidth={2.4} />
            {track ? (
              <span className="max-w-[56px] truncate text-[10px] font-bold">{track.title}</span>
            ) : (
              <span className="sr-only">Add sound</span>
            )}
          </button>
          {mode === "shot" && wantsCamera && (
            <>
              <RailButton
                label={`Length: ${maxSeconds} seconds`}
                onClick={() =>
                  setMaxSeconds(
                    (d) => DURATIONS[(DURATIONS.indexOf(d) + 1) % DURATIONS.length],
                  )
                }
                icon={Timer}
                caption={`${maxSeconds}s`}
                disabled={rec.recording}
              />
              {/* Video effects are not built yet. The control is there because
                  they are coming, and tapping it says so. */}
              <span className="relative">
                <RailButton label="Effects" icon={Sparkles} onClick={() => sayUnderConstruction("effects")} />
                {note === "effects" && <ConstructionNote side="right" />}
              </span>
            </>
          )}
        </div>
      )}

      {/* ── Bottom: the shutter, then the foot (gallery · modes · flip) ── */}
      <div className="relative z-10 mt-auto flex flex-col gap-4">
        {/* A Show lands on its camera, so its drafts are kept here, above
            the shutter, rather than on a choosing screen it no longer has. */}
        {mode === "show" && source === "camera" && !filtering && (
          <div className="flex justify-center px-6">
            <DraftStrip
              drafts={drafts.filter((d) => d.mode === "show")}
              onResume={resume}
              onDelete={(d) => void removeDraft(d.id)}
            />
          </div>
        )}
        {filtering ? (
          <FilterCarousel
            selected={filters.selected}
            onSelect={filters.select}
            favorites={filters.favorites}
            onToggleFavorite={filters.toggleFavorite}
            onShutter={onShutter}
            disabled={!cam.ready}
            thumb={filters.thumb}
          />
        ) : (
          <div className="flex items-center justify-center px-6 pb-2" data-create-shutter>
            {/* Shutter. It only appears once the camera has been asked for;
                before that its place is taken by the ask. */}
            {source === "pick" ? (
              <button
                type="button"
                onClick={() => {
                  haptics.tap();
                  setSource("camera");
                }}
                className="flex items-center gap-2 rounded-pill bg-white px-6 py-3.5 text-sm font-bold text-black transition-transform active:scale-95"
              >
                <Camera size={18} />
                {mode === "show" ? "Take one" : "Record"}
              </button>
            ) : (
              <button
                type="button"
                onClick={onShutter}
                disabled={!cam.ready || rec.unsupported}
                aria-label={
                  mode === "show"
                    ? "Take photo"
                    : rec.recording
                      ? "Stop recording"
                      : "Start recording"
                }
                className="relative flex h-[84px] w-[84px] items-center justify-center rounded-full border-[5px] border-white transition-transform active:scale-90 disabled:opacity-40"
              >
                {/* Ring fills as the duration cap is consumed. */}
                {rec.recording && (
                  <span
                    aria-hidden
                    className="absolute inset-[-5px] rounded-full"
                    style={{
                      background: `conic-gradient(var(--color-accent) ${rec.progress * 360}deg, transparent 0deg)`,
                    }}
                  />
                )}
                <span
                  className={`relative transition-all ${
                    rec.recording ? "h-7 w-7 rounded-md bg-danger" : "h-[64px] w-[64px] rounded-full bg-white"
                  }`}
                />
              </button>
            )}
          </div>
        )}

        {pickError && (
          <p role="alert" className="mx-6 rounded-xl bg-danger/15 px-3 py-2 text-center text-xs text-danger">
            {pickError}
          </p>
        )}

        {rec.unsupported && (
          <p className="px-8 text-center text-xs text-danger">
            This browser can&rsquo;t record video. Pick a clip from your gallery instead.
          </p>
        )}

        {/* The foot: gallery, the modes with the lime line under the one
            you are on, and flip. */}
        <div className="flex items-center justify-between bg-black px-[22px] pb-[max(1rem,var(--sab))] pt-3" data-create-foot>
          <button
            type="button"
            onClick={() => galleryRef.current?.click()}
            aria-label="Gallery"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] border-2 border-white text-white active:scale-90"
          >
            <Images size={22} strokeWidth={2.25} />
          </button>

          <div className="flex items-start gap-[13px]">
            {MODES.map((m) => (
              <span key={m.id} className="relative">
                <button
                  type="button"
                  disabled={rec.recording}
                  onClick={() => {
                    if (m.id === "live") {
                      sayUnderConstruction("live");
                      return;
                    }
                    haptics.select();
                    if (m.id === "post") {
                      router.push("/create/post");
                      return;
                    }
                    setSource(m.id === "show" ? "camera" : "pick");
                    setPickError(null);
                    setMode(m.id);
                    if (m.id !== "show") filters.close();
                  }}
                  aria-pressed={m.id === "live" ? undefined : mode === m.id}
                  className={`flex flex-col items-center px-0.5 text-[13px] uppercase tracking-[0.12em] transition ${
                    mode === m.id
                      ? "font-extrabold text-white"
                      : m.id === "live"
                        ? "font-bold text-white/50"
                        : "font-bold text-white/60 hover:text-white/80"
                  }`}
                >
                  {m.label}
                  <span
                    aria-hidden
                    className={`mt-1.5 block h-[3px] w-[18px] rounded-full ${mode === m.id ? "bg-accent" : "bg-transparent"}`}
                  />
                </button>
                {m.id === "live" && note === "live" && <ConstructionNote side="above" />}
              </span>
            ))}
          </div>

          {wantsCamera ? (
            <button
              type="button"
              onClick={() => {
                setTorchOn(false);
                cam.flip();
              }}
              disabled={rec.recording}
              aria-label="Flip camera"
              className="flex h-11 w-11 shrink-0 items-center justify-center text-white active:scale-90 disabled:opacity-35"
            >
              <RefreshCw size={28} strokeWidth={2.2} />
            </button>
          ) : (
            <span className="h-11 w-11 shrink-0" aria-hidden />
          )}
        </div>
      </div>

      <input
        ref={galleryRef}
        type="file"
        accept={mode === "show" ? "image/*,video/*" : "video/*"}
        className="hidden"
        onChange={onGallery}
      />

      <input
        ref={albumRef}
        type="file"
        accept="image/*,video/*"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          if (files.length) setAlbumFiles(files);
        }}
      />

      {albumFiles && (
        <AlbumSheet
          userId={userId}
          initialFiles={albumFiles}
          track={track}
          collabId={collabId}
          onCancel={() => setAlbumFiles(null)}
          onDone={() => {
            setAlbumFiles(null);
            finish();
          }}
        />
      )}

      {songPicker}
    </div>
  );
}

/**
 * The Peel look the Show editor's rail has: no plate behind a control,
 * just bold white with a shadow that keeps it readable on a bright frame.
 */
const PEEL = "[filter:drop-shadow(0_1px_1.5px_rgba(0,0,0,0.6))_drop-shadow(0_0_8px_rgba(0,0,0,0.3))]";

function RailButton({
  label,
  icon: Icon,
  onClick,
  caption,
  disabled,
}: {
  label: string;
  icon: typeof RefreshCw;
  onClick?: () => void;
  caption?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="flex w-14 flex-col items-center gap-0.5 py-2 text-white transition active:scale-90 disabled:opacity-35"
    >
      <Icon size={26} strokeWidth={2.5} />
      {caption && <span className="text-[11px] font-bold">{caption}</span>}
    </button>
  );
}
