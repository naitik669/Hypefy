"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { X, LayoutGrid, ChevronLeft, ChevronRight, ExternalLink, MoreHorizontal, Trash2, Bookmark, BookmarkCheck, Loader2, FileText, Eye, Flag, Ban } from "lucide-react";
import { SendIcon } from "@/components/ui/ShareIcon";
import { shieldProps } from "@/lib/overlay-shield";
import { createClient } from "@/lib/supabase/client";
import { Avatar } from "@/components/ui/Avatar";
import { ShowViewersSheet } from "@/components/shows/ShowViewersSheet";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import {
  parseTrack,
  ensurePreviewPlaying,
  pausePreview,
  stopPreview,
} from "@/lib/music";
import { useToast } from "@/components/ui/ToastProvider";
import { hypeResult } from "@/lib/supabase/typed";
import { ReportSheet } from "@/components/ui/ReportSheet";
import { safeBack } from "@/lib/safe-back";
import { scheduleUndoable } from "@/lib/undoable";

type ShowProfile = {
  display_name: string | null;
  avatar_hue: number | null;
  username: string | null;
  avatar_url?: string | null;
} | null;

type LinkedPost = {
  id: string;
  caption: string | null;
  image_url: string | null;
  image_urls?: string[] | null;
  profiles: {
    display_name: string | null;
    username: string | null;
    avatar_hue: number | null;
    avatar_url?: string | null;
  } | null;
} | null;

export type ShowItem = {
  id: string;
  user_id: string;
  media_url: string | null;
  /** Which part of a video Show plays. Null either side means no bound (0216). */
  trim_start?: number | null;
  trim_end?: number | null;
  caption: string | null;
  created_at: string;
  hype_count?: number;
  /** On a Showcase board, so it outlives its day. */
  kept?: boolean;
  linked_post_id?: string | null;
  linked_post?: LinkedPost;
  profiles: ShowProfile;
  /** Attached song ({id,title,artist,artwork,preview} jsonb) — see src/lib/music. */
  track?: unknown;
  /** What is arranged on top of the picture — see src/lib/show-layers. */
  layers?: unknown;
  /**
   * False when there is no Show row for a hype or a reply to land on: a Shot
   * or an upload played from a Showcase. Absent means true.
   */
  reactable?: boolean;
};

/** A Showcase board being played, for its header, grid button and strip. */
export type BoardChrome = {
  id: string;
  title: string;
  /** One still per item, in play order, for the hold strip. */
  thumbs: { src: string; isVideo: boolean }[];
};

import { showDurationMs, showMediaKind } from "@/lib/show-media";
import { playbackWindow } from "@/lib/shot-trim";
import { isVideoUrl } from "@/lib/video-mime";
import { BLANK_POSTER } from "@/lib/blank-poster";
import { readLayers, showSong } from "@/lib/show-layers";
import { diaryTheme } from "@/components/diary/DiaryPage";
import { keepShow, unkeepShow } from "@/lib/show-keep";
import { HypeParticles } from "@/components/feed/HypeParticles";
import { LayerStack } from "@/components/shows/LayerView";
import type { PollState } from "@/components/shows/ShowPoll";
import { EMPTY_STICKER_STATE, readStickerState, type StickerState } from "@/lib/show-stickers";
import { ShowResultsSheet } from "@/components/shows/ShowResultsSheet";
import type { EmbedState } from "@/components/shows/ShowWidgetPickers";
import { storyGesture, storyKey, type StoryMove } from "@/lib/story-gesture";
import { wasStripHold } from "@/lib/showcase-board";
import Link from "next/link";
import { HypeIcon } from "@/components/ui/HypeIcon";
import { releaseMedia } from "@/lib/media-release-client";

function timeAgo(iso: string) {
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export function ShowViewer({
  shows,
  startIdx = 0,
  currentUserId,
  hideMenu = false,
  board,
}: {
  shows: ShowItem[];
  startIdx?: number;
  currentUserId: string | null;
  /** Set when playing a Showcase: names it, adds the grid button and the hold strip. */
  board?: BoardChrome;
  /**
   * Drops the ⋯ menu entirely.
   *
   * Set when playing a Showcase board, where the items are references to
   * content that lives elsewhere. Every action in that menu acts on a row in
   * `shows` — delete, and the showcase toggle — so on a board entry it would
   * either operate on something the viewer did not think they were touching,
   * or, for an uploaded item that has no `shows` row at all, silently do
   * nothing. Managing a board belongs to the board.
   */
  hideMenu?: boolean;
}) {
  const router = useRouter();
  const [idx, setIdx] = useState(startIdx);
  // Which of these are kept — that is, on a Showcase board. It was
  // the is_showcase flag, which 0068 superseded and 0185 stopped
  // reading: a flagged Show survived its day but appeared on no board,
  // so "kept" meant two different things depending on who was asking.
  const [showcasedIds, setShowcasedIds] = useState<Set<string>>(
    () => new Set(shows.filter((s) => s.kept).map((s) => s.id))
  );

  const show = shows[idx];
  if (!show) return null;

  function goNext() {
    if (idx < shows.length - 1) setIdx((i) => i + 1);
    else safeBack(router);
  }
  function goPrev() {
    if (idx > 0) setIdx((i) => i - 1);
  }

  return (
    // data-desktop-frame: phone-shaped and centred on a desktop, the rest of
    // the window dimmed (globals.css). lg:z-[61] lifts it over the rail
    // (z-60) there, so the dimmed border covers the rail rather than the rail
    // showing through it bright and clickable; still below every sheet (70+).
    <div data-desktop-frame className="fixed inset-0 z-50 bg-black lg:z-[61]" {...shieldProps}>
      <ShowScreen
        key={show.id}
        show={show}
        total={shows.length}
        idx={idx}
        currentUserId={currentUserId}
        hideMenu={hideMenu}
        board={board}
        onJump={(i) => setIdx(Math.max(0, Math.min(i, shows.length - 1)))}
        isShowcase={showcasedIds.has(show.id)}
        onShowcaseToggle={(id, val) =>
          setShowcasedIds((prev) => {
            const next = new Set(prev);
            val ? next.add(id) : next.delete(id);
            return next;
          })
        }
        onNext={goNext}
        onPrev={goPrev}
        onClose={() => safeBack(router)}
      />
    </div>
  );
}

function ShowScreen({
  show,
  total,
  idx,
  currentUserId,
  hideMenu = false,
  board,
  onJump,
  isShowcase,
  onShowcaseToggle,
  onNext,
  onPrev,
  onClose,
}: {
  show: ShowItem;
  total: number;
  idx: number;
  currentUserId: string | null;
  hideMenu?: boolean;
  board?: BoardChrome;
  onJump: (idx: number) => void;
  isShowcase: boolean;
  onShowcaseToggle: (id: string, val: boolean) => void;
  onNext: () => void;
  onPrev: () => void;
  onClose: () => void;
}) {
  const router = useRouter();
  const supabase = createClient();
  const showToast = useToast();
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  /** The video's own length, once it knows it. Null for a photo, and
   *  until metadata arrives. */
  const [mediaSecs, setMediaSecs] = useState<number | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [reply, setReply] = useState("");
  const rafRef = useRef<number>(0);
  const progressRef = useRef(0);

  const [menuOpen, setMenuOpen] = useState(false);
  /** The hold strip on a Showcase: every item, tap one to jump. Holds the clock. */
  const [stripOpen, setStripOpen] = useState(false);
  const [viewerMenuOpen, setViewerMenuOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [confirmBlock, setConfirmBlock] = useState(false);

  async function blockAuthor() {
    setConfirmBlock(false);
    const { error } = await supabase.rpc("block_user", {
      p_blocked: show.user_id,
    });
    if (error) {
      showToast(error.message ?? "Couldn't block, try again");
      setPaused(false);
      return;
    }
    showToast("Blocked");
    // Leave the Show rather than sitting inside content from someone you
    // just blocked.
    onClose();
    router.refresh();
  }
  const [viewersOpen, setViewersOpen] = useState(false);
  const [actionPending, setActionPending] = useState<
    "delete" | "showcase" | null
  >(null);

  const isOwner = !!currentUserId && currentUserId === show.user_id;
  const name = show.profiles?.display_name ?? show.profiles?.username ?? "User";
  const hue = show.profiles?.avatar_hue ?? 280;

  const [hyped, setHyped] = useState(false);
  /**
   * The burst, which a Show never had.
   *
   * Hype is the app's own verb and this is the one screen where it
   * happened silently — the star changed colour and a number went up.
   * The keyframes have been in globals.css since the feed got them;
   * nothing here was firing them.
   */
  const [hypeBurst, setHypeBurst] = useState(false);
  const [hypeCount, setHypeCount] = useState(show.hype_count ?? 0);
  const [hypePending, setHypePending] = useState(false);
  const [viewCount, setViewCount] = useState<number | null>(null);
  const [sendingReply, setSendingReply] = useState(false);
  const [replyStatus, setReplyStatus] = useState<"idle" | "sent" | "error">(
    "idle"
  );
  const [replyError, setReplyError] = useState<string | null>(null);

  // Server-side view tracking: viewers register a view, owners see the count
  useEffect(() => {
    if (!currentUserId) return;
    if (isOwner) {
      supabase
        .from("show_views")
        .select("viewer_id", { count: "exact", head: true })
        .eq("show_id", show.id)
        .then(({ count }) => setViewCount(count ?? 0));
    } else {
      supabase
        .from("show_views")
        .upsert(
          { show_id: show.id, viewer_id: currentUserId },
          { onConflict: "show_id,viewer_id", ignoreDuplicates: true }
        )
        .then(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show.id, currentUserId, isOwner]);

  const showTrack = useMemo(() => showSong(show.track, readLayers(show.layers)), [show.track, show.layers]);
  /**
   * The song's name at the foot is for a song picked with "Add sound",
   * which has nothing else on the picture saying what is playing. A music
   * sticker is already that label — drawing the name again under it showed
   * the same song twice.
   */
  const songLabel = useMemo(() => parseTrack(show.track), [show.track]);

  // Song on the Show: plays while this screen is up, pauses with the story
  // timer (hold / menus / sheets), and stops when the screen unmounts.
  useEffect(() => {
    if (!showTrack) return;
    if (paused || menuOpen || viewersOpen) {
      pausePreview();
    } else {
      // Only the part its author picked, round and round.
      ensurePreviewPlaying(showTrack, showTrack.length ? { loop: true } : undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showTrack?.id, paused, menuOpen, viewersOpen]);
  useEffect(() => () => stopPreview(), []);

  const linkedPost = show.linked_post ?? null;
  const postAuthorName =
    linkedPost?.profiles?.display_name ??
    linkedPost?.profiles?.username ??
    "User";
  const postAuthorHue = linkedPost?.profiles?.avatar_hue ?? 280;

  // The specific image selected for the embed (stored in media_url for linked-post shots)
  const embedImage = show.linked_post_id ? show.media_url : null;
  const hasEmbedImage = !!embedImage;

  useEffect(() => {
    let active = true;
    async function loadHype() {
      if (!currentUserId) return;
      const [mine, totals] = await Promise.all([
        supabase
          .from("hypes")
          .select("id")
          .eq("user_id", currentUserId)
          .eq("target_type", "show")
          .eq("target_id", show.id)
          .maybeSingle(),
        supabase
          .from("shows")
          .select("hype_count")
          .eq("id", show.id)
          .maybeSingle(),
      ]);
      if (!active) return;
      setHyped(!!mine.data);
      if (totals.data) setHypeCount(totals.data.hype_count ?? 0);
    }
    loadHype();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show.id, currentUserId]);

  async function toggleShowHype() {
    if (hypePending || !currentUserId) return;
    const prev = hyped,
      prevCount = hypeCount;
    setHypePending(true);
    setHyped(!prev);
    setHypeCount((c) => c + (prev ? -1 : 1));
    // Only on the way in. Taking a hype back is a correction, and
    // celebrating it reads as the opposite of what happened.
    if (!prev) {
      setHypeBurst(true);
      window.setTimeout(() => setHypeBurst(false), 600);
    }
    try {
      const { data, error } = await supabase.rpc("toggle_hype", {
        p_target_type: "show",
        p_target_id: show.id,
        p_owner_id: show.user_id,
      });
      if (error) throw error;
      const res = hypeResult(data);
      if (res) {
        setHyped(res.hyped);
        setHypeCount(res.hype_count);
      }
    } catch {
      setHyped(prev);
      setHypeCount(prevCount);
    } finally {
      setHypePending(false);
    }
  }

  /** Send a Show reply as a DM to the owner, carrying which Show it answers. */
  async function sendReply() {
    const text = reply.trim();
    if (!text || sendingReply || !currentUserId || isOwner) return;
    setSendingReply(true);
    setReplyError(null);

    const { data: convId, error: convErr } = await supabase.rpc(
      "get_or_create_dm",
      { p_other: show.user_id }
    );
    if (convErr || !convId) {
      setSendingReply(false);
      setReplyStatus("error");
      setReplyError(
        convErr?.message?.includes("dm_restricted")
          ? "They only accept DMs from people they follow"
          : convErr?.message?.includes("blocked")
          ? "Can't reply to this account"
          : "Couldn't send reply"
      );
      setTimeout(() => {
        setReplyStatus("idle");
        setReplyError(null);
      }, 2600);
      return;
    }

    // The Show it answers travels with it (0191), and the chat draws it
    // above the words — so the words are only the words. They used to
    // open with a fixed prefix, which said which kind of thing they
    // answered and never which one.
    const { error: sendErr } = await supabase.rpc("send_message", {
      p_conversation_id: convId,
      p_body: text,
      p_kind: "text",
      p_post_id: undefined,
      p_reply_to_id: undefined,
      p_shot_id: undefined,
      p_metadata: { show_id: show.id },
    });

    setSendingReply(false);
    if (sendErr) {
      setReplyStatus("error");
      setReplyError("Couldn't send reply");
      setTimeout(() => {
        setReplyStatus("idle");
        setReplyError(null);
      }, 2600);
      return;
    }
    setReply("");
    setReplyStatus("sent");
    setTimeout(() => setReplyStatus("idle"), 2200);
  }

  function deleteShow() {
    // Deferred, not reversed: a Show is a hard-deleted row, so the only undo
    // that tells the truth is one that stops the delete from happening. The
    // viewer closes at once; the row goes in five seconds unless Undo.
    setMenuOpen(false);
    onClose();

    const cancel = scheduleUndoable(async () => {
      const { data, error } = await supabase
        .from("shows")
        .delete()
        .eq("id", show.id)
        .select("media_url, poster_url");
      if (error || !data?.length) {
        showToast("Couldn't delete that Show. Try again.");
        return;
      }
      // Its picture or clip, which deleting the row never removed. Expiry
      // has always removed them (the reaper); deleting by hand now does too.
      void releaseMedia({ row: data[0] });
      router.refresh();
    });

    const isVideo = isVideoUrl(show.media_url);
    showToast("Show deleted", "plain", {
      label: "Undo",
      detail: show.caption?.trim() || "Your Show",
      thumb: { src: isVideo ? null : show.media_url ?? null, name: show.caption ?? "Show" },
      onClick: () => {
        cancel();
        router.refresh();
      },
    });
  }

  async function toggleShowcase() {
    setActionPending("showcase");
    const next = !isShowcase;
    const ok = next
      ? await keepShow(supabase, show.user_id, show.id)
      : await unkeepShow(supabase, show.id);
    setActionPending(null);
    if (!ok) {
      showToast("Couldn't update your showcase. Try again.");
      return;
    }
    onShowcaseToggle(show.id, next);
    setMenuOpen(false);
  }

  useEffect(() => {
    progressRef.current = 0;
    setProgress(0);
    setMediaSecs(null);
  }, [show.id]);

  /**
   * The frame the layers are placed in.
   *
   * Positions are fractions, so they need a real width and height to
   * become pixels. Measured rather than assumed: this screen is a phone
   * most of the time and a centred column on a desktop.
   */
  const frameRef = useRef<HTMLDivElement | null>(null);
  const [frameSize, setFrameSize] = useState({ width: 390, height: 844 });

  useEffect(() => {
    const el = frameRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const seen = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) setFrameSize({ width, height });
    });
    seen.observe(el);
    return () => seen.disconnect();
  }, []);

  const layers = useMemo(() => readLayers(show.layers), [show.layers]);

  /**
   * What the server knows about this Show's polls.
   *
   * One call for the whole Show rather than one per poll, and nothing
   * at all when it carries none — most Shows do not.
   */
  const [polls, setPolls] = useState<Record<string, PollState>>({});
  const hasPoll = useMemo(() => layers.some((l) => l.type === "poll" || l.type === "quiz"), [layers]);

  useEffect(() => {
    if (!hasPoll) return;
    let dropped = false;
    void supabase
      .rpc("show_poll_tallies", { p_show_id: show.id })
      .then(({ data }) => {
        if (dropped || !data) return;
        setPolls(data as Record<string, PollState>);
      });
    return () => {
      dropped = true;
    };
  }, [show.id, hasPoll, supabase]);

  /**
   * Hype sliders, countdown reminders and Add yours counts, in one call,
   * and only for a Show that carries one of them.
   */
  const [stickers, setStickers] = useState<StickerState>(EMPTY_STICKER_STATE);
  const hasLive = useMemo(
    () => layers.some((l) => l.type === "slider" || l.type === "countdown" || l.type === "addyours"),
    [layers],
  );
  useEffect(() => {
    if (!hasLive) return;
    let dropped = false;
    void supabase.rpc("show_sticker_state", { p_show_id: show.id }).then(({ data }) => {
      if (!dropped) setStickers(readStickerState(data));
    });
    return () => {
      dropped = true;
    };
  }, [show.id, hasLive, supabase]);

  /**
   * What you answered a question sticker, so coming back shows it.
   *
   * Read straight from the table rather than through an RPC: the RLS policy on
   * `show_answers` already returns the asker's own rows (and the author's),
   * which is exactly this query. Only for a Show carrying a question, like the
   * two above. Moves into `show_sticker_state` with 0194, where it becomes one
   * call instead of two.
   */
  const [answers, setAnswers] = useState<Record<string, string>>({});

  /**
   * Which sticker's results are open, if any. Null means closed; a layer id
   * means opened by tapping that one, and the sheet scrolls to it.
   */
  const [results, setResults] = useState<string | null>(null);
  const hasQuestion = useMemo(() => layers.some((l) => l.type === "question"), [layers]);
  useEffect(() => {
    if (!hasQuestion || !currentUserId) return;
    let dropped = false;
    void supabase
      .from("show_answers")
      .select("layer_id, body")
      .eq("show_id", show.id)
      .eq("asker_id", currentUserId)
      .then(({ data }) => {
        if (dropped || !data) return;
        const mine: Record<string, string> = {};
        // Newest wins while a viewer can still answer twice; 0194 makes that
        // impossible with a unique index, and this keeps working either way.
        for (const row of data) mine[row.layer_id as string] = row.body as string;
        setAnswers(mine);
      });
    return () => {
      dropped = true;
    };
  }, [show.id, hasQuestion, currentUserId, supabase]);

  /**
   * What the embedded posts and Shots look like now.
   *
   * Read by id rather than copied onto the layer when it was placed, so
   * a post that has since been deleted or taken down stops appearing
   * inside every Show that embedded it. Both queries go through RLS, so
   * one that is hidden from this reader comes back as nothing — which is
   * what `gone` means here, and the layer stops being a door to it.
   */
  const [embeds, setEmbeds] = useState<Record<string, EmbedState>>({});
  const embedded = useMemo(
    () =>
      layers.filter(
        (l) => l.type === "post" || l.type === "shot" || l.type === "spotlight" || l.type === "hypecard",
      ),
    [layers],
  );
  useEffect(() => {
    if (embedded.length === 0) return;
    let dropped = false;

    const postIds = embedded
      .filter((l) => l.type === "post")
      .map((l) => (l.payload as { postId: string }).postId);
    const shotIds = embedded
      .filter((l) => l.type === "shot")
      .map((l) => (l.payload as { shotId: string }).shotId);
    const wantsSpotlight = embedded.some((l) => l.type === "spotlight");
    // A Hype card keeps nothing but an id, so everything on it is read here.
    const cardOwners = embedded
      .filter((l) => l.type === "hypecard")
      .map((l) => (l.payload as { ownerId: string }).ownerId);

    void (async () => {
      const [posts, shots, notes, owners] = await Promise.all([
        postIds.length
          ? supabase
              .from("posts")
              .select("id, image_url, image_urls, caption, body, author:profiles!posts_user_id_fkey(username)")
              .in("id", postIds)
              .is("removed_at", null)
          : Promise.resolve({ data: [] as never[] }),
        shotIds.length
          ? supabase
              .from("shots")
              .select("id, poster_url, caption, media_url, author:profiles!shots_user_id_fkey(username)")
              .in("id", shotIds)
              .is("removed_at", null)
          : Promise.resolve({ data: [] as never[] }),
        // A Spotlight page is read through get_notes, which already decides
        // who may see whose: one you may not see reads as ended.
        wantsSpotlight ? supabase.rpc("get_notes") : Promise.resolve({ data: [] as never[] }),
        // Public columns only. A card shows what a profile shows.
        cardOwners.length
          ? supabase
              .from("profiles")
              .select("id, username, display_name, avatar_url, avatar_hue, member_no, created_at")
              .in("id", cardOwners)
          : Promise.resolve({ data: [] as never[] }),
      ]);
      if (dropped) return;

      const byPost = new Map(
        (posts.data ?? []).map((p) => [
          p.id,
          {
            thumb: p.image_url ?? p.image_urls?.[0] ?? null,
            caption: p.caption ?? p.body ?? null,
            author: authorOf(p.author),
          } satisfies EmbedState,
        ]),
      );
      const byShot = new Map(
        (shots.data ?? []).map((s) => [
          s.id,
          {
            thumb: s.poster_url ?? null,
            caption: s.caption ?? null,
            video: s.media_url ?? null,
            author: authorOf(s.author),
          } satisfies EmbedState,
        ]),
      );

      const byOwner = new Map(
        (owners.data ?? []).map((o) => [
          o.id,
          {
            thumb: o.avatar_url ?? null,
            caption: o.display_name ?? null,
            author: o.username ?? null,
            memberNo: o.member_no ?? null,
            since: o.created_at ?? null,
            hue: o.avatar_hue ?? null,
          } satisfies EmbedState,
        ]),
      );

      const next: Record<string, EmbedState> = {};
      for (const layer of embedded) {
        const found =
          layer.type === "hypecard"
            ? byOwner.get((layer.payload as { ownerId: string }).ownerId)
            : layer.type === "spotlight"
              ? spotlightOf(notes.data, (layer.payload as { ownerId: string }).ownerId)
              : layer.type === "post"
                ? byPost.get((layer.payload as { postId: string }).postId)
                : byShot.get((layer.payload as { shotId: string }).shotId);
        next[layer.id] = found ?? { thumb: null, caption: null, gone: true };
      }
      setEmbeds(next);
    })();

    return () => {
      dropped = true;
    };
  }, [embedded, supabase]);

  const kind = showMediaKind(show.media_url);
  /**
   * The part of the clip that plays.
   *
   * Read with the same helper a Shot uses, because a Show and a Shot
   * store this identically on purpose. Null either side is no bound,
   * which is every Show posted before 0216 and every photo one.
   */
  const win = playbackWindow(show);
  // Measured over the window, not the file: the progress bar has to
  // describe what will actually play, or it runs out while the picture
  // carries on. mediaSecs is already the window length — see the
  // loadedmetadata handler below.
  const duration = showDurationMs(show.media_url, mediaSecs);

  /**
   * The video follows the story clock rather than running on its own.
   *
   * A tap-and-hold pauses the bar; it has to pause the picture too, or the
   * clip plays on silently behind a frozen progress bar and the two are
   * describing different moments.
   */
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (paused || menuOpen || viewersOpen || stripOpen) {
      v.pause();
      return;
    }
    const tryPlay = v.play();
    if (!tryPlay) return;
    tryPlay.catch((err: unknown) => {
      // Only autoplay refusal is worth answering. Anything else — a
      // missing file, a codec the device will not take — is a broken
      // Show, and muting it would not help.
      if ((err as { name?: string })?.name !== "NotAllowedError") return;
      v.muted = true;
      void v.play().catch(() => {});
    });
  }, [show.id, paused, menuOpen, viewersOpen, stripOpen]);

  useEffect(() => {
    if (paused || menuOpen || viewersOpen || stripOpen) return;
    const lastP = progressRef.current;
    let base = 0;
    function tick(now: number) {
      if (base === 0) base = now - lastP * duration;
      const p = Math.min((now - base) / duration, 1);
      progressRef.current = p;
      setProgress(p);
      if (p < 1) rafRef.current = requestAnimationFrame(tick);
      else onNext();
    }
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [show.id, paused, menuOpen, viewersOpen, stripOpen, duration, onNext]);

  /**
   * One place where a press turns into a move.
   *
   * Holding pauses the clock the moment the finger lands, so a long look
   * at somebody's photo does not run out underneath them; letting go
   * un-pauses whatever the press turned out to mean.
   */
  const press = useRef<{ x: number; y: number; t: number } | null>(null);

  function act(move: StoryMove) {
    if (move === "next") onNext();
    else if (move === "prev") onPrev();
    else if (move === "close") onClose();
  }

  function onPressDown(e: React.PointerEvent) {
    press.current = { x: e.clientX, y: e.clientY, t: performance.now() };
    setPaused(true);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }

  function onPressUp(e: React.PointerEvent) {
    const from = press.current;
    press.current = null;
    setPaused(false);
    if (!from) return;
    const box = e.currentTarget.getBoundingClientRect();
    // On a Showcase, a long still press opens the strip of every item
    // instead of only pausing. It stays open after letting go, because the
    // finger that held is the one that has to pick.
    if (
      board &&
      wasStripHold({ dx: e.clientX - from.x, dy: e.clientY - from.y, ms: performance.now() - from.t })
    ) {
      setStripOpen(true);
      return;
    }
    act(
      storyGesture({
        dx: e.clientX - from.x,
        dy: e.clientY - from.y,
        ms: performance.now() - from.t,
        x: e.clientX - box.left,
        width: box.width,
      }),
    );
  }

  function onPressCancel() {
    press.current = null;
    setPaused(false);
  }

  // Arrow keys and Escape, which this screen never had.
  useEffect(() => {
    if (menuOpen || viewersOpen) return;
    function onKey(e: KeyboardEvent) {
      // With the strip open, Escape puts the strip away and nothing else moves.
      if (stripOpen) {
        if (e.key === "Escape") setStripOpen(false);
        return;
      }
      const el = document.activeElement;
      // Not while somebody is writing a reply: Escape should leave the
      // field, and an arrow key should move the caret.
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return;
      const move = storyKey(e.key);
      if (!move) return;
      e.preventDefault();
      if (move === "next") onNext();
      else if (move === "prev") onPrev();
      else onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen, viewersOpen, stripOpen, onNext, onPrev, onClose]);

  function openLinkedPost() {
    if (!linkedPost) return;
    setPaused(true);
    router.push(`/p/${linkedPost.id}`);
  }

  return (
    <div className="relative h-full w-full overflow-hidden bg-black">
      {/* ── Background ── */}
      {show.linked_post_id ? (
        // Post-share shot: blurred image or dark gradient
        hasEmbedImage ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={embedImage!}
              alt=""
              aria-hidden
              className="absolute inset-0 h-full w-full scale-110 object-cover blur-3xl"
              style={{ opacity: 0.35 }}
            />
            <div className="absolute inset-0 bg-black/60" />
          </>
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-[#0d0d1e] via-[#111128] to-[#08080f]" />
        )
      ) : kind === "video" ? (
        // A video Show. The picker has always accepted one and the bucket
        // has always stored it; only the viewer insisted on an <img>.
        <video
          ref={videoRef}
          poster={BLANK_POSTER}
          src={show.media_url ?? undefined}
          className="absolute inset-0 h-full w-full object-cover"
          playsInline
          autoPlay
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            const stop = win.end ?? v.duration;
            setMediaSecs(Math.max(0, stop - win.start));
            // Straight to the chosen start, so the first frame somebody
            // sees is the one the author picked.
            if (win.start > 0) v.currentTime = win.start;
          }}
          onTimeUpdate={(e) => {
            // Stop at the chosen end rather than running on into the part
            // that was trimmed off. Without this a window of 0:10–0:40 on
            // a minute-long clip plays 0:10 to 0:40 and then keeps going
            // while the bar sits full.
            if (win.end != null && e.currentTarget.currentTime >= win.end) {
              e.currentTarget.pause();
            }
          }}
          aria-label={show.caption ?? "Show"}
        />
      ) : show.media_url ? (
        // Normal shot: full-bleed image
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={show.media_url}
          alt={show.caption ?? "Show"}
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : (
        <div className="absolute inset-0 bg-gradient-to-br from-accent/40 to-[hsl(280deg_80%_20%)]" />
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/30" />

      {/* What was arranged on top of the picture. Above the scrim so the
          words stay readable, and above the gesture surface — it was
          below it, so every press on a poll, a link or a slider went to
          the surface and moved to the next Show instead. The stack itself
          takes no press: only a layer that is really something to press
          does (LayerView's PRESSABLE), and every other tap falls through
          to the surface as before. Below the chrome. */}
      <div
        ref={frameRef}
        className="pointer-events-none absolute inset-0 z-[11]"
        // Using a sticker holds the Show: a finger on a slider, or an
        // answer being typed, should not be cut off by the next Show.
        onPointerDown={() => setPaused(true)}
        onPointerUp={(e) => {
          if (!e.currentTarget.contains(document.activeElement)) setPaused(false);
        }}
        onPointerCancel={() => setPaused(false)}
        onFocus={() => setPaused(true)}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPaused(false);
        }}
      >
        <LayerStack
          layers={layers}
          frame={frameSize}
          showId={show.id}
          polls={polls}
          embeds={embeds}
          stickers={stickers}
          answers={answers}
          isAuthor={isOwner}
          onResults={isOwner ? setResults : undefined}
          hyped={hyped}
          onHype={toggleShowHype}
        />
      </div>

      {isOwner && (
        <ShowResultsSheet
          showId={show.id}
          layers={layers}
          open={results !== null}
          focus={results}
          onClose={() => setResults(null)}
        />
      )}

      {/* ── The gesture surface ──
          Two tap zones became one. Diary's player has had tap, swipe
          between people, swipe down to leave and hold-to-pause since it
          shipped; this had the two zones and no way out but the X. The
          inset keeps the chrome above and below clickable. */}
      {!menuOpen && (
        <div
          className="absolute inset-x-0 z-10"
          style={{ top: 88, bottom: 88, touchAction: "none" }}
          onPointerDown={onPressDown}
          onPointerUp={onPressUp}
          onPointerCancel={onPressCancel}
        />
      )}

      {/* ── Progress bars ── */}
      <div className="pointer-events-none absolute left-0 right-0 top-0 z-20 flex gap-1 px-3 pt-3">
        {Array.from({ length: total }).map((_, i) => (
          <div
            key={i}
            className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/25"
          >
            <div
              className="h-full rounded-full bg-white"
              style={{
                width:
                  i < idx ? "100%" : i === idx ? `${progress * 100}%` : "0%",
                transition: "none",
              }}
            />
          </div>
        ))}
      </div>

      {/* ── Header ── */}
      <div className="pointer-events-none absolute left-0 right-0 top-8 z-20 flex items-center gap-3 px-3 pt-1">
        <Avatar
          name={name}
          hue={hue}
          size={36}
          src={show.profiles?.avatar_url ?? undefined}
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="text-sm font-bold text-white drop-shadow">
            {name}
          </span>
          <span className="truncate text-xs text-white/55">
            {board ? `${board.title} · ${idx + 1} of ${total}` : timeAgo(show.created_at)}
          </span>
        </div>

        {board && (
          <Link
            href={`/showcase/${board.id}/grid`}
            aria-label={`See all of ${board.title}`}
            onClick={(e) => e.stopPropagation()}
            className="pointer-events-auto flex h-8 w-8 items-center justify-center rounded-[11px] bg-black/30 text-white backdrop-blur-sm"
          >
            <LayoutGrid size={18} />
          </Link>
        )}

        {/* Was owner-only, so someone watching a stranger's Show had no menu
            at all and no way to report it. A Show is ephemeral, which makes
            it the easiest thing here to misuse and the hardest to moderate
            after the fact — it should not have been the one surface with no
            way to raise a hand. */}
        {!hideMenu && (
          <button
            type="button"
            aria-label={isOwner ? "Show options" : "Report or block"}
            onClick={(e) => {
              e.stopPropagation();
              setPaused(true);
              if (isOwner) setMenuOpen(true);
              else setViewerMenuOpen(true);
            }}
            className="pointer-events-auto flex h-8 w-8 items-center justify-center text-white"
          >
            <MoreHorizontal size={22} />
          </button>
        )}

        <button
          type="button"
          aria-label="Close"
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          className="pointer-events-auto flex h-8 w-8 items-center justify-center text-white"
        >
          <X size={22} />
        </button>
      </div>

      {/* ── Nav arrows ── */}
      {idx > 0 && !menuOpen && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onPrev();
          }}
          aria-label="Previous Show"
          className="pointer-events-auto absolute left-2 top-1/2 z-20 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/40 text-white backdrop-blur-sm"
        >
          <ChevronLeft size={22} />
        </button>
      )}
      {idx < total - 1 && !menuOpen && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onNext();
          }}
          aria-label="Next Show"
          className="pointer-events-auto absolute right-2 top-1/2 z-20 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/40 text-white backdrop-blur-sm"
        >
          <ChevronRight size={22} />
        </button>
      )}

      {/* ── Hypefy Post Embed Card ── */}
      {show.linked_post_id && !menuOpen && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            openLinkedPost();
          }}
          className="pointer-events-auto absolute inset-x-6 z-30 overflow-hidden rounded-2xl border border-white/[0.12] bg-black/50 shadow-2xl backdrop-blur-2xl transition-transform active:scale-[0.97]"
          style={{ top: "17%", maxHeight: "60%" }}
        >
          {linkedPost ? (
            <>
              {/* Author row */}
              <div className="flex items-center gap-2.5 px-3.5 py-3">
                <Avatar
                  name={postAuthorName}
                  hue={postAuthorHue}
                  size={26}
                  src={linkedPost.profiles?.avatar_url ?? undefined}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-bold leading-tight text-white">
                    {postAuthorName}
                  </p>
                  {linkedPost.profiles?.username && (
                    <p className="truncate text-[10px] text-white/45">
                      @{linkedPost.profiles.username}
                    </p>
                  )}
                </div>
                {/* Hypefy badge */}
                <span className="shrink-0 rounded-full border border-white/15 px-2 py-0.5 text-[9px] font-bold uppercase tracking-widest text-white/50">
                  Hypefy
                </span>
              </div>

              {/* Divider */}
              <div className="h-px bg-white/[0.08]" />

              {/* Post image OR text preview */}
              {hasEmbedImage ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={embedImage!}
                  alt="Post"
                  className="w-full object-cover"
                  style={{ maxHeight: "52vw" }}
                />
              ) : (
                <div className="flex min-h-[80px] items-center justify-center bg-white/[0.04] px-4 py-5">
                  {linkedPost.caption ? (
                    <p className="line-clamp-4 text-center text-sm leading-snug text-white/75">
                      {linkedPost.caption}
                    </p>
                  ) : (
                    <FileText size={28} className="text-white/20" />
                  )}
                </div>
              )}

              {/* Caption snippet (only when image is shown) */}
              {hasEmbedImage && linkedPost.caption && (
                <>
                  <div className="h-px bg-white/[0.08]" />
                  <p className="line-clamp-2 px-3.5 py-2.5 text-[12px] leading-snug text-white/70">
                    {linkedPost.caption}
                  </p>
                </>
              )}

              {/* Footer CTA */}
              <div className="flex items-center justify-between border-t border-white/[0.08] px-3.5 py-2.5">
                <span className="text-[11px] font-semibold text-white/40">
                  Tap to view post
                </span>
                <ExternalLink size={13} className="text-white/40" />
              </div>
            </>
          ) : (
            /* Post deleted / not loaded */
            <div className="flex items-center justify-center gap-2 px-4 py-6">
              <FileText size={18} className="text-white/30" />
              <span className="text-sm text-white/40">
                Post no longer available
              </span>
            </div>
          )}
        </button>
      )}

      {/* ── Song pill ── */}
      {songLabel && !menuOpen && (
        <div
          className="pointer-events-none absolute right-4 z-20 flex max-w-[60%] items-center gap-2 rounded-pill bg-black/50 py-1 pl-1 pr-3 backdrop-blur-sm"
          style={{ bottom: show.caption ? 128 : 96 }}
        >
          {songLabel.artwork ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={songLabel.artwork}
              alt=""
              className={`h-6 w-6 shrink-0 rounded-full object-cover ${
                paused ? "" : "animate-[spin_4s_linear_infinite]"
              }`}
            />
          ) : (
            <span className="flex h-6 w-6 shrink-0 items-center justify-center text-white/80">
              ♪
            </span>
          )}
          <p className="min-w-0 truncate text-[11px] font-semibold text-white/90">
            {songLabel.title}
            {songLabel.artist && (
              <span className="font-normal text-white/55">
                {" "}
                · {songLabel.artist}
              </span>
            )}
          </p>
        </div>
      )}

      {/* ── Caption ── */}
      {show.caption && !menuOpen && (
        <div
          className="pointer-events-none absolute inset-x-4 z-20"
          style={{ bottom: 96 }}
        >
          <p className="text-sm text-white/90 drop-shadow">{show.caption}</p>
        </div>
      )}

      {/* ── Owner view count → opens the viewers list ── */}
      {isOwner && viewCount !== null && !menuOpen && (
        <div
          className="absolute left-4 z-20 flex items-center gap-1.5"
          style={{ bottom: show.caption ? 128 : 96 }}
        >
          <button
            type="button"
            aria-label="See who viewed"
            onClick={(e) => {
              e.stopPropagation();
              setViewersOpen(true);
            }}
            className="pointer-events-auto flex items-center gap-1.5 rounded-full bg-black/50 px-2.5 py-1 backdrop-blur-sm transition-transform active:scale-95"
          >
            <Eye size={13} className="text-white/80" />
            <span className="text-xs font-semibold text-white/90">
              {viewCount} {viewCount === 1 ? "view" : "views"}
            </span>
          </button>
        </div>
      )}

      {isOwner && (
        <ShowViewersSheet
          open={viewersOpen}
          onClose={() => setViewersOpen(false)}
          showId={show.id}
          ownerId={show.user_id}
        />
      )}

      {/* ── Hold strip (Showcase only) ── */}
      {board && stripOpen && (
        <div className="absolute inset-0 z-30" data-testid="showcase-strip">
          <button
            type="button"
            aria-label="Close and keep playing"
            className="absolute inset-0 bg-black/30"
            onClick={(e) => {
              e.stopPropagation();
              setStripOpen(false);
            }}
          />
          <div className="no-scrollbar absolute inset-x-0 bottom-0 flex gap-2 overflow-x-auto px-3 pb-8 pt-3">
            {board.thumbs.map((t, i) => (
              <button
                key={i}
                type="button"
                aria-label={`Play ${i + 1} of ${total}`}
                aria-current={i === idx ? "true" : undefined}
                onClick={(e) => {
                  e.stopPropagation();
                  setStripOpen(false);
                  if (i !== idx) onJump(i);
                }}
                className={`relative aspect-[3/4] w-14 shrink-0 overflow-hidden rounded-[12px] bg-white/10 ${
                  i === idx ? "ring-2 ring-white" : "opacity-80"
                }`}
              >
                {t.isVideo ? (
                  <video
                    poster={BLANK_POSTER}
                    src={`${t.src}#t=0.1`}
                    muted
                    playsInline
                    preload="metadata"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={t.src} alt="" loading="lazy" className="h-full w-full object-cover" />
                )}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ── Reply + Hype bar (viewers only) ── */}
      {!menuOpen && !stripOpen && !isOwner && show.reactable !== false && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/70 to-transparent px-3 pb-6 pt-12">
          {/* Sent / error feedback */}
          {replyStatus !== "idle" && (
            <div className="pointer-events-none mb-2 flex justify-center">
              <span
                className={`rounded-full px-3 py-1 text-xs font-semibold backdrop-blur-sm ${
                  replyStatus === "sent"
                    ? "bg-accent/90 text-accent-ink"
                    : "bg-black/60 text-white"
                }`}
              >
                {replyStatus === "sent"
                  ? "Reply sent ⚡"
                  : replyError ?? "Couldn't send reply"}
              </span>
            </div>
          )}
          <div className="pointer-events-auto flex items-center gap-3">
            <input
              value={reply}
              onChange={(e) => setReply(e.target.value)}
              onClick={(e) => {
                e.stopPropagation();
                setPaused(true);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  sendReply();
                }
              }}
              onBlur={() => setPaused(false)}
              placeholder={`Reply to ${name}…`}
              disabled={sendingReply}
              className="h-11 flex-1 rounded-pill border border-white/25 bg-white/10 px-4 text-sm text-white outline-none backdrop-blur-sm placeholder:text-white/45 disabled:opacity-60 focus:ring-1 focus:ring-white/30"
            />
            <button
              type="button"
              aria-label="Hype this Show"
              disabled={hypePending}
              onClick={(e) => {
                e.stopPropagation();
                toggleShowHype();
              }}
              className="relative flex flex-col items-center gap-0.5 transition-transform active:scale-90 disabled:opacity-60"
            >
              {hypeBurst && <HypeParticles size={11} />}
              <HypeIcon
                size={28}
                className={`transition-colors ${hypeBurst ? "animate-hype-burst" : ""} ${
                  hyped ? "text-hype" : "text-white"
                }`}
                fill={hyped ? "currentColor" : "none"}
              />
              {hypeCount > 0 && (
                <span className="text-[11px] font-semibold tabular-nums text-white">
                  {hypeCount}
                </span>
              )}
            </button>
            <button
              type="button"
              aria-label="Send reply"
              disabled={!reply.trim() || sendingReply}
              onClick={(e) => {
                e.stopPropagation();
                sendReply();
              }}
              className="flex h-11 w-11 items-center justify-center rounded-[14px] bg-accent text-accent-ink transition-transform active:scale-90 disabled:opacity-40"
            >
              {sendingReply ? (
                <Loader2 size={18} className="animate-spin" />
              ) : (
                <SendIcon size={18} weight="fill" />
              )}
            </button>
          </div>
        </div>
      )}

      {/* ── Viewer actions: report the Show, or block whoever posted it ── */}
      {viewerMenuOpen && (
        <>
          <div
            className="absolute inset-0 z-40"
            onClick={() => {
              setViewerMenuOpen(false);
              setPaused(false);
            }}
          />
          <div className="absolute inset-x-4 bottom-8 z-50 overflow-hidden rounded-2xl bg-elevated/95 ring-1 ring-border backdrop-blur-xl">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setViewerMenuOpen(false);
                setReportOpen(true);
              }}
              className="flex w-full items-center gap-3 px-5 py-4 text-left transition-colors hover:bg-white/5"
            >
              <Flag size={20} className="text-foreground" />
              <div>
                <p className="text-sm font-semibold">Report Show</p>
                <p className="text-xs text-muted">
                  Tell us what&rsquo;s wrong with this
                </p>
              </div>
            </button>

            <div className="mx-4 h-px bg-border" />

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setViewerMenuOpen(false);
                setConfirmBlock(true);
              }}
              className="flex w-full items-center gap-3 px-5 py-4 text-left text-danger transition-colors hover:bg-danger/10"
            >
              <Ban size={20} />
              <div>
                <p className="text-sm font-semibold">Block {name}</p>
                <p className="text-xs opacity-70">You stop seeing each other</p>
              </div>
            </button>

            <div className="mx-4 h-px bg-border" />

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setViewerMenuOpen(false);
                setPaused(false);
              }}
              className="flex w-full items-center justify-center px-5 py-4 text-sm font-semibold text-muted transition-colors hover:bg-white/5"
            >
              Cancel
            </button>
          </div>
        </>
      )}

      <ConfirmDialog
        open={confirmBlock}
        onClose={() => {
          setConfirmBlock(false);
          setPaused(false);
        }}
        onConfirm={blockAuthor}
        icon={Ban}
        title={`Block ${name}`}
        body="Their Shows and posts disappear from your feeds, and yours from theirs. They aren't told."
        confirmLabel="Block"
      />

      {currentUserId && reportOpen && (
        <ReportSheet
          open
          onClose={() => {
            setReportOpen(false);
            setPaused(false);
          }}
          targetType="show"
          targetId={show.id}
          currentUserId={currentUserId}
        />
      )}

      {/* ── Owner actions menu ── */}
      {menuOpen && (
        <>
          <div
            className="absolute inset-0 z-40"
            onClick={() => {
              setMenuOpen(false);
              setPaused(false);
            }}
          />
          <div className="absolute inset-x-4 bottom-8 z-50 overflow-hidden rounded-2xl bg-elevated/95 backdrop-blur-xl ring-1 ring-border">
            {/* Showcase toggle */}
            <button
              type="button"
              disabled={actionPending !== null}
              onClick={toggleShowcase}
              className="flex w-full items-center gap-3 px-5 py-4 text-left transition-colors hover:bg-white/5 disabled:opacity-50"
            >
              {actionPending === "showcase" ? (
                <Loader2 size={20} className="animate-spin text-accent" />
              ) : isShowcase ? (
                <BookmarkCheck size={20} className="text-accent" />
              ) : (
                <Bookmark size={20} className="text-foreground" />
              )}
              <div>
                <p className="text-sm font-semibold">
                  {isShowcase ? "Remove from Showcase" : "Add to Showcase"}
                </p>
                <p className="text-xs text-muted">
                  {isShowcase
                    ? "Remove from your profile highlights"
                    : "Pin permanently to your profile"}
                </p>
              </div>
            </button>

            <div className="mx-4 h-px bg-border" />

            {/* Delete */}
            <button
              type="button"
              disabled={actionPending !== null}
              onClick={deleteShow}
              className="flex w-full items-center gap-3 px-5 py-4 text-left text-danger transition-colors hover:bg-danger/10 disabled:opacity-50"
            >
              <Trash2 size={20} />
              <div>
                <p className="text-sm font-semibold">Delete Show</p>
                <p className="text-xs opacity-70">
                  You get 5 seconds to undo
                </p>
              </div>
            </button>

            <div className="mx-4 h-px bg-border" />

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setPaused(false);
              }}
              className="flex w-full items-center justify-center px-5 py-4 text-sm font-semibold text-muted transition-colors hover:bg-white/5"
            >
              Cancel
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** A joined profile's username, whichever shape the join came back in. */
function authorOf(raw: unknown): string | null {
  const p = Array.isArray(raw) ? raw[0] : raw;
  return p && typeof p === "object" && typeof (p as { username?: unknown }).username === "string"
    ? (p as { username: string }).username
    : null;
}

/** Somebody's Spotlight page from get_notes, as an embed shows it, or undefined when it has ended. */
function spotlightOf(rows: unknown, ownerId: string): EmbedState | undefined {
  if (!Array.isArray(rows)) return undefined;
  const note = rows.find((r) => r && typeof r === "object" && (r as { user_id?: unknown }).user_id === ownerId) as
    | { text?: string; color?: string | null; username?: string | null; image_url?: string | null; avatar_hue?: number | null }
    | undefined;
  if (!note) return undefined;
  return {
    thumb: note.image_url ?? null,
    caption: note.text ?? null,
    // The page's own background, as Spotlight draws it.
    color: diaryTheme(note.color, note.avatar_hue ?? 280).background,
    author: note.username ?? null,
  };
}
