"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { safeBack } from "@/lib/safe-back";
import { useOverlayBackButton } from "@/lib/overlay-stack";
import { MAX_POST_IMAGE_MB } from "@/lib/post-image";
import { MAX_ALT, MAX_POST_VIDEO_SECS } from "@/lib/post-media";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { BLANK_POSTER } from "@/lib/blank-poster";
import { ALLOWED_VIDEO_MIME, isAllowedVideo, isVideoFile } from "@/lib/video-mime";
import { clipSeconds } from "@/lib/clip-seconds";
import {
  LEGACY_POST_DRAFT_KEY,
  POST_IMAGE_TYPES,
  isAllowedPostImage,
  postDraftKey,
  scheduleState,
} from "@/lib/post-compose";
import { PostLeaveSheet } from "@/components/create/CreateExtras";
import { Image as ImageIcon, Upload, X, Crop, Plus, Music, FileText, BarChart2, Clock, CalendarClock, ChevronLeft, ChevronRight, MessageCircle, MessageCircleOff } from "lucide-react";
import { SendIcon } from "@/components/ui/ShareIcon";
import Link from "next/link";
import { extractHashtags, extractMentions } from "@/lib/content-utils";
import { TAG_LIMIT_MESSAGE, acceptCaptionEdit, captionTagsOk, tagCounter } from "@/lib/caption-tags";
import { TopicSuggestions } from "@/components/post/TopicSuggestions";
import { ImageCropper } from "@/components/post/ImageCropper";
import { useUpload } from "@/components/upload/UploadProvider";
import {
  useMentionHashtag,
  applySuggestion,
  SuggestionDropdown,
} from "@/components/ui/MentionHashtagPicker";
import { TrackPicker } from "@/components/music/TrackPicker";
import { TrackChip } from "@/components/music/TrackChip";
import { PostPreview, type PreviewAuthor } from "@/components/post/PostPreview";
import { PageHeader } from "@/components/ui/PageHeader";
import { SchedulePicker } from "@/components/post/SchedulePicker";
import { haptics } from "@/lib/haptics";
import { useWideShots } from "@/lib/wide-shots";
import { moveSlot } from "@/lib/post-order";
import { SwitchTrack } from "@/components/ui/SwitchTrack";
import type { Track } from "@/lib/music";

// One number, shared with the bucket ceiling 0197 sets. These were two
// numbers that disagreed by 8.5MB, and every photo in the gap was lost.
const MAX_SIZE_MB = MAX_POST_IMAGE_MB;
const MAX_IMAGES = 10;

/** `origFile` is kept alongside the cropped `file` so switching to Auto can
 *  hand the untouched original back — a crop is destructive, and without the
 *  original there is no way to return to the photo's real shape. */
/**
 * A slot in the composer.
 *
 * "Img" is now a misnomer and kept anyway: renaming it touches sixty call
 * sites in this file for no behaviour, and the kind field says what it
 * really is at every point that matters.
 *
 * A video never goes near the cropper. Cropping re-encodes through a
 * canvas, which for a clip would mean decoding and re-encoding the whole
 * thing on a phone — and the aspect picker is about how photos are framed,
 * not about cutting a video down.
 */
type Img = {
  id: string;
  file: File;
  url: string;
  origSrc: string;
  origFile: File;
  kind: "image" | "video";
  /** Seconds, for a video. Null for a photo, or when it could not be read. */
  duration: number | null;
  /** What it shows, written by the person posting it. Null until they do. */
  alt: string | null;
};

/** Supported aspect ratios for posts. value = width / height;
 *  null means "whatever shape the photo already is". */
const RATIOS = [
  { label: "Auto", value: null, cssRatio: null },
  { label: "1:1", value: 1, cssRatio: "aspect-square" },
  { label: "3:4", value: 3 / 4, cssRatio: "aspect-[3/4]" },
  { label: "4:3", value: 4 / 3, cssRatio: "aspect-[4/3]" },
  { label: "16:9", value: 16 / 9, cssRatio: "aspect-video" },
] as const;

/**
 * A rectangle in the option's real proportion, bounded to 24px.
 *
 * The picker used to be five text chips reading "1:1", "3:4", "16:9" — which
 * names a shape rather than showing one, and asks the reader to translate.
 * Drawing the shape means the control can be understood at a glance and
 * without knowing what the notation means.
 */
function shapeBox(value: number | null): React.CSSProperties {
  // Auto has no fixed shape; a square stands in and the dashed border says so.
  const r = value ?? 1;
  const max = 24;
  return r >= 1
    ? { width: max, height: Math.max(6, Math.round(max / r)) }
    : { width: Math.max(6, Math.round(max * r)), height: max };
}

/** Matches the CHECK constraint on posts.aspect_ratio (0035). A panorama or
 *  a very tall screenshot would otherwise be rejected by the insert, or
 *  wreck the feed layout if it were not. */
const MIN_AR = 0.4;
const MAX_AR = 3.0;
const clampAR = (n: number) => Math.min(MAX_AR, Math.max(MIN_AR, n));

/** "Sat 30 Aug, 2:19 PM" from the composer's stored local datetime string. */
function formatSchedule(v: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(v);
  if (!m) return v;
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).toLocaleString(
    undefined,
    {
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
    }
  );
}

/** Two pages: build it, then look at it.
 *
 *  Labels are for assistive tech and the header title only — the visible
 *  indicator is bars, deliberately unlabelled. */
const STEPS = [{ label: "New Post" }, { label: "Details" }] as const;

/**
 * The description field.
 *
 * Its own component with its own state, keyed on the picture's id, so
 * typing does not re-render the whole composer on every keystroke and
 * switching pictures starts clean rather than carrying the last one's
 * half-written sentence.
 */
function AltEditor({
  initial,
  isVideo,
  onSave,
}: {
  initial: string;
  isVideo: boolean;
  onSave: (text: string) => void;
}) {
  const [text, setText] = useState(initial);
  const left = MAX_ALT - text.length;

  return (
    <div className="flex flex-col gap-3 px-5 pb-5">
      <p className="text-xs leading-relaxed text-muted">
        What is in {isVideo ? "the clip" : "the photo"}? This is read aloud to people
        using a screen reader, and shown if the {isVideo ? "clip" : "photo"} does not load.
      </p>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value.slice(0, MAX_ALT))}
        rows={4}
        autoFocus
        placeholder={isVideo ? "A short clip of…" : "A photo of…"}
        className="w-full resize-none rounded-2xl border border-border bg-surface px-4 py-3 text-sm outline-none transition focus:border-white/25"
      />
      <div className="flex items-center justify-between">
        <span className={`text-xs tabular-nums ${left < 40 ? "text-muted" : "text-faint"}`}>
          {left} left
        </span>
        <button
          type="button"
          onClick={() => onSave(text)}
          className="rounded-pill bg-accent px-5 py-2 text-sm font-bold text-accent-ink transition-transform active:scale-95"
        >
          Save
        </button>
      </div>
    </div>
  );
}

export function PostComposer({
  userId,
  author,
}: {
  userId: string;
  author: PreviewAuthor;
}) {
  const router = useRouter();
  const { uploadPost } = useUpload();
  /** This account's draft. One key for the device let two accounts on the
   *  same phone read each other's half-written post. */
  const DRAFT_KEY = postDraftKey(userId);
  const fileRef = useRef<HTMLInputElement>(null);
  const queueRef = useRef<{ id: string; origSrc: string; file: File }[]>([]);

  const [imgs, setImgs] = useState<Img[]>([]);
  /** 0: the pictures. 1: the words and extras. */
  const [step, setStep] = useState(0);
  /**
   * Desktop "Studio" (U1): on a wide window with a mouse, both pages are on
   * screen at once, the pictures large on the left and the words and extras
   * on the right, with Post in the header. A platform-forced difference under
   * the parity rule: a phone has no room for two panes, so the phone keeps
   * the two-page flow, and so does the Expo app. Off on any touch screen,
   * whatever its width, because useWideShots asks for a fine pointer.
   */
  const wide = useWideShots();
  /** A file is being dragged over the studio (desktop only). */
  const [dropping, setDropping] = useState(false);
  /** Which picture the big frame is showing. */
  const [shown, setShown] = useState(0);
  const heroRef = useRef<HTMLDivElement>(null);
  const dragFrom = useRef<number | null>(null);
  /** The full-size preview under the card on Details. */
  const [fullPreview, setFullPreview] = useState(false);
  /** "Add more" was tapped. The box also opens by itself when it has words. */
  const [showMore, setShowMore] = useState(false);
  /** Which picture is being described, by id. Null when the sheet is shut. */
  const [describing, setDescribing] = useState<string | null>(null);
  const [crop, setCrop] = useState<{
    id: string;
    origSrc: string;
    file: File;
  } | null>(null);
  const [ratioIdx, setRatioIdx] = useState(0); // index into RATIOS array; 0 = Auto
  /** Measured from the first photo when the shape is Auto. Every image in a
   *  post shares one frame in the feed, so the first one sets it — the same
   *  rule Instagram uses for multi-image posts. */
  const [autoRatio, setAutoRatio] = useState<number | null>(null);
  const [caption, setCaption] = useState("");
  const [body, setBody] = useState("");
  /** A 7th hashtag was just refused. */
  const [tagRefused, setTagRefused] = useState(false);
  const captionRef = useRef<HTMLTextAreaElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const [captionCursor, setCaptionCursor] = useState(0);
  const [bodyCursor, setBodyCursor] = useState(0);
  const [activeField, setActiveField] = useState<"caption" | "body" | null>(
    null
  );
  const [track, setTrack] = useState<Track | null>(null);
  const [trackPickerOpen, setTrackPickerOpen] = useState(false);
  const [schedulePickerOpen, setSchedulePickerOpen] = useState(false);
  /**
   * Comments closed from the moment it exists.
   *
   * The only route to this was the actions sheet on a post that was
   * already up, so closing comments meant publishing it open and then
   * closing it — and the post is live and open in between. For the one
   * kind of post somebody most wants closed, that is the wrong window.
   */
  const [closeComments, setCloseComments] = useState(false);
  const [draftRestored, setDraftRestored] = useState(false);
  // Poll: null = no poll; otherwise 2-4 option strings (blanks dropped on post).
  const [pollOptions, setPollOptions] = useState<string[] | null>(null);
  // Schedule: null = post now; otherwise a datetime-local string to publish at.
  const [scheduleAt, setScheduleAt] = useState<string | null>(null);
  const activeText =
    activeField === "caption" ? caption : activeField === "body" ? body : "";
  const activeCursor = activeField === "caption" ? captionCursor : bodyCursor;
  const { suggestions: pickerSuggestions, reset: resetPicker } =
    useMentionHashtag(activeText, activeCursor);

  // ── Draft persistence: text + song survive leaving the composer.
  // Images are deliberately excluded — File objects don't outlive the page.
  useEffect(() => {
    try {
      // The old, shared draft cannot be said to be anyone's. Gone, not guessed.
      localStorage.removeItem(LEGACY_POST_DRAFT_KEY);
      const raw = localStorage.getItem(DRAFT_KEY);
      if (!raw) return;
      const d = JSON.parse(raw) as {
        caption?: string;
        body?: string;
        track?: Track | null;
        poll?: string[] | null;
      };
      const poll = Array.isArray(d.poll) ? d.poll.filter((o) => typeof o === "string").slice(0, 4) : null;
      if (!d.caption && !d.body && !d.track && !poll?.some((o) => o.trim())) return;
      setCaption((d.caption ?? "").slice(0, 280));
      setBody((d.body ?? "").slice(0, 1000));
      setTrack(d.track ?? null);
      // A poll is words too, and was the one part of them that did not come back.
      if (poll?.some((o) => o.trim())) setPollOptions(poll.length >= 2 ? poll : [...poll, ""]);
      setDraftRestored(true);
      // The draft is words, so it opens where the words are.
      setStep(1);
    } catch {
      /* corrupt draft — ignore */
    }
  }, [DRAFT_KEY]);

  useEffect(() => {
    try {
      const pollWritten = !!pollOptions?.some((o) => o.trim());
      if (!caption.trim() && !body.trim() && !track && !pollWritten) {
        localStorage.removeItem(DRAFT_KEY);
      } else {
        localStorage.setItem(
          DRAFT_KEY,
          JSON.stringify({ caption, body, track, poll: pollWritten ? pollOptions : null })
        );
      }
    } catch {
      /* storage full/unavailable — drafts are best-effort */
    }
  }, [caption, body, track, pollOptions, DRAFT_KEY]);

  function discardDraft() {
    setCaption("");
    setBody("");
    setTrack(null);
    setPollOptions(null);
    setDraftRestored(false);
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {}
  }

  /*
   * Every edit to the caption or the body comes through these two, so a 7th
   * hashtag is refused however it arrives: typed, pasted, picked from the
   * suggestions or tapped as a topic. Caption and body count together, as
   * they are stored together (extractHashtags of both, above).
   */
  function editCaption(next: string): boolean {
    const r = acceptCaptionEdit(caption + " " + body, next + " " + body);
    setTagRefused(r.refused);
    if (!r.refused) setCaption(next);
    return !r.refused;
  }
  function editBody(next: string): boolean {
    const r = acceptCaptionEdit(caption + " " + body, caption + " " + next);
    setTagRefused(r.refused);
    if (!r.refused) setBody(next);
    return !r.refused;
  }

  function applyPickerSelection(
    s: Parameters<typeof applySuggestion>[2]
  ): void {
    if (activeField === "caption") {
      const { newValue, newCursor } = applySuggestion(
        caption,
        captionCursor,
        s
      );
      if (!editCaption(newValue.slice(0, 280))) return;
      setCaptionCursor(newCursor);
      setTimeout(
        () => captionRef.current?.setSelectionRange(newCursor, newCursor),
        0
      );
    } else if (activeField === "body") {
      const { newValue, newCursor } = applySuggestion(body, bodyCursor, s);
      if (!editBody(newValue.slice(0, 1000))) return;
      setBodyCursor(newCursor);
      setTimeout(
        () => bodyRef.current?.setSelectionRange(newCursor, newCursor),
        0
      );
    }
    resetPicker();
  }
  const [fileError, setFileError] = useState<string | null>(null);
  /** Which pane of the flow is showing. Post stays reachable from all of
   *  them — the steps sequence the work, they do not gate publishing. */
  const [submitted, setSubmitted] = useState(false);
  /** Asked before photos are left behind: the words are drafted, they are not. */
  const [leaving, setLeaving] = useState(false);
  /** The chosen time went by before Post was pressed. */
  const [scheduleError, setScheduleError] = useState<string | null>(null);

  /**
   * Back, one step at a time. The header arrow and the phone's Back button
   * are the same thing here: from Preview to the composer, and out of the
   * composer only after asking, if there are photos that would be lost.
   */
  function back() {
    if (leaving) return setLeaving(false);
    if (step !== 0) return setStep(0);
    if (imgs.length > 0) return setLeaving(true);
    safeBack(router);
  }
  useOverlayBackButton(true, back);

  const currentRatio = RATIOS[ratioIdx];
  const isAuto = currentRatio.value === null;
  /** The frame the composer previews in. Auto has no fixed Tailwind class —
   *  it drives `aspect-ratio` inline from the measured photo, falling back to
   *  square until the probe resolves (or before any photo is chosen). */
  const frameClass = currentRatio.cssRatio ?? "";
  const frameStyle: React.CSSProperties = isAuto
    ? { aspectRatio: String(autoRatio ?? 1) }
    : {};
  /** Effective ratio: what the frame shows, and what the post is stored with. */
  const postAspect = currentRatio.value ?? autoRatio ?? 1;
  const frameWidth = postAspect >= 1 ? 200 : 140;

  const hashtags = extractHashtags(caption + " " + body);
  const mentions = extractMentions(caption + " " + body);
  const canPost =
    caption.trim().length > 0 || body.trim().length > 0 || imgs.length > 0;

  function openPicker() {
    fileRef.current?.click();
  }

  /** Post appears on both pages, so it is built once. Its label depends on
   *  whether a schedule is set and whether a submit is in flight, and two
   *  hand-copied versions of that would eventually disagree. */
  const postButton = (className: string) => (
    <button
      type="button"
      onClick={handlePost}
      disabled={!canPost || submitted}
      className={`flex h-12 items-center justify-center gap-2 rounded-xl bg-accent text-sm font-bold text-accent-ink transition-transform active:scale-[0.99] disabled:opacity-40 ${className}`}
    >
      {willSchedule ? <CalendarClock size={17} /> : <SendIcon size={17} weight="fill" />}
      {submitted
        ? willSchedule
          ? "Scheduling…"
          : "Sharing…"
        : willSchedule
        ? "Schedule"
        : "Post"}
    </button>
  );

  function advanceCrop() {
    const next = queueRef.current.shift();
    setCrop(next ?? null);
  }

  async function onFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (fileRef.current) fileRef.current.value = "";
    await addFiles(files);
  }

  /** Dropped files take the same road as picked ones: same type, size,
   *  length and count checks, same cropper queue. */
  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDropping(false);
    void addFiles(Array.from(e.dataTransfer.files ?? []));
  }

  async function addFiles(files: File[]) {
    if (!files.length) return;
    setFileError(null);

    const slots = MAX_IMAGES - imgs.length;
    const raw: { id: string; origSrc: string; file: File }[] = [];
    // Videos go straight in: no cropper, no re-encode, measured on the way.
    const clips: Img[] = [];
    for (const f of files.slice(0, slots)) {
      if (isVideoFile(f)) {
        if (!isAllowedVideo(f)) {
          setFileError("That video format isn't supported.");
          continue;
        }
        if (f.size > MAX_SIZE_MB * 1024 * 1024) {
          setFileError(`Each file must be under ${MAX_SIZE_MB}MB.`);
          continue;
        }
        // Measured here because this is the only moment the file is in
        // front of a decoder before the upload commits to it. A clip whose
        // length cannot be read is let through rather than refused: null
        // means "we do not know", and refusing over a decoder quirk is the
        // same bad trade the upload path already declined to make.
        const url = URL.createObjectURL(f);
        const secs = await clipSeconds(url);
        if (secs !== null && secs > MAX_POST_VIDEO_SECS) {
          URL.revokeObjectURL(url);
          setFileError(`A clip can be up to ${MAX_POST_VIDEO_SECS} seconds.`);
          continue;
        }
        clips.push({
          id: crypto.randomUUID(),
          file: f,
          url,
          origSrc: url,
          origFile: f,
          kind: "video",
          duration: secs,
          alt: null,
        });
        continue;
      }
      // By type, or by extension when the gallery gives no type at all.
      if (!isAllowedPostImage(f)) {
        setFileError("Only JPEG, PNG, WebP or a video are allowed.");
        continue;
      }
      if (f.size > MAX_SIZE_MB * 1024 * 1024) {
        setFileError(`Each image must be under ${MAX_SIZE_MB}MB.`);
        continue;
      }
      raw.push({
        id: crypto.randomUUID(),
        origSrc: URL.createObjectURL(f),
        file: f,
      });
    }
    if (clips.length) setImgs((prev) => [...prev, ...clips]);
    if (files.length > slots)
      setFileError(`You can add up to ${MAX_IMAGES} images.`);
    if (!raw.length) return;

    // Auto keeps the photo exactly as it is — no cropper, no re-encode. The
    // whole point of the mode is that nothing gets cut off.
    if (RATIOS[ratioIdx].value === null) {
      const added: Img[] = raw.map((r) => ({
        id: r.id,
        file: r.file,
        url: r.origSrc,
        origSrc: r.origSrc,
        origFile: r.file,
        kind: "image",
        duration: null,
        alt: null,
      }));
      setImgs((prev) => [...prev, ...added]);
      if (imgs.length === 0) measureAuto(added[0].origSrc);
      return;
    }

    // Crop each selected image in sequence.
    queueRef.current = raw;
    advanceCrop();
  }

  /** Read a photo's real shape so Auto has a ratio to store. */
  function measureAuto(src: string) {
    const probe = new window.Image();
    probe.onload = () => {
      if (probe.naturalHeight > 0)
        setAutoRatio(clampAR(probe.naturalWidth / probe.naturalHeight));
    };
    probe.src = src;
  }

  /** Changing the shape after photos are in has to rebuild them: a crop is
   *  destructive, so going to Auto restores each original, and going to a
   *  fixed frame re-runs the cropper over the originals rather than over
   *  already-cropped output. */
  function changeShape(nextIdx: number) {
    if (nextIdx === ratioIdx) return;
    setRatioIdx(nextIdx);
    if (!imgs.length) return;

    if (RATIOS[nextIdx].value === null) {
      setImgs((prev) =>
        prev.map((p) => {
          if (p.kind === "video") return p;
          if (p.url !== p.origSrc) URL.revokeObjectURL(p.url);
          return { ...p, file: p.origFile, url: p.origSrc };
        })
      );
      measureAuto(imgs[0].origSrc);
      return;
    }
    // Photos only. The aspect picker is about how photos are framed; a
    // clip has no crop step and must not be fed to one.
    queueRef.current = imgs
      .filter((p) => p.kind === "image")
      .map((p) => ({ id: p.id, origSrc: p.origSrc, file: p.origFile }));
    advanceCrop();
  }

  function onCropDone(blob: Blob, url: string) {
    if (!crop) return;
    const next: Img = {
      id: crop.id,
      file: new File([blob], "post.jpg", { type: "image/jpeg" }),
      url,
      origSrc: crop.origSrc,
      origFile: crop.file,
      kind: "image",
      duration: null,
      // Cropping does not change what the picture shows, so a description
      // already written survives the aspect picker.
      alt: imgs.find((p) => p.id === crop.id)?.alt ?? null,
    };
    setImgs((prev) => {
      const i = prev.findIndex((p) => p.id === crop.id);
      if (i >= 0) {
        // Never revoke the original — Auto and every later re-crop read from it.
        if (prev[i].url !== prev[i].origSrc) URL.revokeObjectURL(prev[i].url);
        const copy = [...prev];
        copy[i] = next;
        return copy;
      }
      return [...prev, next];
    });
    advanceCrop();
  }

  function onCropCancel() {
    // Skip this one; if it was never committed, free its object URL.
    if (crop && !imgs.some((p) => p.id === crop.id))
      URL.revokeObjectURL(crop.origSrc);
    advanceCrop();
  }

  function recrop(img: Img) {
    queueRef.current = [];
    setCrop({ id: img.id, origSrc: img.origSrc, file: img.origFile });
  }

  function removeImg(id: string) {
    setImgs((prev) => {
      const item = prev.find((p) => p.id === id);
      if (item) {
        URL.revokeObjectURL(item.url);
        URL.revokeObjectURL(item.origSrc);
      }
      const next = prev.filter((p) => p.id !== id);
      // The first photo sets the Auto ratio, so dropping it has to re-measure
      // — otherwise the post would be stored at the shape of a photo that is
      // no longer in it.
      if (isAuto && prev[0]?.id === id) {
        if (next[0]) measureAuto(next[0].origSrc);
        else setAutoRatio(null);
      }
      return next;
    });
  }

  const moreOpen = showMore || body.length > 0;

  /** The big frame follows a swipe. */
  function onHeroScroll() {
    const el = heroRef.current;
    if (!el || el.clientWidth === 0) return;
    setShown(Math.round(el.scrollLeft / el.clientWidth));
  }

  /** A tap on the strip jumps the big frame there. */
  function showSlide(i: number, smooth = true) {
    setShown(i);
    const el = heroRef.current;
    if (!el) return;
    el.scrollTo?.({ left: i * el.clientWidth, behavior: smooth ? "smooth" : "auto" });
  }

  // ── Drag a thumbnail to reorder ──
  function startDrag(e: React.PointerEvent, i: number) {
    dragFrom.current = i;
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }
  function onDragMove(e: React.PointerEvent) {
    const from = dragFrom.current;
    if (from === null) return;
    const under = document
      .elementFromPoint(e.clientX, e.clientY)
      ?.closest<HTMLElement>("[data-thumb]");
    const to = under ? Number(under.dataset.thumb) : NaN;
    if (!Number.isFinite(to) || to === from) return;
    reorder(from, to);
    dragFrom.current = to;
  }
  function endDrag() {
    dragFrom.current = null;
  }
  function reorder(from: number, to: number) {
    const next = moveSlot(imgs, from, to);
    setImgs(next);
    // Under Auto the first picture sets the frame, so a new first one
    // has to be measured, or the post keeps the shape of the old one.
    if (isAuto && next[0] && next[0].id !== imgs[0]?.id) measureAuto(next[0].origSrc);
    showSlide(to, false);
    haptics.select();
  }

  // Blank options are dropped; a poll only ships with 2+ real choices.
  const cleanPollOptions = (pollOptions ?? [])
    .map((o) => o.trim())
    .filter(Boolean);
  const cleanPoll =
    cleanPollOptions.length >= 2
      ? { options: cleanPollOptions.slice(0, 4) }
      : null;

  // A time was chosen, so the button says Schedule. Whether that time is
  // still ahead is decided when it is pressed, not when it was last drawn.
  const willSchedule = scheduleAt !== null;

  function handlePost() {
    if (submitted || !canPost) return;
    // The boxes already refuse a 7th tag; this covers a draft from before.
    if (!captionTagsOk(caption + " " + body)) {
      setTagRefused(true);
      return;
    }
    // The time they picked has gone by. Posting now instead, under a chip
    // that still shows that time, is not what they asked for: say so.
    if (scheduleState(scheduleAt) === "passed") {
      setScheduleError("That time has passed. Pick a new time, or remove the schedule to post now.");
      return;
    }
    setScheduleError(null);
    setSubmitted(true);
    // Hand off to the global uploader so it keeps running after we navigate —
    // Home shows a progress bar + a toast when it finishes.
    uploadPost({
      userId,
      files: imgs.map((i) => ({
        file: i.file,
        kind: i.kind,
        duration: i.duration,
        alt: i.alt,
      })),
      caption: caption.trim() || null,
      body: body.trim() || null,
      hashtags,
      mentions,
      track,
      poll: cleanPoll,
      // Only meaningful with photos; a text-only post has no frame to keep.
      aspectRatio: imgs.length ? postAspect : null,
      scheduledAt: willSchedule ? new Date(scheduleAt!).toISOString() : null,
      commentsOff: closeComments,
    });
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {}
    router.push(willSchedule ? "/create/scheduled" : "/home");
  }

  return (
    <>
      {/* Desktop studio: covers the page beside the rail (the rail stays, at
        z-60, above it), so the two panes get the whole window rather than the
        feed column. On a phone this wrapper is display:contents and the page
        is exactly the two-step flow it always was. */}
      <div
        data-post-studio={wide ? "" : undefined}
        className={
          wide
            ? "fixed inset-y-0 left-[var(--sidenav-w)] right-0 z-50 flex flex-col overflow-hidden bg-background"
            : "contents"
        }
        onDragEnter={wide ? (e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDropping(true); } } : undefined}
        onDragOver={wide ? (e) => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); } : undefined}
        onDragLeave={wide ? (e) => { if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false); } : undefined}
        onDrop={wide ? onDrop : undefined}
      >
      {/* One back arrow for the whole flow: on Preview it returns to the
        composer, on the composer it leaves the screen. */}
      <PageHeader
        title={wide ? "New post" : STEPS[step].label}
        showBack
        onBack={back}
        right={wide ? <div className="pr-2">{postButton("px-6")}</div> : undefined}
      />
      {wide && dropping && (
        <div
          data-drop-overlay
          className="pointer-events-none absolute inset-3 z-40 flex flex-col items-center justify-center gap-2 rounded-3xl border-2 border-dashed border-accent bg-black/70 text-center"
        >
          <Upload size={34} className="text-accent" />
          <p className="text-base font-bold">Drop to add</p>
          <p className="text-xs text-muted">
            Up to {MAX_IMAGES} photos, or a clip up to {MAX_POST_VIDEO_SECS}s
          </p>
        </div>
      )}
      {leaving && (
        <PostLeaveSheet
          photos={imgs.length}
          onLeave={() => safeBack(router)}
          onStay={() => setLeaving(false)}
        />
      )}
      <div
        className={
          wide
            ? "grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_400px] gap-8 px-8"
            : "flex flex-col gap-4 px-4 pb-8 pt-2"
        }
      >
        {/* Left pane: the pictures. */}
        <div
          data-studio-media={wide ? "" : undefined}
          className={wide ? "no-scrollbar flex min-w-0 flex-col gap-4 overflow-y-auto py-6" : "contents"}
        >
        {!wide && (<>
        {/* ── Roadmap ─────────────────────────────────────────────
          Bars only. Naming the steps put a label on each pane that repeated
          what the pane already showed, and the labels had to be vague enough
          to cover everything inside them, so they said less than the content
          did. Position is the only thing the indicator needs to carry.

          Still buttons: nothing here is a prerequisite for anything else, so
          forcing Back/Next to reach a pane already on screen would be an
          artificial lock. The label lives in aria-label for screen readers,
          which do need it. */}
        {/* Position only. One arrow in the header is the entire back story, so
          these stay indicators rather than becoming a second control. */}
        <nav
          aria-label="Post steps"
          className="flex items-stretch gap-1.5 pt-1"
        >
          {STEPS.map((s, i) => (
            <span
              key={s.label}
              aria-current={i === step ? "step" : undefined}
              className={`h-[3px] min-w-0 flex-1 rounded-full transition-colors ${
                i === step
                  ? "bg-accent"
                  : i < step
                  ? "bg-accent/40"
                  : "bg-border"
              }`}
            />
          ))}
        </nav>
        </>)}

        {/* Draft restored notice */}
        {draftRestored && (
          <div className="flex items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2">
            <FileText size={14} className="shrink-0 text-accent" />
            <p className="min-w-0 flex-1 text-xs text-muted">
              Draft restored from last time.
            </p>
            <button
              type="button"
              onClick={discardDraft}
              className="shrink-0 text-xs font-semibold text-muted transition-colors hover:text-danger"
            >
              Discard
            </button>
          </div>
        )}

        {/* ═══ Page 1 · Photos ════════════════════════════════════
          The pictures are the screen: as big as the frame allows, swiped
          through one at a time, with shape and order underneath. Words come
          on the next page, the same order a Shot already uses. */}
        {(step === 0 || wide) && (
          <>
            {imgs.length === 0 ? (
              <>
                <div
                  className={`cursor-pointer ${frameClass} mx-auto w-full flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-border bg-surface text-center transition-colors hover:border-accent/50`}
                  style={wide ? { ...frameStyle, maxWidth: `calc(72dvh * ${postAspect})` } : frameStyle}
                  onClick={openPicker}
                >
                  <ImageIcon size={32} className="text-faint" />
                  <p className="text-sm text-muted">
                    {wide ? "Drop photos here, or click to choose" : "Tap to add photos"}
                  </p>
                  <p className="text-xs text-faint">
                    Up to {MAX_IMAGES} · photos or a clip up to {MAX_POST_VIDEO_SECS}s · max {MAX_SIZE_MB}MB
                    each
                  </p>
                </div>
                <p className="text-center text-xs text-faint">
                  {wide ? "Only words? Write them on the right." : "Only words? Tap Next."}
                </p>
              </>
            ) : (
              <>
                {/* A native swipe, one picture per snap. Capped by the
                  screen's height as well as its width, so a tall photo
                  leaves the shape picker and the strip in view. */}
                <div
                  ref={heroRef}
                  onScroll={onHeroScroll}
                  data-hero
                  className="no-scrollbar mx-auto flex w-full snap-x snap-mandatory overflow-x-auto rounded-2xl"
                  style={{ maxWidth: `calc(${wide ? 72 : 56}dvh * ${postAspect})` }}
                >
                  {imgs.map((img, i) => (
                    <div
                      key={img.id}
                      className={`relative w-full shrink-0 snap-center overflow-hidden bg-surface ${frameClass}`}
                      style={frameStyle}
                    >
                      {img.kind === "video" ? (
                        /* No real poster exists yet: it is captured at upload
                           time from the file itself, so BLANK_POSTER stands in,
                           which is what the rest of the app uses to stop a
                           player flashing the browser default while it decodes. */
                        <video
                          src={img.url}
                          poster={BLANK_POSTER}
                          className="h-full w-full bg-black object-contain"
                          muted
                          loop
                          playsInline
                          autoPlay
                          preload="metadata"
                        />
                      ) : (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={img.url}
                          alt={img.alt ?? `Photo ${i + 1}`}
                          className="h-full w-full object-cover"
                        />
                      )}
                      {/* Photos only: a clip has no crop step and must not be fed to one. */}
                      {img.kind === "image" && (
                        <button
                          type="button"
                          onClick={() => recrop(img)}
                          aria-label="Re-crop"
                          className="absolute left-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur-sm"
                        >
                          <Crop size={14} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => removeImg(img.id)}
                        aria-label="Remove image"
                        className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur-sm"
                      >
                        <X size={15} />
                      </button>
                      <span className="absolute bottom-2 left-2 rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur-sm">
                        {i + 1}/{imgs.length}
                      </span>
                      {/* Lit when something has been written, so it shows at
                        a glance which pictures still have none. */}
                      <button
                        type="button"
                        onClick={() => setDescribing(img.id)}
                        aria-label={
                          img.alt
                            ? `Edit description for ${img.kind === "video" ? "video" : "photo"} ${i + 1}`
                            : `Describe ${img.kind === "video" ? "video" : "photo"} ${i + 1}`
                        }
                        className={`absolute bottom-2 right-2 rounded-full px-2.5 py-1 text-[11px] font-black tracking-wide backdrop-blur-sm transition-colors ${
                          img.alt ? "bg-accent text-accent-ink" : "bg-black/55 text-white"
                        }`}
                      >
                        ALT
                      </button>
                    </div>
                  ))}
                </div>

                {/* The strip: tap to jump, drag to reorder, + to add more.
                  Wraps rather than scrolls, so a drag never fights a
                  sideways scroll for the same finger. touch-none on the
                  thumbnails for the same reason. */}
                <div
                  className="flex flex-wrap gap-2"
                  onPointerMove={onDragMove}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                >
                  {imgs.map((img, i) => (
                    <button
                      key={img.id}
                      type="button"
                      data-thumb={i}
                      onPointerDown={(e) => startDrag(e, i)}
                      onClick={() => showSlide(i)}
                      aria-label={`Show ${img.kind === "video" ? "video" : "photo"} ${i + 1}`}
                      aria-current={i === shown ? "true" : undefined}
                      className={`relative h-14 w-14 shrink-0 touch-none select-none overflow-hidden rounded-xl bg-surface transition-shadow ${
                        i === shown ? "ring-2 ring-accent ring-offset-2 ring-offset-background" : ""
                      }`}
                    >
                      {img.kind === "video" ? (
                        <video
                          src={img.url}
                          poster={BLANK_POSTER}
                          className="pointer-events-none h-full w-full bg-black object-cover"
                          muted
                          playsInline
                          preload="metadata"
                        />
                      ) : (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img src={img.url} alt="" draggable={false} className="pointer-events-none h-full w-full object-cover" />
                      )}
                    </button>
                  ))}
                  {imgs.length < MAX_IMAGES && (
                    <button
                      type="button"
                      onClick={openPicker}
                      aria-label="Add photos"
                      className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border-2 border-dashed border-border bg-surface text-faint transition-colors hover:border-accent/50"
                    >
                      <Plus size={22} />
                    </button>
                  )}
                </div>
                {imgs.length > 1 && (
                  <p className="text-[11px] text-faint">Drag a thumbnail to change the order.</p>
                )}
              </>
            )}
            {/* ── Photo shape ─────────────────────────────────────────
          Only once there are photos to shape. Asking for a frame first meant
          choosing a crop for an image nobody had picked yet, and the control
          sat there dead on a text-only post.

          Photos therefore always arrive under Auto (uncropped), and choosing
          a fixed shape here re-crops them from the originals kept on each
          Img — so the decision is reversible, including back to Auto. */}
            {imgs.length > 0 && (
              <div>
                <p className="mb-2 text-xs font-semibold text-muted">
                  Photo shape
                </p>
                <div className="flex gap-2">
                  {RATIOS.map((r, i) => {
                    const on = i === ratioIdx;
                    return (
                      <button
                        key={r.label}
                        type="button"
                        onClick={() => changeShape(i)}
                        aria-pressed={on}
                        aria-label={`Photo shape ${r.label}`}
                        className={`flex flex-1 flex-col items-center justify-end gap-2 rounded-xl border py-2.5 transition-colors ${
                          on
                            ? "border-accent bg-accent/10"
                            : "border-border bg-surface hover:border-white/20"
                        }`}
                      >
                        <span className="flex h-6 items-center">
                          <span
                            style={shapeBox(r.value)}
                            className={`block rounded-[3px] border-2 ${
                              on ? "border-accent" : "border-muted"
                            } ${r.value === null ? "border-dashed" : ""}`}
                          />
                        </span>
                        <span
                          className={`text-[10px] font-bold ${
                            on ? "text-accent" : "text-faint"
                          }`}
                        >
                          {r.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {fileError && <p className="text-xs text-danger">{fileError}</p>}
          </>
        )}

        {/* Mounted outside both pages: the picker is opened programmatically,
          and a cropper unmounted mid-crop would drop the image it is
          cropping. */}
        <input
          ref={fileRef}
          type="file"
          accept={[...POST_IMAGE_TYPES, ...ALLOWED_VIDEO_MIME].join(",")}
          multiple
          className="hidden"
          onChange={onFileChange}
        />

        {crop && (
          <ImageCropper
            src={crop.origSrc}
            aspect={currentRatio.value ?? 1}
            label={`Crop · ${currentRatio.label}`}
            onCancel={onCropCancel}
            onDone={onCropDone}
          />
        )}
        </div>

        {/* Right pane: the words and extras, scrolling on their own. */}
        <div
          data-studio-details={wide ? "" : undefined}
          className={wide ? "no-scrollbar flex min-w-0 flex-col gap-4 overflow-y-auto border-l border-border/60 py-6 pl-8" : "contents"}
        >

        {/* ═══ Page 2 · Details ═══════════════════════════════════
          What the post says and what it carries. The card on top is what
          the feed will show, kept up to date as you type, so there is no
          separate Preview page; tap it for the full-size version. */}
        {(step === 1 || wide) && (
          <>
            <button
              type="button"
              onClick={() => setFullPreview((v) => !v)}
              aria-expanded={fullPreview}
              data-preview-card
              className="flex w-full items-center gap-3 rounded-2xl border border-border bg-surface p-2.5 text-left transition-colors hover:border-white/20"
            >
              {imgs[0] ? (
                imgs[0].kind === "video" ? (
                  <video
                    src={imgs[0].url}
                    poster={BLANK_POSTER}
                    className="h-14 w-14 shrink-0 rounded-xl bg-black object-cover"
                    muted
                    playsInline
                    preload="metadata"
                  />
                ) : (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img src={imgs[0].url} alt="" className="h-14 w-14 shrink-0 rounded-xl object-cover" />
                )
              ) : (
                <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-elevated text-faint">
                  <FileText size={18} />
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[11px] text-faint">
                  {author.name} · now
                  {imgs.length > 0 ? ` · ${imgs.length} ${imgs.length === 1 ? "picture" : "pictures"}` : ""}
                </span>
                <span className="line-clamp-2 block text-[13px] leading-snug text-foreground">
                  {caption.trim() || body.trim() || <span className="text-faint">Your caption shows here</span>}
                </span>
              </span>
              <span className="shrink-0 text-[11px] font-bold text-muted">{fullPreview ? "Hide" : "Preview"}</span>
            </button>
            {fullPreview && (
              <PostPreview
                author={author}
                imageUrls={imgs.map((i) => i.url)}
                aspect={postAspect}
                caption={caption}
                body={body}
                track={track}
                pollOptions={pollOptions}
              />
            )}

            {/* Caption — the line that sits beside your @name in the feed.
          Labelled explicitly: two boxes differing only by placeholder text
          gave no way to tell what either one was for, or why one allowed
          280 characters and the other 1000. */}
            <div className="relative">
              <label
                htmlFor="post-caption"
                className="mb-1.5 flex items-baseline gap-2"
              >
                <span className="text-xs font-bold text-foreground">
                  Caption
                </span>
                <span className="text-[11px] text-faint">
                  Shows next to your name
                </span>
              </label>
              <textarea
                id="post-caption"
                ref={captionRef}
                value={caption}
                onChange={(e) => {
                  editCaption(e.target.value.slice(0, 280));
                  setCaptionCursor(e.target.selectionStart ?? 0);
                  setActiveField("caption");
                }}
                onSelect={(e) =>
                  setCaptionCursor(
                    (e.target as HTMLTextAreaElement).selectionStart ?? 0
                  )
                }
                onFocus={() => setActiveField("caption")}
                onBlur={() => setTimeout(resetPicker, 150)}
                rows={2}
                placeholder="Write a caption…"
                className="input resize-none"
              />
              {activeField === "caption" && (
                <SuggestionDropdown
                  suggestions={pickerSuggestions}
                  onSelect={applyPickerSelection}
                />
              )}
              {/* No echo box under the field. It restated the text you were looking
            at while you typed it, and the Preview page now shows the styled
            version properly, in place. */}
              <p className="mt-0.5 flex justify-between gap-2 text-xs text-faint">
                <span data-tag-counter>{tagCounter(caption + " " + body)}</span>
                <span>{caption.length}/280</span>
              </p>
              {(tagRefused || !captionTagsOk(caption + " " + body)) && (
                <p role="status" className="mt-0.5 text-xs font-semibold text-danger" data-tag-limit>
                  {TAG_LIMIT_MESSAGE}
                </p>
              )}

              {/* Appends rather than replaces, and respects the 280 cap so a full
            caption cannot be silently truncated by tapping a chip. */}
              <TopicSuggestions
                caption={caption}
                onPick={(tag) => {
                  const next =
                    caption.trimEnd() + (caption.trim() ? " " : "") + "#" + tag;
                  if (next.length <= 280) editCaption(next);
                }}
              />
            </div>

            {/* Body — the paragraph under the caption, behind "Add more".
              Most posts only need the caption, and two boxes side by side
              made every post look like it was missing something. Open by
              itself when there is already something in it (a draft). */}
            {moreOpen ? (
              <div className="relative">
                <label
                  htmlFor="post-body"
                  className="mb-1.5 flex items-baseline gap-2"
                >
                  <span className="text-xs font-bold text-foreground">
                    Say more
                  </span>
                  <span className="text-[11px] text-faint">
                    Optional · appears below the caption
                  </span>
                </label>
                <textarea
                  id="post-body"
                  ref={bodyRef}
                  value={body}
                  onChange={(e) => {
                    editBody(e.target.value.slice(0, 1000));
                    setBodyCursor(e.target.selectionStart ?? 0);
                    setActiveField("body");
                  }}
                  onSelect={(e) =>
                    setBodyCursor(
                      (e.target as HTMLTextAreaElement).selectionStart ?? 0
                    )
                  }
                  onFocus={() => setActiveField("body")}
                  onBlur={() => setTimeout(resetPicker, 150)}
                  rows={3}
                  placeholder="Add context, a story, your take…"
                  className="input resize-none"
                />
                {activeField === "body" && (
                  <SuggestionDropdown
                    suggestions={pickerSuggestions}
                    onSelect={applyPickerSelection}
                  />
                )}
                <p className="mt-0.5 text-right text-xs text-faint">
                  {body.length}/1000
                </p>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setShowMore(true);
                  setTimeout(() => bodyRef.current?.focus(), 0);
                }}
                className="self-start text-xs font-semibold text-muted transition-colors hover:text-foreground"
              >
                + Add more
              </button>
            )}

            {/* Parsed tags preview */}
            {(hashtags.length > 0 || mentions.length > 0) && (
              <div className="flex flex-wrap gap-1.5 rounded-xl bg-surface px-3 py-2">
                {hashtags.map((t) => (
                  <span
                    key={t}
                    className="rounded-full bg-hashtag/15 px-2 py-0.5 text-xs font-semibold text-hashtag"
                  >
                    #{t}
                  </span>
                ))}
                {mentions.map((m) => (
                  <span
                    key={m}
                    className="rounded-full bg-verified/15 px-2 py-0.5 text-xs font-semibold text-verified"
                  >
                    @{m}
                  </span>
                ))}
              </div>
            )}

            <p className="text-xs text-faint">
              Use # to add hashtags · @ to mention someone
            </p>
          </>
        )}

        {/* ── Attachments ─────────────────────────────────────────
          On the compose page, because they are things you add to the post,
          not things you check on the way out.

          A list, not dashed pills. As pills they read as optional garnish
          and three of them wrapped into an untidy row; as full-width rows
          they read as a menu of what a post can carry, and each one has
          somewhere to show what you picked. */}
        {(step === 1 || wide) && (
          <>
            <div className="overflow-hidden rounded-2xl border border-border bg-surface">
              {track ? (
                <div className="border-b border-border p-3">
                  <TrackChip track={track} onRemove={() => setTrack(null)} />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setTrackPickerOpen(true)}
                  className="flex w-full items-center gap-3 border-b border-border px-3.5 py-3 text-left transition-colors hover:bg-white/[0.03]"
                >
                  <Music size={16} className="shrink-0 text-muted" />
                  <span className="flex-1 text-sm font-semibold">Music</span>
                  <span className="text-xs text-faint">Add a song</span>
                  <ChevronRight size={15} className="shrink-0 text-faint" />
                </button>
              )}

              {pollOptions === null ? (
                <button
                  type="button"
                  onClick={() => setPollOptions(["", ""])}
                  className="flex w-full items-center gap-3 border-b border-border px-3.5 py-3 text-left transition-colors hover:bg-white/[0.03]"
                >
                  <BarChart2 size={16} className="shrink-0 text-muted" />
                  <span className="flex-1 text-sm font-semibold">Poll</span>
                  <span className="text-xs text-faint">Ask something</span>
                  <ChevronRight size={15} className="shrink-0 text-faint" />
                </button>
              ) : (
                <div className="flex flex-col gap-2 border-b border-border p-3">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold uppercase tracking-widest text-faint">
                      Poll
                    </p>
                    <button
                      type="button"
                      onClick={() => setPollOptions(null)}
                      aria-label="Remove poll"
                      className="flex h-6 w-6 items-center justify-center rounded-full text-muted hover:text-foreground"
                    >
                      <X size={14} />
                    </button>
                  </div>
                  {pollOptions.map((opt, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <input
                        value={opt}
                        onChange={(e) =>
                          setPollOptions((prev) =>
                            prev!.map((o, j) =>
                              j === i ? e.target.value.slice(0, 60) : o
                            )
                          )
                        }
                        placeholder={`Option ${i + 1}`}
                        className="input h-10 flex-1 text-sm"
                      />
                      {pollOptions.length > 2 && (
                        <button
                          type="button"
                          onClick={() =>
                            setPollOptions((prev) =>
                              prev!.filter((_, j) => j !== i)
                            )
                          }
                          aria-label={`Remove option ${i + 1}`}
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted hover:text-foreground"
                        >
                          <X size={14} />
                        </button>
                      )}
                    </div>
                  ))}
                  {pollOptions.length < 4 && (
                    <button
                      type="button"
                      onClick={() => setPollOptions((prev) => [...prev!, ""])}
                      className="self-start rounded-pill border border-dashed border-border px-3 py-1.5 text-xs font-semibold text-muted transition-colors hover:text-foreground"
                    >
                      + Add option
                    </button>
                  )}
                  <p className="text-[11px] text-faint">
                    Your caption is the question. 2–4 options.
                  </p>
                </div>
              )}

              <button
                type="button"
                role="switch"
                aria-checked={!closeComments}
                aria-label="Comments"
                data-close-comments={closeComments ? "on" : "off"}
                onClick={() => {
                  haptics.select();
                  setCloseComments((v) => !v);
                }}
                className="flex w-full items-center gap-3 px-3.5 py-3 text-left transition-colors hover:bg-white/[0.03]"
              >
                {closeComments ? (
                  <MessageCircleOff size={16} className="shrink-0 text-muted" />
                ) : (
                  <MessageCircle size={16} className="shrink-0 text-muted" />
                )}
                <span className="flex-1 text-sm font-semibold">Comments</span>
                {/* A switch, asked for 3 Dec: on is lime, as in Settings. */}
                <SwitchTrack on={!closeComments} />
              </button>

              {scheduleAt === null ? (
                <button
                  type="button"
                  onClick={() => setSchedulePickerOpen(true)}
                  className="flex w-full items-center gap-3 px-3.5 py-3 text-left transition-colors hover:bg-white/[0.03]"
                >
                  <Clock size={16} className="shrink-0 text-muted" />
                  <span className="flex-1 text-sm font-semibold">Schedule</span>
                  <span className="text-xs text-faint">Post later</span>
                  <ChevronRight size={15} className="shrink-0 text-faint" />
                </button>
              ) : (
                <div className="flex items-center gap-3 px-3.5 py-3">
                  <CalendarClock size={16} className="shrink-0 text-accent" />
                  <button
                    type="button"
                    onClick={() => setSchedulePickerOpen(true)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <span className="block text-sm font-semibold">
                      Scheduled
                    </span>
                    <span className="block truncate text-xs text-muted">
                      {formatSchedule(scheduleAt)}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setScheduleAt(null);
                      setScheduleError(null);
                    }}
                    aria-label="Cancel schedule"
                    className="shrink-0 text-muted hover:text-foreground"
                  >
                    <X size={15} />
                  </button>
                </div>
              )}
            </div>

            {scheduleError && (
              <p role="alert" className="rounded-xl bg-danger/10 px-3 py-2 text-xs text-danger">
                {scheduleError}
              </p>
            )}

            {/* "Scheduled" alone, next to a Schedule row, read as a status rather
          than a link to the list. */}
            <Link
              href="/create/scheduled"
              className="self-end text-xs font-semibold text-muted hover:text-foreground"
            >
              View scheduled
            </Link>

            <TrackPicker
              open={trackPickerOpen}
              onClose={() => setTrackPickerOpen(false)}
              onSelect={setTrack}
            />
            <SchedulePicker
              open={schedulePickerOpen}
              value={scheduleAt}
              onClose={() => setSchedulePickerOpen(false)}
              onConfirm={(at) => {
                setScheduleAt(at);
                setScheduleError(null);
              }}
            />
          </>
        )}

        {/* ── Step navigation ─────────────────────────────────────
          One button per page. Going back is the header arrow's job, so
          nothing down here competes with it. Next is never locked: a post
          can be words alone, and this is how you get to them. */}
        {wide ? null : step === 0 ? (
          <button
            type="button"
            onClick={() => setStep(1)}
            className="flex h-12 w-full items-center justify-center gap-1.5 rounded-xl bg-accent text-sm font-bold text-accent-ink transition-transform active:scale-[0.99]"
          >
            Next <ChevronRight size={17} />
          </button>
        ) : (
          <div className="flex items-center gap-2">
            {/* Second way back, next to the thing you are deciding about. */}
            <button
              type="button"
              onClick={() => setStep(0)}
              aria-label="Back to photos"
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-border text-muted transition-colors hover:border-white/25 hover:text-foreground"
            >
              <ChevronLeft size={18} />
            </button>
            {postButton("flex-1")}
          </div>
        )}
        </div>
      </div>
      </div>

      {/*
        Describing a picture.

        A sheet rather than a field under each thumbnail: ten photos would
        mean ten text boxes stacked down the composer, and the description
        is a thing you write once per picture and rarely come back to.

        MAX_ALT is longer than the caption limit on purpose. A description
        does a different job — it says what is in the picture, where the
        caption says what you think about it — and that often takes more
        words, not fewer.
      */}
      <BottomSheet
        open={describing !== null}
        onClose={() => setDescribing(null)}
        title="Describe this"
      >
        {describing !== null && (
          <AltEditor
            key={describing}
            initial={imgs.find((x) => x.id === describing)?.alt ?? ""}
            isVideo={imgs.find((x) => x.id === describing)?.kind === "video"}
            onSave={(text) => {
              const clean = text.trim();
              setImgs((prev) =>
                prev.map((x) => (x.id === describing ? { ...x, alt: clean || null } : x)),
              );
              setDescribing(null);
            }}
          />
        )}
      </BottomSheet>
    </>
  );
}
