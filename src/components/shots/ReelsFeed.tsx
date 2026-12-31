"use client";

import { shotSound } from "@hypefy/core/shot-playback";
import { LinkChip } from "@/components/feed/LinkRow";
import { firstPreviewable } from "@/lib/link-preview";
import { setClipVolume } from "@/lib/clip-volume";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bookmark, Check, Volume2, VolumeX, Play, Pause, ChevronLeft, ChevronUp, ChevronDown, Trash2, BookmarkCheck, Loader2, Flag, Ban, Link2, Send, UserMinus, EyeOff, Pencil, Archive, MessageCircle, MessageCircleOff } from "lucide-react";
import { ShareIcon } from "@/components/ui/ShareIcon";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { setArchived, setCommentsOff } from "@/lib/post-controls";
import { WATCH_MS, recordWatch } from "@/lib/watched";
import { nextReelPage, reelFrom, reelPageAfter, type ShotsSource } from "@/lib/shot-queue";
import { loadReelExclusions } from "@hypefy/core/reel-people";
import {
  advanceWatch,
  completionOf,
  startWatch,
  worthRecording,
  type WatchSession,
} from "@/lib/watch-session";
import { RehypeIcon } from "@/components/ui/RehypeIcon";
import { isRehyped, setRehype, type DeckPerson } from "@/lib/rehype";
import { useRehypeDeck } from "@/lib/use-rehype-deck";
import { RehypeDeck } from "@/components/feed/RehypeDeck";
import { RehypeReplySheet } from "@/components/feed/RehypeReplySheet";
import { createClient } from "@/lib/supabase/client";
import { Avatar } from "@/components/ui/Avatar";
import { CommentsSheet } from "@/components/feed/CommentsSheet";
import { createWheelPager } from "@/lib/wheel-page";
import { ShareSheet } from "@/components/feed/ShareSheet";
import { ShareButton } from "@/components/feed/QuickShare";
import { HypeParticles } from "@/components/feed/HypeParticles";
import { HypeBreak } from "@/components/feed/HypeBreak";
import { GhostRise, useGhostRise } from "@/components/ghost/GhostRise";
import { hypersToDeck } from "@/lib/hype-proof";
import { mergeDecks } from "@/lib/rehype";
import { playbackWindow } from "@/lib/shot-trim";
import { overlayCount } from "@/lib/overlay-stack";
import { HypedBySheet } from "@/components/hype/HypedBySheet";
import { fetchHypeProof, type HypeProof } from "@/lib/hype-proof";
import { formatCount } from "@/lib/format";
import { ShotLine } from "@/components/shots/ShotLine";
import { SHADE } from "@hypefy/core/shot-look";
import { readFollow, type FollowState } from "@hypefy/core/follow";
import { FollowButton } from "@/components/profile/FollowButton";
import { useShotTone } from "@/lib/shot-tone";
import { haptics } from "@/lib/haptics";
import { useToast } from "@/components/ui/ToastProvider";
import { hypeResult } from "@/lib/supabase/typed";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ReportSheet } from "@/components/ui/ReportSheet";
import { scheduleUndoable } from "@/lib/undoable";
import { lockAxis } from "@/components/layout/SwipeNav";
import { safeBack } from "@/lib/safe-back";
import { spliceFeed, SHOT_AD_OPTS } from "@/lib/feed-mix";
import { noteAdShown } from "@/lib/ads";
import { useAdFill, useAdSlots } from "@/components/feed/useAdSlots";
import { ShotAdCard } from "@/components/shots/ShotAdCard";
import { useSaveMenus } from "@/components/saved/SaveMenus";
import { sendAndForget } from "@hypefy/core/send-and-forget";

/**
 * How far down the screen the comments sheet’s top edge currently is.
 *
 * The sheet writes it on every frame of its drag, so the video follows a
 * finger rather than snapping between a big state and a small one. It is
 * unset while the sheet is closed, which is why every use of it falls back to
 * 100% — that is simply "the whole screen", the way a Shot normally is.
 */
/**
 * How many slides either side of the active one stay mounted.
 *
 * Every slide used to be rendered, and each carries a <video> with a
 * committed `src`. Swiping forty Shots therefore left forty live
 * decoders on the page: Android's WebView allows roughly six to sixteen
 * and does not degrade gracefully past that — it stops decoding, then
 * the system kills it. Desktop only janks, which is why this read as
 * "freezes after a few interactions" rather than "slow from the start".
 *
 * Two either side keeps the next and previous swipe instant and caps
 * the page at five videos. How much of each is fetched is a separate
 * question, answered by reelPreload in src/lib/reel-preload.ts.
 */
const SLIDE_WINDOW = 2;

const SHEET_TOP = "--shot-sheet-top";

/** How thick the playback bar is, and so how far above the sheet it sits. */
const PROGRESS_H = 3;

/**
 * How tall the video is while the comments are up.
 *
 * It follows the sheet down, but it will not follow it up past half. The
 * sheet rests at half the screen and can be pulled to the top; letting the
 * video shrink all the way with it would leave a stamp-sized Shot nobody can
 * watch. Past half the sheet simply covers it instead, which is the right
 * trade — someone dragging the comments up is reading, not watching.
 *
 * 50dvh is the sheet's own resting height (BottomSheet: rest = 0.5), so the
 * floor is exactly where the sheet starts.
 */
const VIDEO_H = `max(var(${SHEET_TOP}, 100dvh), 50dvh)`;

/**
 * And how wide: a 9:16 box of that height.
 *
 * Stated rather than left to aspect-ratio, because knowing the width is what
 * lets the box be centred in CSS instead of with a transform. See shotStage.
 */
const VIDEO_W = `calc(${VIDEO_H} * 9 / 16)`;

/**
 * The clip's box with no comments up: 9:16 from the top of the stage, or the
 * whole stage when it is shorter than that (core clipHeight is the phone's).
 */
const CLIP_BOX = "inset-x-0 aspect-[9/16] h-auto max-h-full w-full";

/** The count under a button, and what lifts a button off the picture. */
const RAIL_COUNT = "text-[13px] font-bold leading-[15px] tabular-nums [text-shadow:0_0_2px_rgba(0,0,0,0.8),0_1px_4px_rgba(0,0,0,0.7)]";
const ICON_SHADOW = "drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]";

/**
 * Where the video sits, and what of it moves.
 *
 * The centring used to live in the same transform as the pinch — and that
 * transform has a transition on it, for the pinch to glide back under. So
 * opening the comments ANIMATED the centring: the Shot slid in from the right
 * every single time, which is the little slide this fixes. The width above is
 * known, so the left edge is arithmetic, and the transform is left to the one
 * thing that should actually move.
 */
export function shotStage(
  commentsOpen: boolean,
  pinchScale: number,
): { height?: string; width?: string; left?: string; transform?: string } {
  const transform = pinchScale === 1 ? undefined : `scale(${pinchScale})`;
  if (!commentsOpen) return { transform };
  // Half the stage's width back from the middle of the screen.
  return { height: VIDEO_H, width: VIDEO_W, left: `calc(50% - ${VIDEO_H} * 9 / 32)`, transform };
}
import { useLongPress } from "@/lib/useLongPress";
import { BLANK_POSTER } from "@/lib/blank-poster";
import { CommentIcon } from "@/components/ui/CommentIcon";
import { claimPreview, originalTrackFor, parseTrack } from "@/lib/music";
import { SoundBox } from "@/components/music/SoundBox";
import { useWideShots } from "@/lib/wide-shots";
import { MoreGroup, MoreRow, MoreSwitch, ShotSoundMenu } from "@/components/shots/ShotSoundMenu";
import { saveSound, soundSaveState, unsaveSound } from "@/lib/sound-shelf";
import { ShotsEndCard, type NewCheck } from "@/components/shots/ShotsEndCard";
import { cardBefore, chapterBreak, reelEnds, forgetSeenAtOpen, markShotSeen, orderReel, seenAtOpen, SEEN_AFTER_MS, THIN_REEL } from "@/lib/shots-seen";
import { hideContent, isQuieted, muteUser, NO_EXCLUSIONS, QUIET_COPY, unhideContent, unmuteUser, type FeedExclusions } from "@/lib/feed-quiet";
import { activeAfterDrop, dismissShot, shotAfter, slideOf, withoutDismissed } from "@/lib/shot-dismiss";
import { HypeIcon } from "@/components/ui/HypeIcon";
import { shotShows, type ShotSettingsColumns } from "@/lib/shot-settings";
import { reelPreload } from "@/lib/reel-preload";
import { rememberHere, resumeHere } from "@/lib/came-back";
import { releaseMedia } from "@/lib/media-release-client";
import { ShotLayers } from "@/components/shots/ShotLayers";
import { clampPinch, PINCH_MAX, PINCH_MIN } from "@hypefy/core/pinch";

export { clampPinch, PINCH_MAX, PINCH_MIN };

type ReelProfile = {
  display_name: string | null;
  avatar_hue: number | null;
  username: string | null;
  avatar_url: string | null;
} | null;

export type Reel = {
  id: string;
  user_id: string;
  media_url: string;
  /** Length of the uploaded file. Null on Shots posted before it was kept. */
  duration_secs?: number | null;
  /** The part of the file that plays. Null on either side means no bound
   *  there — the file is never cut, only the window is stored. */
  trim_start?: number | null;
  trim_end?: number | null;
  /** First frame, captured at upload. Used as the video's poster so a reel
   *  shows itself while it loads instead of an empty black rectangle. Null on
   *  Shots uploaded before posters existed — see primeFrame below. */
  poster_url: string | null;
  caption: string | null;
  created_at: string;
  hype_count?: number;
  comment_count?: number;
  repost_count?: number;
  /** The song this Shot was made with, as saved by the composer. */
  track?: unknown;
  /** Words and emoji over the clip (0228), read through shotLayers. */
  layers?: unknown;
  /** How loud the clip plays under its song (0228), read through shotSound. */
  clip_volume?: unknown;
  /** More settings (0231), read through shotShows. */
  hide_hype_count?: boolean | null;
  hide_share_count?: boolean | null;
  share_count?: number | null;
  allow_rehype?: boolean | null;
  profiles: ReelProfile;
  /** Set when a Shot reached the feed through someone's rehype: who, by id.
   *  Recorded as the link when you rehype it; the deck shows the faces. */
  _rehypedById?: string | null;
  /** In the reel for a reason other than its date, so pages do not start from it: see reelFrom. */
  _placed?: boolean;
};

/** A row as the feed holds it: PostgREST may hand the profile back as a list. */
const oneProfile = (s: Reel): Reel => ({
  ...s,
  profiles: Array.isArray(s.profiles) ? ((s.profiles[0] as ReelProfile) ?? null) : s.profiles,
});

const MORE_SHOT_COLS =
  "id, user_id, media_url, poster_url, caption, created_at, hype_count, comment_count, repost_count, share_count, duration_secs, trim_start, trim_end, track, layers, clip_volume, hide_hype_count, hide_share_count, allow_rehype, profiles!shots_user_id_fkey(display_name, avatar_hue, username, avatar_url)";

const noSubscribe = () => () => {};
const noSeen = () => null;

/**
 * Shots = Reels. Full-screen vertical autoplay feed.
 * Uses JS-controlled swipe so each gesture advances exactly ONE reel —
 * native scroll momentum cannot skip multiple shots.
 */
/**
 * What a released swipe on the reel does. Only a vertical gesture counts: a
 * sideways one is the tab swipe's, and reading the downward dip of a sideways
 * thumb as "pull down to leave Shots" is what sent a swipe towards Profile
 * back to Messages instead.
 */
export function reelSwipeOutcome(g: {
  axis: null | "x" | "y";
  dy: number;
  height: number;
  elapsed: number;
  first: boolean;
}): "next" | "prev" | "leave" | "stay" {
  if (g.axis !== "y") return "stay";
  const velocity = Math.abs(g.dy) / Math.max(1, g.elapsed); // px per ms
  // Distance OR speed. Distance alone ignored quick flicks, which are the
  // most common way people move through a reels feed; a fast 30px flick
  // read as a tap and did nothing.
  const committed = Math.abs(g.dy) > g.height * 0.18 || velocity > 0.45;
  if (!committed) return "stay"; // springs back via the transition
  if (g.dy < 0) return "next";
  return g.first ? "leave" : "prev";
}

const NO_SHOTS: { slot: number }[] = [];
const NO_RESERVED: number[] = [];

export function ReelsFeed({
  reels: initialReels,
  currentUserId,
  adCountry = null,
  adPersonalised = false,
  remember = false,
  watchedIds = null,
  authorId = null,
}: {
  reels: Reel[];
  currentUserId: string | null;
  /** The reader's country, resolved on the server. Null means unknown. */
  adCountry?: string | null;
  /** Confirmed 18+, from the server. Null date of birth is a no. */
  adPersonalised?: boolean;
  /**
   * The Shots tab: remember what has been watched, put what is new first,
   * and end with a card instead of a wall. Off for a Shot opened from a
   * link, which has to open on that Shot.
   */
  remember?: boolean;
  /**
   * The Shots this account has watched (shot_views), read by the page. Null
   * when signed out or unreadable: the device's own list is used instead.
   */
  watchedIds?: readonly string[] | null;
  /**
   * Opened from this person's profile: every page after the first is their
   * Shots too, or the reel would drift into everybody's after one page.
   */
  authorId?: string | null;
}) {
  const router = useRouter();
  const showToast = useToast();
  const supabase = createClient();
  const [reels, setReels] = useState<Reel[]>(initialReels);

  // What had been watched when the reel was opened. Null on the server and
  // for a linked Shot: the order is then exactly as it was given.
  // The account's record when there is one, not this device's list; see
  // seenAtOpen. Read once per visit, like the list was.
  const seenFromAccount = useCallback(() => seenAtOpen(watchedIds), [watchedIds]);
  const seen = useSyncExternalStore(noSubscribe, remember ? seenFromAccount : noSeen, noSeen);
  useEffect(() => forgetSeenAtOpen, []);
  /** "Watch again" was pressed this many times: each is a new shuffle. */
  const [round, setRound] = useState(0);
  const order = useMemo(
    () => (seen ? orderReel(reels, seen, round) : { items: reels, caughtUpBefore: null }),
    [reels, seen, round],
  );
  const [check, setCheck] = useState<NewCheck>("idle");

  // Ads, spliced in at render. `reels` stays a plain Reel[] so the pagination
  // cursor (the oldest created_at) and the dedupe-by-id keep working on real
  // shots alone; everything that means a POSITION — the active index, the
  // swipe bounds, when to fetch more — works on `items`.
  const fill = useAdFill(adCountry);
  const ads = useAdSlots({
    fill,
    count: reels.length,
    reserved: NO_RESERVED,
    lane: "shots",
    resetKey: initialReels,
    opts: SHOT_AD_OPTS,
  });
  /**
   * Shots taken off this visit's feed by Not interested, and the one to go
   * back to after an Undo. See lib/shot-dismiss.
   */
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
  /**
   * People muted or blocked from this reel. Every Shot of theirs goes at
   * once. The reel keeps its own list of Shots, so asking the server to
   * redraw the page, which is all this did before, changed nothing on screen.
   */
  const [goneAuthors, setGoneAuthors] = useState<ReadonlySet<string>>(() => new Set());
  /*
   * Also where Back lands: leaving for a creator's profile and coming back
   * reopens the Shot you left, not the top of a reel the page has just
   * rebuilt (see lib/came-back). Null on any other arrival.
   */
  const [refocus, setRefocus] = useState<string | null>(() => resumeHere());
  const shown = useMemo(() => withoutDismissed(order.items, dismissed).filter((r) => !goneAuthors.has(r.user_id)), [order.items, dismissed, goneAuthors]);
  const items = useMemo(() => spliceFeed(shown, NO_SHOTS, ads), [shown, ads]);
  /** Where "You're all caught up" goes, after Not interested; see cardBefore. */
  const caughtUpBefore = useMemo(
    () => cardBefore(order.items, shown, order.caughtUpBefore),
    [order.items, shown, order.caughtUpBefore],
  );
  /**
   * A sheet is up over the active reel.
   *
   * The sheets are owned by ReelCard but the swipe lives out here, so the
   * stage had no idea one was open and stayed fully gesture-live underneath
   * it. The sheet's own backdrop covers the stage, but relying on that
   * alone leaves the feed one stray touch — a gesture begun as the sheet
   * opens, a sheet that does not cover edge to edge — from scrolling away
   * behind whatever is being read.
   */
  const [sheetOpen, setSheetOpen] = useState(false);

  // Audible by default; ReelCard falls back to muted if the browser blocks
  // unmuted autoplay (no user gesture yet, e.g. a direct page load).
  const [muted, setMuted] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);

  // Only the active card reports, so a card that stops being active can no
  // longer clear the flag it set. Without this the stage could be left
  // permanently unswipeable by a sheet that is no longer on screen.
  useEffect(() => {
    setSheetOpen(false);
  }, [activeIdx]);
  const swipeTouchStartY = useRef(0);
  const swipeTouchStartX = useRef(0);
  /** Which way this touch is going, once it is clear. Sideways belongs to the
   *  tab swipe: the reel must not move, and above all must not read the dip
   *  of a sideways thumb as "pull down to leave Shots". */
  const swipeAxis = useRef<null | "x" | "y">(null);
  /**
   * Live finger offset in px, null when no finger is down. Doubles as the
   * "is dragging" flag, which is what decides whether the transform
   * animates: following a finger must be instant, settling must not.
   *
   * A ref and not state. It used to be state, and `touchmove` fires on
   * every frame of a swipe, so every frame re-rendered the whole feed —
   * five mounted Shots, their rails, their sheets — to move one transform.
   * React could not keep up with a finger, which is the whole of why the
   * swipe did not feel smooth. The finger now writes straight to the track
   * below and a gesture causes no render at all until it is released.
   */
  const drag = useRef<number | null>(null);
  /**
   * The one element that moves. Every slide sits at its own fixed offset
   * inside it, so there is a single transform to write rather than one per
   * mounted Shot, and the drag and the settle are one continuous value on
   * one element rather than a handoff between two.
   */
  const trackRef = useRef<HTMLDivElement>(null);
  /** Where the track sits with slide `idx` on screen and the finger `dy`
   *  from where it started. The same string React renders, so an
   *  imperative write and the next render cannot disagree. */
  const trackAt = (idx: number, dy = 0) =>
    `translate3d(0, calc(${-idx * 100}% + ${dy}px), 0)`;
  const SETTLE = "transform 0.28s cubic-bezier(0.22, 1, 0.36, 1)";
  /** Follow the finger: no transition, and no React in the loop. */
  const trackTo = (dy: number) => {
    const el = trackRef.current;
    if (!el) return;
    el.style.transition = "none";
    el.style.transform = trackAt(activeIdx, dy);
  };
  /**
   * A render that lands mid-swipe would otherwise write the settled
   * position over the finger's and snap the reel out from under it: the
   * offset is in a ref, so React's own style knows nothing about it. Other
   * things still re-render this feed while a finger is down — a page of
   * Shots arriving, a sheet closing, the mute changing — so the live
   * position is put back before the browser paints. No deps: it has to run
   * after every render, and it does nothing at all unless a finger is down.
   */
  useLayoutEffect(() => {
    if (drag.current !== null) trackTo(drag.current);
  });

  /** Let go: hand the element back the animated value. React writes the
   *  same thing on the render that `setActiveIdx` causes, and writes
   *  nothing at all when the swipe was not committed — which is exactly
   *  when this is the only thing that puts the reel back. */
  const trackSettle = (idx: number) => {
    const el = trackRef.current;
    if (!el) return;
    el.style.transition = SETTLE;
    el.style.transform = trackAt(idx);
  };
  const swipeStartedAt = useRef(0);
  const stageRef = useRef<HTMLDivElement>(null);
  const [wheelPager] = useState(createWheelPager);
  const fetchingMore = useRef(false);
  /** Where the next page starts, once one has been read. */
  const pageFrom = useRef<string | null>(null);
  /**
   * Who and what to leave off every page after the first, asked for once.
   * The first page came from the server with them already gone.
   */
  const quiet = useRef<Promise<FeedExclusions> | null>(null);
  const leftOut = () =>
    (quiet.current ??= currentUserId
      ? loadReelExclusions(supabase, authorId).catch(() => {
          // Not kept: the next page asks again.
          quiet.current = null;
          return NO_EXCLUSIONS;
        })
      : Promise.resolve(NO_EXCLUSIONS));
  /**
   * Whether the table is exhausted.
   *
   * Starts false and is only ever set by a page that came back short.
   * It used to start at `initialReels.length < 5`, a guess against a magic
   * 5 with a page size of 10 — so a catalogue of four declared itself
   * finished before asking, and the end card appeared without a single
   * page having been fetched. One cheap query on a small catalogue is
   * worth more than a guess that is wrong in exactly the case that
   * matters.
   */
  const [noMore, setNoMore] = useState(false);

  // Fetch the next batch when the viewer nears the end of the loaded reels
  useEffect(() => {
    if (noMore || fetchingMore.current) return;
    if (activeIdx < items.length - 2) return;
    fetchingMore.current = true;
    // By date, and never from an old Shot that is here for another reason;
    // see reelFrom. After the first page, from where the last one stopped.
    const from = pageFrom.current ?? reelFrom(reels);
    if (!from) {
      fetchingMore.current = false;
      return;
    }
    void (async () => {
      try {
        const quiet = await leftOut();
        // Without removed_at (inside) the second page onwards could serve an
        // author their own removed Shots; without authorId a profile's reel
        // would turn into everybody's here.
        const page = await nextReelPage<Reel>(
          supabase as unknown as ShotsSource,
          MORE_SHOT_COLS,
          from,
          authorId,
          (s) => !isQuieted(s, "shot", quiet) && !goneAuthors.has(s.user_id) && !reels.some((r) => r.id === s.id),
        );
        // A failed page is not the end of the reel: `noMore` stays off, and
        // the next swipe asks again. Reading a failure as an empty page once
        // latched the end card up for the rest of the session. The same fix
        // went into the home feed's tail (FeedList).
        if (page.error) return;
        pageFrom.current = page.from;
        if (page.last) setNoMore(true);
        if (page.rows.length > 0) {
          const fresh = page.rows.map(oneProfile);
          setReels((prev) => [...prev, ...fresh.filter((f) => !prev.some((p) => p.id === f.id))]);
        }
      } catch {
        // The request never completed. The same as a refusal: ask again.
      } finally {
        // Left raised, this blocks every later page.
        fetchingMore.current = false;
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIdx, items.length, noMore]);

  /**
   * What the reel is made of: its Shots and ads, the "you're caught up" card
   * where the new ones give way to the watched ones, and the end card once
   * there is nothing more to fetch. The cards are slides like any other, so
   * every position (the active one, the swipe's bounds) counts them.
   */
  const slides = useMemo(() => {
    // A slide: a Shot or an ad, or one of the two cards.
    const out: ((typeof items)[number] | { kind: "caught-up" } | { kind: "end" })[] = [];
    for (const item of items) {
      if (item.kind === "post" && item.post.id === caughtUpBefore) out.push({ kind: "caught-up" });
      out.push(item);
    }
    if (seen && noMore && items.length > 0) out.push({ kind: "end" });
    return out;
  }, [items, caughtUpBefore, seen, noMore]);

  /** What the card between the two stretches says and shows; see chapterBreak. */
  const chapter = useMemo(
    () => chapterBreak(shown, caughtUpBefore),
    [shown, caughtUpBefore],
  );
  /** And the same two bands for the card after the last Shot; see reelEnds. */
  const ends = useMemo(() => reelEnds(shown), [shown]);

  // Undo put a Shot back: go to it, wherever the feed has got to since.
  // Adjusted during render, so the restored Shot is never drawn one frame
  // in the wrong place.
  if (refocus) {
    const at = slideOf(slides, refocus);
    setRefocus(null);
    if (at >= 0 && at !== activeIdx) setActiveIdx(at);
  }

  /** Not interested: off the feed now. Only ever the Shot on screen. */
  const dropShot = useCallback(
    (id: string) => {
      setDismissed((prev) => new Set(prev).add(id));
      setActiveIdx((i) => activeAfterDrop(i, slides.length));
    },
    [slides.length],
  );
  /** Undo: back in the feed, and on screen. */
  const restoreShot = useCallback((id: string) => {
    setDismissed((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    setRefocus(id);
  }, []);

  /** Muted or blocked: all of theirs off, and on to the next Shot that stays. */
  const dropAuthor = useCallback(
    (userId: string) => {
      const next = shotAfter(slides, activeIdx, (p) => p.user_id === userId);
      setRefocus(next);
      if (!next) setActiveIdx(0);
      setGoneAuthors((prev) => new Set(prev).add(userId));
    },
    [slides, activeIdx],
  );
  /** Undo a mute: theirs back, and the Shot it was pressed on with them. */
  const restoreAuthor = useCallback((userId: string, shotId: string) => {
    setGoneAuthors((prev) => {
      const next = new Set(prev);
      next.delete(userId);
      return next;
    });
    setRefocus(shotId);
  }, []);

  // Nothing left to watch and nothing older to fetch: the one Shot of a
  // linked reel was deleted, or everything here was by someone just blocked.
  const nothingLeft = noMore && slides.length === 0;
  useEffect(() => {
    if (nothingLeft) safeBack(router);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nothingLeft]);

  /*
   * Pages are kept for 30 seconds (staleTimes in next.config), so Home and
   * then back here showed the same person again. Asked for on the way out,
   * not at the time: a refresh under the reel moves its ads about.
   */
  const someoneGone = useRef(false);
  useEffect(() => {
    if (goneAuthors.size > 0) someoneGone.current = true;
  }, [goneAuthors]);
  useEffect(
    () => () => {
      if (someoneGone.current) router.refresh();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // A Shot that has been on screen a moment has been watched.
  const activeShotId = (() => {
    const s = slides[activeIdx];
    return s?.kind === "post" ? s.post.id : null;
  })();
  // And is where Back should bring you if you leave from it.
  useEffect(() => {
    if (activeShotId) rememberHere(activeShotId);
  }, [activeShotId]);
  useEffect(() => {
    if (!remember || !activeShotId) return;
    const t = setTimeout(() => markShotSeen(activeShotId), SEEN_AFTER_MS);
    return () => clearTimeout(t);
  }, [remember, activeShotId]);

  /** From the top again, in a different order. */
  function watchAgain() {
    haptics.select();
    setCheck("idle");
    setRound((r) => r + 1);
    setActiveIdx(0);
  }

  /** Anything posted since this reel was loaded? */
  async function checkForNew() {
    if (check === "checking") return;
    setCheck("checking");
    const newest = reels.reduce((m, r) => (r.created_at > m ? r.created_at : m), "");
    let found: Reel[] | null = null;
    let quietNow = NO_EXCLUSIONS;
    try {
      const [{ data, error }, q] = await Promise.all([
        reelPageAfter(
          supabase as unknown as ShotsSource,
          MORE_SHOT_COLS,
          newest || new Date(0).toISOString(),
          authorId,
        ),
        leftOut(),
      ]);
      quietNow = q;
      if (!error) found = (data ?? []) as Reel[];
    } catch {
      /* The request never completed: said below. */
    }
    if (!found) {
      // Not "Nothing new yet": nobody knows.
      setCheck("idle");
      showToast("Couldn't check for new Shots. Try again.", "error");
      return;
    }
    const fresh = found
      .map(oneProfile)
      .filter((f) => !isQuieted(f, "shot", quietNow) && !goneAuthors.has(f.user_id) && !reels.some((p) => p.id === f.id));
    if (fresh.length === 0) {
      setCheck("none");
      return;
    }
    haptics.success();
    setCheck("idle");
    setReels((prev) => [...fresh, ...prev]);
    // New ones are unwatched, so they sort to the top: start there.
    setActiveIdx(0);
  }

  function onSwipeTouchStart(e: React.TouchEvent) {
    // Holding Share opens a row over the reel; the finger holding it is on
    // this strip, and without this the reel slides away under the faces.
    if (sheetOpen || overlayCount() > 0) return;
    // Two fingers is a pinch on the reel. The reel tells us via onSheetChange,
    // but that is a state update and this handler runs in the same event that
    // triggered it — so the flag is still false here. Count the fingers.
    if (e.touches.length !== 1) return;
    swipeTouchStartY.current = e.touches[0].clientY;
    swipeTouchStartX.current = e.touches[0].clientX;
    swipeAxis.current = null;
    swipeStartedAt.current = Date.now();
    drag.current = 0;
  }

  /**
   * Follow the finger.
   *
   * Without this the screen sat frozen through the whole gesture and only
   * jumped on release, which is what made swiping feel unresponsive — you got
   * no indication a swipe was even being registered.
   */
  function onSwipeTouchMove(e: React.TouchEvent) {
    if (sheetOpen || drag.current === null) return;
    // Opened mid-swipe: put the reel back rather than carrying on under it.
    if (overlayCount() > 0) {
      drag.current = null;
      trackSettle(activeIdx);
      return;
    }
    // A second finger landing mid-swipe turns the gesture into a pinch.
    // Abandon the drag rather than letting the reel slide while it scales.
    if (e.touches.length !== 1) {
      drag.current = null;
      trackSettle(activeIdx);
      return;
    }
    let dy = e.touches[0].clientY - swipeTouchStartY.current;
    if (swipeAxis.current === null) {
      swipeAxis.current = lockAxis(e.touches[0].clientX - swipeTouchStartX.current, dy);
      if (swipeAxis.current === null) return;
    }
    if (swipeAxis.current === "x") {
      drag.current = null;
      trackSettle(activeIdx);
      return;
    }

    // Resist at the ends so pulling past the last reel feels like a boundary
    // rather than a broken screen. Downward at index 0 stays free, because
    // that gesture exits Shots and should not fight the user.
    const atEnd = activeIdx === slides.length - 1 && dy < 0;
    if (atEnd) dy *= 0.3;

    drag.current = dy;
    trackTo(dy);
  }

  /**
   * Move one reel, without a finger.
   *
   * Paging the reel was a vertical swipe and nothing else, so a keyboard, a
   * switch device or a screen reader could reach the first Shot and then
   * stop — the rest of the feed did not exist for them. This is what the
   * arrow keys and the two buttons below both call; the swipe keeps its own
   * path because it also has to decide between next, previous and leaving.
   */
  function step(delta: 1 | -1) {
    if (sheetOpen) return;
    if (delta === 1) {
      // On the end card, asking for more is what "next" means.
      if (activeIdx === slides.length - 1) {
        if (slides[activeIdx]?.kind === "end") void checkForNew();
        return;
      }
      setActiveIdx((i) => i + 1);
      return;
    }
    if (activeIdx > 0) setActiveIdx((i) => i - 1);
  }

  function onStageKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown" || e.key === "PageDown") {
      e.preventDefault();
      step(1);
    } else if (e.key === "ArrowUp" || e.key === "PageUp") {
      e.preventDefault();
      step(-1);
    }
  }

  /** A mouse has no swipe: the wheel turns the reel (lib/wheel-page). */
  function onStageWheel(e: React.WheelEvent) {
    if (sheetOpen || overlayCount() > 0) return;
    const way = wheelPager(e, e.timeStamp);
    if (way) step(way);
  }

  function onSwipeTouchEnd() {
    if (sheetOpen) return;
    const dy = drag.current ?? 0;
    drag.current = null;
    const outcome = reelSwipeOutcome({
      axis: swipeAxis.current,
      dy,
      height: stageRef.current?.clientHeight ?? 1,
      elapsed: Date.now() - swipeStartedAt.current,
      first: activeIdx === 0,
    });
    // Where the track is going, animated from wherever the finger left it.
    // Settled first and in the same tick as the state change, so the two
    // cannot describe different positions for a frame.
    if (outcome === "next") {
      // Pulled up on the end card: that is asking whether there is more.
      if (activeIdx === slides.length - 1 && slides[activeIdx]?.kind === "end") void checkForNew();
      const to = Math.min(activeIdx + 1, slides.length - 1);
      trackSettle(to);
      setActiveIdx(to);
    } else if (outcome === "prev") {
      trackSettle(activeIdx - 1);
      setActiveIdx(activeIdx - 1);
    } else if (outcome === "leave") {
      // Pulling down on the first reel leaves Shots.
      trackSettle(activeIdx);
      safeBack(router);
    } else {
      // Not committed: nothing changes, so this is the only thing that puts
      // the reel back where it was.
      trackSettle(activeIdx);
    }
  }

  return (
    <div
      ref={stageRef}
      // Desktop (lg): the page's own background, not a black box, and the
      // sides are NOT clipped — the caption sits left of the clip and can
      // reach past the column's edge (overflow-y still clips the slides
      // above and below). See ReelCard's section for the rest of the shape.
      className="fixed inset-x-0 top-0 bottom-[var(--nav-edge)] z-10 mx-auto app-column touch-none overflow-hidden bg-black lg:overflow-x-visible lg:overflow-y-clip lg:bg-background"
      onTouchStart={onSwipeTouchStart}
      onTouchMove={onSwipeTouchMove}
      onTouchEnd={onSwipeTouchEnd}
      onTouchCancel={() => {
        drag.current = null;
        trackSettle(activeIdx);
      }}
      onKeyDown={onStageKeyDown}
      onWheel={onStageWheel}
      tabIndex={0}
      role="region"
      aria-roledescription="carousel"
      aria-label="Shots"
      // The outline would sit over the video on every tap; the two buttons
      // below are what a keyboard lands on and they show their own.
      style={{ outline: "none" }}
    >
      {/* Paging without a finger. Invisible until focused, so the reel looks
          untouched, but they are in the tab order and a screen reader reads
          them — arrow keys do the same once the stage has focus. */}
      <div className="absolute left-1/2 top-2 z-30 -translate-x-1/2">
        <button
          type="button"
          onClick={() => step(-1)}
          disabled={activeIdx === 0}
          className="sr-only focus:not-sr-only focus:rounded-full focus:bg-black/85 focus:px-3 focus:py-1.5 focus:text-xs focus:font-bold focus:text-white focus:outline focus:outline-2 focus:outline-accent"
        >
          Previous Shot
        </button>
        <button
          type="button"
          onClick={() => step(1)}
          className="sr-only focus:not-sr-only focus:ml-2 focus:rounded-full focus:bg-black/85 focus:px-3 focus:py-1.5 focus:text-xs focus:font-bold focus:text-white focus:outline focus:outline-2 focus:outline-accent"
        >
          Next Shot
        </button>
      </div>

      {/* Up and down for a mouse, on the desktop only: there is no swipe,
          and the arrow keys above work only once the stage has focus. */}
      <div data-shot-arrows className="absolute left-[calc(100%+16px)] top-1/2 z-30 hidden -translate-y-1/2 flex-col gap-3 lg:flex">
        <button
          type="button"
          aria-label="Previous Shot"
          onClick={() => step(-1)}
          disabled={activeIdx === 0}
          className="flex h-10 w-10 items-center justify-center rounded-[13px] text-muted transition-colors hover:bg-elevated hover:text-foreground disabled:opacity-30"
        >
          <ChevronUp size={24} />
        </button>
        <button
          type="button"
          aria-label="Next Shot"
          onClick={() => step(1)}
          className="flex h-10 w-10 items-center justify-center rounded-[13px] text-muted transition-colors hover:bg-elevated hover:text-foreground"
        >
          <ChevronDown size={24} />
        </button>
      </div>

      {/* The track. One element carries the whole position of the feed —
          the finger writes to it directly, and the settle after a release
          is the same transform animating on the same element. Every reel
          used to carry `i - activeIdx` plus the live drag in its own
          transform, which meant five style objects rebuilt by React on
          every frame of a swipe. */}
      <div
        ref={trackRef}
        className="absolute inset-0 will-change-transform"
        style={{ transform: trackAt(activeIdx), transition: SETTLE }}
      >
      {slides.map((item, i) =>
        // Outside the window nothing is mounted at all. The ones that
        // remain sit at their own fixed offset, so the gap changes nothing.
        Math.abs(i - activeIdx) > SLIDE_WINDOW ? null : (
        <div
          key={
            item.kind === "ad"
              ? item.ad.id
              : item.kind === "post"
                ? item.post.id
                : item.kind === "caught-up" || item.kind === "end"
                  ? item.kind
                  : i
          }
          className={`absolute inset-0 ${
            i === activeIdx ? "" : "pointer-events-none"
          }`}
          // Fixed: a slide's place in the feed, which does not change when
          // the feed moves. Nothing here is rewritten by a swipe.
          style={{ transform: `translate3d(0, ${i * 100}%, 0)` }}
        >
          {item.kind === "caught-up" || item.kind === "end" ? (
            <ShotsEndCard
              variant={item.kind}
              thin={reels.length < THIN_REEL}
              total={shown.length}
              check={check}
              onAgain={watchAgain}
              onCheck={() => void checkForNew()}
              onContinue={() => setActiveIdx(i + 1)}
              newCount={chapter.newCount}
              watchedCount={chapter.watchedCount}
              abovePoster={item.kind === "end" ? ends.lastPoster : chapter.abovePoster}
              belowPoster={item.kind === "end" ? ends.firstPoster : chapter.belowPoster}
            />
          ) : item.kind === "ad" ? (
            <ShotAdCard
              ad={item.ad}
              fill={fill}
              personalised={adPersonalised}
              isActive={i === activeIdx}
              near={Math.abs(i - activeIdx) <= 1}
              onBack={() => safeBack(router)}
              onSeen={noteAdShown}
            />
          ) : item.kind === "post" ? (
          <ReelCard
            reel={item.post}
            currentUserId={currentUserId}
            muted={muted}
            onToggleMute={() => setMuted((m) => !m)}
            onAutoplayBlocked={() => setMuted(true)}
            isActive={i === activeIdx}
            // On the Shots tab there is nowhere to go back to: the bar below is the way out.
            onBack={remember ? undefined : () => safeBack(router)}
            near={Math.abs(i - activeIdx) <= 1}
            // Only the active reel can raise a sheet, so only it reports.
            onSheetChange={i === activeIdx ? setSheetOpen : undefined}
            // Only the Shot the card sits above: the one swiping up from it
            // lands on. On every watched Shot after it the badge would say
            // the same thing over and over, which is noise, not a signpost.
            watchedBefore={item.post.id === caughtUpBefore}
            // Only the reel on screen loads in full and the next one gets its
            // metadata; the rest fetch nothing. Every byte is Supabase egress
            // and Safari re-downloads on every visit: see reel-preload.ts.
            preload={reelPreload(i, activeIdx)}
            onDrop={dropShot}
            onRestore={restoreShot}
            // Their own reel, opened from their profile, keeps a muted person.
            onMuted={authorId ? undefined : dropAuthor}
            onUnmuted={restoreAuthor}
            onBlocked={dropAuthor}
          />
          ) : null}
        </div>
        ),
      )}
      </div>
    </div>
  );
}

function ReelCard({
  reel,
  currentUserId,
  muted,
  onToggleMute,
  onAutoplayBlocked,
  isActive,
  onBack,
  near,
  onSheetChange,
  preload = "metadata",
  watchedBefore = false,
  onDrop,
  onRestore,
  onMuted,
  onUnmuted,
  onBlocked,
}: {
  reel: Reel;
  currentUserId: string | null;
  muted: boolean;
  onToggleMute: () => void;
  onAutoplayBlocked: () => void;
  isActive: boolean;
  /** Left out on the Shots tab, where there is nothing behind it. */
  onBack?: () => void;
  /** On screen, or next to it: worth reading its poster's colours. */
  near: boolean;
  onSheetChange?: (open: boolean) => void;
  /**
   * The first Shot after the "caught up" card: say so, briefly.
   *
   * Swiping up off that card lands on a Shot that looks exactly like a new
   * one, and the card is gone by then — so without this the reader has
   * nothing telling them they are now in the part they have seen.
   */
  watchedBefore?: boolean;
  preload?: "auto" | "metadata" | "none";
  /** Not interested takes this Shot off the feed; Undo puts it back. */
  onDrop: (id: string) => void;
  onRestore: (id: string) => void;
  /** Everything by this person leaves the reel; Undo on a mute brings it back. */
  onMuted?: (userId: string) => void;
  onUnmuted: (userId: string, shotId: string) => void;
  onBlocked: (userId: string) => void;
}) {
  const supabase = createClient();
  const showToast = useToast();
  const videoRef = useRef<HTMLVideoElement>(null);
  /** The Shot itself, which is what the rehype deck may be dragged off. */
  const reelRef = useRef<HTMLElement>(null);
  const [playing, setPlaying] = useState(true);
  /**
   * The song this Shot was made with.
   *
   * It is stored beside the video, not mixed into it (see lib/shot-trim), so
   * the reel has to play it: for as long as this Shot is the one on screen,
   * playing, and not muted. With a song, the clip's own sound stays off;
   * the composer previews it that way and the person who made it heard it
   * that way. The reel's own speaker button is the mute for both.
   */
  const track = useMemo(() => parseTrack(reel.track), [reel.track]);
  const trackId = track?.id;
  /** Who is heard and how loud: the same rule the caption screen played. */
  const mix = shotSound({ hasSong: !!track, muted, clipVolume: reel.clip_volume });
  useEffect(() => setClipVolume(videoRef.current, mix.clipVolume), [mix.clipVolume]);
  /**
   * What the Shot sounds like, to show: the song if it has one, and its own
   * audio if it does not. Only a song is played from here (above); original
   * audio is simply the video's sound, already playing.
   */
  const sound = useMemo(
    () => track ?? originalTrackFor(reel),
    // The Shot's identity is what this depends on, not the object.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [track, reel.id],
  );
  // Watched: the one on screen, playing, for a beat. See lib/watched for
  // why mounting is not watching and why it is counted once a day.
  useEffect(() => {
    if (!isActive || !playing || !currentUserId) return;
    const t = setTimeout(() => void recordWatch(supabase, reel.id, currentUserId), WATCH_MS);
    return () => clearTimeout(t);
  }, [isActive, playing, reel.id, currentUserId, supabase]);

  /*
   * How much of it they watched, as opposed to whether they saw it.
   *
   * Folded in on the player's own timeupdate — about four a second — and
   * sent once, when this stops being the reel on screen. Per-tick writes on
   * a feed somebody scrolls for an hour would be thousands of round trips
   * for one number, and this component already runs a story clock, a video
   * and a song.
   *
   * Measured against the trimmed window rather than the file: the author
   * chose nine seconds out of a minute, so watching those nine is watching
   * all of it.
   */
  const watch = useRef<WatchSession>(startWatch());
  const watchWindow = useRef(0);

  const flushWatch = useCallback(() => {
    const s = watch.current;
    const dur = watchWindow.current;
    watch.current = startWatch();
    if (!currentUserId || !worthRecording(s)) return;
    sendAndForget(supabase.rpc("record_shot_watch", {
      p_shot_id: reel.id,
      p_watched_ms: Math.round(s.watchedMs),
      p_duration_ms: Math.round(dur * 1000),
      p_completion: Math.round(completionOf(s, dur) * 100),
      p_replays: s.replays,
    }));
  }, [currentUserId, reel.id, supabase]);

  useEffect(() => {
    if (!isActive) return;
    watch.current = startWatch();
    // Backgrounding the app is the common way a session ends on a phone,
    // and it fires no unmount — without this the last reel watched before
    // the screen locked would never be counted.
    const onHide = () => flushWatch();
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onHide);
      flushWatch();
    };
  }, [isActive, reel.id, flushWatch]);

  useEffect(() => {
    if (!track || !isActive || !playing || muted) return;
    return claimPreview(track, { loop: true, audible: true });
    // The id, not the object: a re-render must not restart the song.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackId, isActive, playing, muted]);
  /** The play/pause glyph is a confirmation, not a control: it flashes to show
   *  the tap landed, then clears so it is not parked over the video. */
  const [iconShown, setIconShown] = useState(false);
  const iconTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** False until the video has painted something — poster or first frame. */
  const [frameReady, setFrameReady] = useState(false);
  /**
   * The playback line is painted straight onto its own element rather than
   * held in state. It moves every frame it is on screen, and a Shot that
   * re-renders sixty times a second to move a 3px bar is the whole of why
   * the line used to stutter: it only ever advanced when `timeupdate` fired,
   * which browsers do about four times a second, so the bar jumped a
   * quarter-second at a time and a `width` transition could not hide it.
   *
   * It is a translate, not a width: width is layout, and the one device this
   * has to be smooth on does not composite it. The bar sits full-width in a
   * clipped track and slides in from the left, which also leaves its own
   * rounded cap on the moving end — scaling it instead would stretch that
   * cap into a long ellipse at low progress.
   */
  const fillRef = useRef<HTMLDivElement>(null);
  /**
   * Dragging the line to move through the Shot.
   *
   * State, not a ref, because the bar has to look different while it is
   * held: three pixels is enough to read as progress and not nearly enough
   * to grab, so it grows under the finger and the time appears above it.
   * That is twice per gesture, not once per frame — the seeking itself is
   * written straight to the video and the bar, like the frame loop is.
   */
  const [scrubbing, setScrubbing] = useState(false);
  /** The strip the finger actually lands on, and what the position is
   *  measured against. Much taller than the line it holds. */
  const scrubRef = useRef<HTMLDivElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);
  /** Whether to start it again afterwards: scrubbing a paused Shot should
   *  leave it paused. */
  const resumeAfter = useRef(false);
  /** The line's own height. It triples under a finger so there is something
   *  to see being held, and so the fill's round cap reads as a handle. */
  const barH = scrubbing ? PROGRESS_H * 3 : PROGRESS_H;
  const paint = useCallback((p: number) => {
    const el = fillRef.current;
    if (!el) return;
    const at = Number.isFinite(p) ? Math.min(1, Math.max(0, p)) : 0;
    el.style.transform = `translate3d(${(at - 1) * 100}%, 0, 0)`;
  }, []);
  /**
   * The slice of the file this Shot is. Its author chose it in the composer;
   * the file itself was never cut, so the player is what enforces it.
   */
  const window0 = playbackWindow(reel);

  /**
   * The line, advanced once per frame while the Shot runs. Started and
   * stopped with playback so a paused or off-screen Shot costs nothing, and
   * painted once on the way in so a pause or a seek lands on the bar too.
   *
   * Progress runs across the trimmed window rather than the file: its author
   * chose that slice, so the bar fills as the Shot plays rather than creeping
   * through a minute of video nobody is going to see.
   */
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    const from = window0.start;
    const to = window0.end ?? el.duration;
    const at = () => paint(to > from ? (el.currentTime - from) / (to - from) : 0);
    at();
    if (!isActive || !playing) return;
    let raf = requestAnimationFrame(function step() {
      at();
      raf = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(raf);
  }, [isActive, playing, paint, window0.start, window0.end]);

  /** mm:ss, for the only place a Shot's length is ever written down. */
  const clock = (sec: number) => {
    const t = Math.max(0, Math.floor(sec));
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
  };

  /**
   * Put the Shot where the finger is.
   *
   * Measured against the strip rather than the window, so it is right
   * whatever the column is doing, and clamped just short of the end:
   * `timeupdate` sends anything at or past the trimmed end back to the
   * start, and a scrub to the far right is not a request to replay.
   */
  const seekToX = (clientX: number) => {
    const el = videoRef.current;
    const strip = scrubRef.current;
    if (!el || !strip) return;
    const r = strip.getBoundingClientRect();
    const p = Math.min(1, Math.max(0, (clientX - r.left) / Math.max(1, r.width)));
    const from = window0.start;
    const to = window0.end ?? el.duration;
    if (!(to > from)) return;
    const span = to - from;
    el.currentTime = Math.min(from + p * span, to - 0.05);
    paint(p);
    // Written to the node, not through state: this runs on every frame of
    // the drag, and the whole point of the bar being a ref is that it does
    // not re-render the Shot sixty times a second.
    if (timeRef.current) timeRef.current.textContent = `${clock(p * span)} / ${clock(span)}`;
  };

  /**
   * Held. The video stops while the finger is down — a Shot that keeps
   * running under a scrub fights the finger for the position — and
   * `playing` is deliberately left alone: it is the feed's idea of whether
   * this Shot is running, and a scrub is not a pause.
   */
  const scrubStart = (clientX: number) => {
    const el = videoRef.current;
    if (!el) return;
    resumeAfter.current = !el.paused;
    el.pause();
    setScrubbing(true);
    seekToX(clientX);
  };

  const scrubEnd = () => {
    setScrubbing(false);
    const el = videoRef.current;
    if (el && resumeAfter.current) void el.play().catch(() => {});
    resumeAfter.current = false;
  };
  const [buffering, setBuffering] = useState(false);

  const name = reel.profiles?.display_name ?? reel.profiles?.username ?? "User";
  const handle = reel.profiles?.username;
  const hue = reel.profiles?.avatar_hue ?? 280;

  const [hyped, setHyped] = useState(false);
  /**
   * Whether your own hype on this has been read. Until it has, an empty star
   * may be one you hyped, and toggle_hype on it would take your hype away.
   */
  const hypeRead = useRef(false);
  /** Settings read with the counts, for a Shot that came without them. */
  const [settings, setSettings] = useState<ShotSettingsColumns | null>(null);
  const shows = shotShows({ ...reel, ...settings, user_id: reel.user_id }, currentUserId);
  const [hypeCount, setHypeCount] = useState(reel.hype_count ?? 0);
  // Who of your people hyped this. A Shot is one screen at a time, so there
  // is no page to batch — it is fetched per reel, once, when it becomes the
  // one you are watching.
  const [proof, setProof] = useState<HypeProof | null>(null);
  const [hypedBySheet, setHypedBySheet] = useState(false);
  const [hypePending, setHypePending] = useState(false);
  const ghostRise = useGhostRise("shot", reel.id);

  const [commentCount, setCommentCount] = useState(reel.comment_count ?? 0);
  const [commentsOpen, setCommentsOpen] = useState(false);
  // On the desktop the clip does not make room for the comments: they open
  // beside it (useWideShots). Only on the phone does the stage shrink.
  const wide = useWideShots();
  const stageShrinks = commentsOpen && !wide;
  const [shareOpen, setShareOpen] = useState(false);
  const sheetOpen = commentsOpen || shareOpen;
  /**
   * Whether a sheet is actually sitting over the video.
   *
   * Comments no longer are: the video shrinks into the space above them and
   * stays on screen, so it keeps playing. That is the whole reason it makes
   * room — a Shot you can watch while reading what people said about it.
   * The share sheet still covers it, so that one still stops it.
   */
  const sheetCoversVideo = shareOpen;

  /**
   * Pinch to zoom the reel.
   *
   * Scaled in place rather than opening a viewer, because a Shot is a moving
   * picture — pulling it out into a still would be a different thing from
   * looking closer at this one. It springs back on release: this is a look,
   * not a mode you have to get out of.
   *
   * The video pauses for the duration and resumes afterwards, which is the
   * whole point of pinching a video: you are trying to see one frame, and it
   * keeps moving out from under you otherwise.
   */
  const [pinchScale, setPinchScale] = useState(1);
  const [pinching, setPinching] = useState(false);
  const pinchStart = useRef<{ dist: number; scale: number } | null>(null);
  /** Sheets and pinch both mean "the stage must not swipe, and audio stops". */
  const gestureLock = sheetOpen || pinching;

  function fingerGap(t: React.TouchList) {
    return Math.hypot(
      t[0].clientX - t[1].clientX,
      t[0].clientY - t[1].clientY
    );
  }

  /**
   * Whether the reel was running when the pinch began.
   *
   * Resume is deliberately not driven by the autoplay effect: that effect
   * plays whenever the reel is active and unblocked, so routing pinch
   * through it would restart a reel the viewer had tapped to pause. What
   * happens after a pinch has to be whatever was happening before it.
   */
  const playingBeforePinch = useRef(false);

  function onReelTouchStart(e: React.TouchEvent) {
    if (e.touches.length !== 2) return;
    pinchStart.current = { dist: fingerGap(e.touches), scale: pinchScale };
    setPinching(true);
    haptics.select();

    const el = videoRef.current;
    if (el) {
      playingBeforePinch.current = !el.paused;
      el.pause();
      setPlaying(false);
    }
  }

  function onReelTouchMove(e: React.TouchEvent) {
    if (e.touches.length !== 2 || !pinchStart.current) return;
    setPinchScale(
      clampPinch(
        pinchStart.current.scale,
        pinchStart.current.dist,
        fingerGap(e.touches)
      )
    );
  }

  function onReelTouchEnd(e: React.TouchEvent) {
    if (e.touches.length >= 2) return;
    if (!pinchStart.current) return;
    pinchStart.current = null;
    setPinching(false);
    setPinchScale(1);

    const el = videoRef.current;
    if (el && playingBeforePinch.current && isActive && !sheetOpen) {
      el.play()
        .then(() => setPlaying(true))
        .catch(() => {});
    }
  }

  const [saved, setSaved] = useState(false);
  const [savePending, setSavePending] = useState(false);
  const [rehyped, setRehyped] = useState(false);
  const [rehypeCount, setRehypeCount] = useState(reel.repost_count ?? 0);
  const [rehypePending, setRehypePending] = useState(false);
  const [rehypePulse, setRehypePulse] = useState(0);
  // Who rehyped this Shot, loaded for the reel on screen and the next one.
  const deck = useRehypeDeck("shot", reel.id, currentUserId, rehyped, preload !== "none");
  /**
   * The three faces this Shot shows: who passed it on, then who you follow
   * that hyped it. One row rather than two — see mergeDecks.
   */
  const faces = useMemo(
    () => mergeDecks(deck, hypersToDeck(proof?.previewers ?? [], currentUserId ?? "")),
    [deck, proof, currentUserId],
  );
  /** Whose rehype you tapped, and are about to reply to. */
  const [replyTo, setReplyTo] = useState<DeckPerson | null>(null);
  // Save: a tap saves and drops down the folders, a hold fans them out, and
  // the very first save explains the hold (see useSaveMenus).
  const saveButton = useRef<HTMLButtonElement>(null);
  const saveMenus = useSaveMenus({
    button: saveButton,
    target: { shot: reel.id },
    userId: currentUserId,
    saved,
    setSaved,
    persist: persistSave,
    onSignedOut: () => showToast("Sign in to save"),
    iconSize: 30,
  });

  // Owner controls
  const isOwner = !!currentUserId && currentUserId === reel.user_id;
  /** Counts turns of the sound card to its second page. An owner's comment
   *  setting is asked for on each, so it is never shown stale. */
  const [moreTurns, setMoreTurns] = useState(0);
  /** The sound's bookmark in that card: see soundSaveState. */
  const [soundSaved, setSoundSaved] = useState<boolean | undefined>(undefined);
  const [soundSavePending, setSoundSavePending] = useState(false);
  const [reportAccountOpen, setReportAccountOpen] = useState(false);
  /** The sound's card: what the disc at the foot of the rail opens. */
  const [soundMenuOpen, setSoundMenuOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [confirmBlock, setConfirmBlock] = useState(false);

  /**
   * The Shot's own address, on the clipboard.
   *
   * Same link the feed's card copies, so a Shot has one address wherever it
   * is shared from. The clipboard is refused often enough — an insecure
   * origin, a WebView that has not granted it — that the failure has to say
   * so rather than look like nothing happened.
   */
  /** A row on the sound card's second page that leaves the card: it goes
   *  first, so whatever opens next is not behind it. */
  const closeThen = (fn: () => void) => () => {
    setSoundMenuOpen(false);
    fn();
  };

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/shots/${reel.id}`);
      haptics.success();
      showToast("Link copied");
    } catch {
      showToast("Couldn't copy that link");
    }
  }

  // Off the feed at once, with Undo; the hide is written when the undo
  // window closes. See lib/shot-dismiss.
  function notInterested() {
    const id = reel.id;
    dismissShot({
      drop: () => onDrop(id),
      restore: () => onRestore(id),
      hide: () => hideContent(supabase, "shot", id),
      unhide: () =>
        currentUserId ? unhideContent(supabase, currentUserId, "shot", id) : Promise.resolve(false),
      schedule: (commit) => scheduleUndoable(commit),
      offerUndo: (undo) =>
        showToast(QUIET_COPY.shotRemoved, "plain", {
          label: "Undo",
          detail: reel.caption?.trim() || (handle ? `@${handle}` : name),
          thumb: { src: reel.poster_url ?? null, name: reel.caption ?? "Shot" },
          onClick: undo,
        }),
      failed: () => showToast(QUIET_COPY.shotHideFailed),
    });
  }

  // Everything of theirs leaves the reel, and Undo takes the mute back.
  async function muteAuthor() {
    if (!(await muteUser(supabase, reel.user_id))) {
      showToast(QUIET_COPY.muteFailed, "error");
      return;
    }
    onMuted?.(reel.user_id);
    showToast(QUIET_COPY.muted(handle ? `@${handle}` : name), "plain", {
      label: "Undo",
      onClick: () => {
        if (!currentUserId) return;
        onUnmuted(reel.user_id, reel.id);
        void unmuteUser(supabase, currentUserId, reel.user_id).then((ok) => {
          if (ok) return;
          onMuted?.(reel.user_id);
          showToast("Couldn't unmute. Try again.", "error");
        });
      },
    });
  }

  async function blockAuthor() {
    setConfirmBlock(false);
    const { error } = await supabase.rpc("block_user", {
      p_blocked: reel.user_id,
    });
    if (error) {
      showToast(error.message ?? "Couldn't block, try again");
      return;
    }
    haptics.success();
    showToast("Blocked");
    // Their Shots should not still be on screen after blocking them.
    onBlocked(reel.user_id);
  }
  const [inShowcase, setInShowcase] = useState(false);
  /** Rewriting the caption, with the words so far. */
  const [editCaption, setEditCaption] = useState<string | null>(null);
  const [savingCaption, setSavingCaption] = useState(false);
  const [shotCommentsOff, setShotCommentsOff] = useState(false);
  const [ownerAction, setOwnerAction] = useState<"delete" | "showcase" | "archive" | "comments" | null>(
    null
  );

  // Double-tap-to-Hype (animations mirror the feed: 380ms burst + 640ms particles)
  const [hypeBurst, setHypeBurst] = useState(false);
  const [showParticles, setShowParticles] = useState(false);
  // Un-hyping had no feedback at all, so the destructive half of the toggle was
  // the silent one. The star snaps in two on the way back down.
  const [hypeBreak, setHypeBreak] = useState(false);
  const tapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTap = useRef(0);

  // Tell the stage, so its swipe stops while something is being read on top
  // of this reel.
  useEffect(() => {
    onSheetChange?.(gestureLock);
  }, [gestureLock, onSheetChange]);

  // Leaving a reel while its sheet is up would strand the stage as blocked.
  useEffect(() => {
    if (!isActive && sheetOpen) {
      setCommentsOpen(false);
      setShareOpen(false);
    }
  }, [isActive, sheetOpen]);

  // Whether this reel is still the active one, readable from inside a
  // promise that settles after the user has already swiped on.
  const isActiveRef = useRef(isActive);
  useEffect(() => {
    isActiveRef.current = isActive;
  }, [isActive]);

  // Autoplay the active reel; pause all others.
  // isActive is driven by the parent's JS-controlled index — no IntersectionObserver needed.
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;

    // Hold, do not rewind: the sheet closes back onto the same moment. A
    // reel talking away underneath the comments you are reading is the
    // other half of "do not interact with the shot behind".
    if (isActive && sheetCoversVideo) {
      el.pause();
      setPlaying(false);
      return;
    }

    if (isActive) {
      el.play()
        .then(() => setPlaying(true))
        .catch((err: unknown) => {
          // Only a real autoplay refusal counts.
          //
          // Swiping away before play() settles makes the else-branch below
          // call pause(), and the spec rejects the pending play() with
          // AbortError. Treating that as "autoplay blocked" turned an
          // ordinary fast swipe into: mute the whole tab, then call play()
          // again on a reel that is now off-screen — which then runs on
          // forever, because the effect does not re-run for a slide that is
          // no longer active. Fast swiping is how reels are used, so this
          // fired constantly.
          if ((err as DOMException | null)?.name !== "NotAllowedError") return;
          if (!isActiveRef.current) return;
          if (!el.muted) {
            onAutoplayBlocked();
            el.muted = true;
            el.play()
              .then(() => setPlaying(true))
              .catch(() => {});
          }
        });
    } else {
      el.pause();
      el.currentTime = window0.start; // rewind so it restarts clean when revisited
      setPlaying(false);
      paint(0);
      // Do not leave a glyph mid-fade on a reel nobody is looking at.
      if (iconTimer.current) clearTimeout(iconTimer.current);
      setIconShown(false);
    }
    // Deliberately not sheetOpen: opening the comments must not re-run this
    // at all. The video is still on screen and still playing, and the less
    // this effect touches it the less there is to stutter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActive, sheetCoversVideo]);

  // Who of your people hyped this, once it is the reel being watched.
  // Never for the ones queued either side: three avatars each, for Shots
  // nobody may reach.
  useEffect(() => {
    if (!isActive || !currentUserId || proof) return;
    let alive = true;
    void fetchHypeProof("shot", [reel.id]).then((found) => {
      const mine = found.get(reel.id);
      if (alive && mine) setProof(mine);
    });
    return () => {
      alive = false;
    };
  }, [isActive, currentUserId, reel.id, proof]);

  // Load hype + saved state for the current user.
  useEffect(() => {
    let active = true;
    async function load() {
      if (!currentUserId) return;
      const [mine, total, savedRow, rehypedNow] = await Promise.all([
        readMyHype(currentUserId),
        supabase
          .from("shots")
          .select("hype_count, comment_count, in_showcase, repost_count, share_count, hide_hype_count, hide_share_count, allow_rehype")
          .eq("id", reel.id)
          .maybeSingle(),
        supabase
          .from("saved_shots")
          .select("id")
          .eq("user_id", currentUserId)
          .eq("shot_id", reel.id)
          .maybeSingle(),
        isRehyped(supabase as never, currentUserId, "shot", reel.id),
      ]);
      if (!active) return;
      // A read that failed is not "you have not hyped it": toggleHype asks again.
      hypeRead.current = !mine.error;
      if (!mine.error) setHyped(!!mine.data);
      if (total.data) {
        setSettings(total.data as ShotSettingsColumns);
        setHypeCount(total.data.hype_count ?? 0);
        setShareCount((total.data as { share_count?: number | null }).share_count ?? 0);
        setCommentCount(total.data.comment_count ?? 0);
        setInShowcase(!!(total.data as any).in_showcase);
        setRehypeCount((total.data as { repost_count?: number | null }).repost_count ?? 0);
      }
      setSaved(!!savedRow.data);
      setRehyped(rehypedNow);
    }
    load();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reel.id, currentUserId]);

  /** Your own hype on this Shot, if there is one. */
  function readMyHype(me: string) {
    return supabase
      .from("hypes")
      .select("id")
      .eq("user_id", me)
      .eq("target_type", "shot")
      .eq("target_id", reel.id)
      .maybeSingle();
  }

  async function toggleHype() {
    if (hypePending) return;
    if (!currentUserId) {
      showToast("Sign in to hype");
      return;
    }
    if (!hypeRead.current) {
      setHypePending(true);
      const mine = await readMyHype(currentUserId).then((r) => r, () => ({ data: null, error: true as const }));
      setHypePending(false);
      if (mine.error) {
        showToast("Couldn't hype. Try again.", "error");
        return;
      }
      hypeRead.current = true;
      if (mine.data) {
        // Hyped all along, which is what the press was for.
        setHyped(true);
        return;
      }
    }
    const prev = hyped,
      prevCount = hypeCount;
    setHypePending(true);
    setHyped(!prev);
    setHypeCount((c) => c + (prev ? -1 : 1));
    if (!prev) {
      haptics.success();
      setHypeBurst(true);
      setShowParticles(true);
      setTimeout(() => setHypeBurst(false), 380);
      setTimeout(() => setShowParticles(false), 640);
    } else {
      haptics.tap();
      setHypeBreak(true);
      setTimeout(() => setHypeBreak(false), 520);
    }
    try {
      const { data, error } = await supabase.rpc("toggle_hype", {
        p_target_type: "shot",
        p_target_id: reel.id,
        p_owner_id: reel.user_id,
      });
      if (error) throw error;
      const res = hypeResult(data);
      if (res) {
        setHyped(res.hyped);
        setHypeCount(res.hype_count);
      }
      // Was this one placed for you? Asked after every hype; see GhostRise.
      if (res ? res.hyped : !prev) void ghostRise.ask();
    } catch {
      setHyped(prev);
      setHypeCount(prevCount);
      showToast("Couldn't hype. Try again.", "error");
    } finally {
      setHypePending(false);
    }
  }

  /** Reshare this Shot to your followers, or take it back. */
  async function toggleRehype() {
    if (rehypePending) return;
    if (!currentUserId) {
      showToast("Sign in to rehype");
      return;
    }
    const prev = rehyped;
    const prevCount = rehypeCount;
    setRehypePending(true);
    setRehyped(!prev);
    setRehypePulse((p) => p + 1);
    setRehypeCount((c) => Math.max(0, c + (prev ? -1 : 1)));
    if (prev) haptics.tap();
    else haptics.success();

    const res = await setRehype(supabase as never, currentUserId, "shot", reel.id, !prev, prev ? null : (reel._rehypedById ?? null));
    setRehypePending(false);
    if (res.ok) {
      setRehyped(res.rehyped);
      if (!prev) showToast("Rehyped to your followers", "success");
      return;
    }
    setRehyped(prev);
    setRehypeCount(prevCount);
    showToast(
      res.reason === "not-allowed"
        ? "Shots from private accounts can't be rehyped."
        : prev
          ? "Couldn't undo that. Try again."
          : "Couldn't rehype. Try again.",
      "error",
    );
  }

  /** Save or unsave for real; resolves whether it worked. */
  async function persistSave(next: boolean): Promise<boolean> {
    if (savePending || !currentUserId) return false;
    const prev = saved;
    if (next === prev) return true;
    setSavePending(true);
    setSaved(!prev);
    haptics.select();
    // supabase-js resolves with { error } instead of throwing, so the previous
    // try/catch never fired and a failed save left the icon stuck flipped.
    const { error } = prev
      ? await supabase
          .from("saved_shots")
          .delete()
          .eq("user_id", currentUserId)
          .eq("shot_id", reel.id)
      : await supabase
          .from("saved_shots")
          .insert({ user_id: currentUserId, shot_id: reel.id });
    setSavePending(false);

    // A unique-violation means the Shot is already saved, which is the
    // outcome the user wanted — treat it as success, the way the post path
    // in FeedCard already does. Without this the row exists but the
    // bookmark rolls back and toasts a failure, which is why saving a Shot
    // appeared never to work.
    if (error && !/duplicate|unique/i.test(error.message)) {
      setSaved(prev);
      showToast(
        prev ? "Couldn't unsave that Shot." : "Couldn't save that Shot."
      );
      return false;
    }
    return true;
  }

  function deleteShot() {
    // Deferred, not reversed. A Shot is a hard-deleted row plus two objects
    // in storage; once either is gone there is nothing to restore, so the
    // only honest undo is one that stops it happening.
    setSoundMenuOpen(false);
    // Off the reel now, as on the phone. It used to stay under a "Shot
    // deleted" cover and then leave Shots altogether five seconds later,
    // wherever you had swiped to by then.
    onDrop(reel.id);

    const cancel = scheduleUndoable(async () => {
      // Ask for the rows back. A delete filtered out by RLS succeeds with
      // zero rows and no error, so without this the UI would report "Shot
      // deleted" for a Shot that is still there.
      const { data, error } = await supabase
        .from("shots")
        .delete()
        .eq("id", reel.id)
        .select("id");

      if (error || !data?.length) {
        onRestore(reel.id);
        showToast(error?.message ?? "Couldn't delete that Shot.");
        return;
      }

      // The clip and poster, through the server. Removing them from the
      // browser has silently removed nothing since 23 Oct 2026 (0151 took
      // away the read rule a browser delete needs), so deleted Shots stayed
      // public. The row is already gone; this never blocks or undoes it.
      void releaseMedia({ row: { media_url: reel.media_url, poster_url: reel.poster_url } });
    });

    showToast("Shot deleted", "plain", {
      label: "Undo",
      detail: reel.caption?.trim() || "Your Shot",
      thumb: { src: reel.poster_url ?? null, name: reel.caption ?? "Shot" },
      onClick: () => {
        cancel();
        onRestore(reel.id);
      },
    });
  }

  /** A caption just rewritten here, so the change shows without a reload.
   *  Tied to the Shot it belongs to, so moving to the next one drops it. */
  const [rewritten, setRewritten] = useState<{ id: string; caption: string | null } | null>(null);
  const caption = rewritten?.id === reel.id ? rewritten.caption : (reel.caption ?? null);
  const captionLink = firstPreviewable(caption);
  const [captionOpen, setCaptionOpen] = useState(false);

  /** The clip's own dark tone, and whether white buttons would be lost on it. */
  const tone = useShotTone(reel.poster_url, near);
  const [shareCount, setShareCount] = useState(reel.share_count ?? 0);

  /**
   * Whether you follow its author, asked once as the Shot arrives. Followed
   * already, or not known: no button. Followed from here: a tick, which stays
   * until the Shot has gone, so the row does not jump under the thumb.
   */
  const [follow, setFollow] = useState<FollowState | null>(null);
  useEffect(() => {
    if (!isActive || !currentUserId || isOwner || follow) return;
    let live = true;
    void readFollow(supabase as never, currentUserId, reel.user_id).then((state) => {
      if (live) setFollow(state);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActive, currentUserId, isOwner, follow, reel.user_id]);

  // Whether this Shot is taking comments. Asked for only by its author, when
  // they open their own menu.
  useEffect(() => {
    if (!moreTurns || !isOwner) return;
    let alive = true;
    void supabase
      .from("shots")
      .select("comments_off")
      .eq("id", reel.id)
      .maybeSingle()
      .then(({ data }) => {
        if (alive) setShotCommentsOff(!!(data as { comments_off?: boolean } | null)?.comments_off);
      });
    return () => {
      alive = false;
    };
  }, [moreTurns, isOwner, reel.id, supabase]);

  // Whether the sound may be kept, and whether it is: asked each time the
  // card opens, so a save made on the sound's own page shows here.
  useEffect(() => {
    if (!soundMenuOpen || !currentUserId) return;
    let alive = true;
    void soundSaveState(supabase, currentUserId, sound).then((state) => {
      if (alive) setSoundSaved(state);
    });
    return () => {
      alive = false;
    };
  }, [soundMenuOpen, currentUserId, sound, supabase]);

  async function saveCaption() {
    if (editCaption === null) return;
    const next = editCaption.trim();
    setSavingCaption(true);
    const { error } = await supabase.from("shots").update({ caption: next || null }).eq("id", reel.id).select("id");
    setSavingCaption(false);
    if (error) {
      showToast("Couldn't save that caption.");
      return;
    }
    setRewritten({ id: reel.id, caption: next || null });
    setEditCaption(null);
    showToast("Caption saved");
  }

  async function archiveShot() {
    setOwnerAction("archive");
    const problem = await setArchived(supabase, "shot", reel.id, true);
    setOwnerAction(null);
    if (problem) {
      showToast(problem);
      return;
    }
    setSoundMenuOpen(false);
    // Off every feed at once, this one included, and on to the next Shot.
    onDrop(reel.id);
    showToast("Moved to your archive");
  }

  async function toggleShotComments() {
    const next = !shotCommentsOff;
    setOwnerAction("comments");
    const problem = await setCommentsOff(supabase, "shot", reel.id, next);
    setOwnerAction(null);
    if (problem) {
      showToast(problem);
      return;
    }
    // The card stays open: this is a switch, and it has just moved.
    setShotCommentsOff(next);
    showToast(next ? "Comments are off for this Shot" : "Comments are back on");
  }

  async function toggleShotShowcase() {
    setOwnerAction("showcase");
    const next = !inShowcase;
    // Same zero-rows trap as delete: shots had no UPDATE policy until 0040,
    // so this silently persisted nothing while the label flipped.
    const { data, error } = await supabase
      .from("shots")
      .update({ in_showcase: next })
      .eq("id", reel.id)
      .select("id");
    setOwnerAction(null);
    if (error || !data?.length) {
      showToast("Couldn't update your Showcase.");
    } else {
      setInShowcase(next);
    }
    setSoundMenuOpen(false);
  }

  /** The sound's bookmark in the card. Kept the way the sound page keeps it. */
  async function toggleSoundSave() {
    if (!currentUserId || soundSaved === undefined || soundSavePending) return;
    const was = soundSaved;
    setSoundSavePending(true);
    setSoundSaved(!was);
    haptics.select();
    const ok = was
      ? await unsaveSound(supabase, currentUserId, sound.id)
      : await saveSound(supabase, currentUserId, sound);
    setSoundSavePending(false);
    if (!ok) {
      setSoundSaved(was);
      showToast("Couldn't update that. Try again.");
      return;
    }
    showToast(was ? "Removed from your Library" : "Sound saved to your Library");
  }

  function togglePlay() {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      el.play()
        .then(() => setPlaying(true))
        .catch(() => {});
    } else {
      el.pause();
      setPlaying(false);
    }
    flashIcon();
  }

  /** Show the glyph, then fade it out. Re-tapping restarts the timer rather
   *  than stacking a second one. */
  function flashIcon() {
    if (iconTimer.current) clearTimeout(iconTimer.current);
    setIconShown(true);
    iconTimer.current = setTimeout(() => {
      setIconShown(false);
      iconTimer.current = null;
    }, 1200);
  }

  /**
   * Paint a real frame for Shots with no poster_url.
   *
   * A video that has never played renders as a flat black box, which is what
   * made the feed look broken while loading. Nudging currentTime forces the
   * decoder to produce one frame, so an idle reel shows its own opening
   * instead of nothing. Only needed where the upload did not leave a poster.
   */
  function primeFrame(el: HTMLVideoElement) {
    if (reel.poster_url || el.currentTime > 0) return;
    // A trimmed Shot's first frame is the first frame it plays, not the
    // file's — otherwise it shows a moment its author cut out.
    if (window0.start > 0) {
      el.currentTime = window0.start;
      return;
    }
    try {
      el.currentTime = 0.05;
    } catch {
      /* seeking not ready yet */
    }
  }

  // Replay the burst without un-hyping (already hyped).
  function playBurst() {
    setHypeBurst(true);
    setShowParticles(true);
    setTimeout(() => setHypeBurst(false), 380);
    setTimeout(() => setShowParticles(false), 640);
  }

  // Single tap â†’ play/pause (slight delay), double tap â†’ Hype (add-only)
  function handleTap() {
    const now = Date.now();
    if (now - lastTap.current < 300) {
      if (tapTimer.current) {
        clearTimeout(tapTimer.current);
        tapTimer.current = null;
      }
      lastTap.current = 0;
      if (!hyped && !hypePending && currentUserId) {
        toggleHype(); // burst handled inside
      } else {
        playBurst(); // already hyped â†’ replay burst, do NOT un-hype
      }
    } else {
      lastTap.current = now;
      if (tapTimer.current) clearTimeout(tapTimer.current);
      tapTimer.current = setTimeout(() => {
        togglePlay();
        tapTimer.current = null;
      }, 280);
    }
  }

  // Who passed this Shot on: the rehype faces. On the phone they sit above
  // the author in the words at the foot of the stage. On the desktop the
  // words are moved out beside the clip, and the faces went with them,
  // which put the reposts outside the Shot; asked for on 8 Dec, they stay
  // on the clip instead (data-shot-reposts below).
  const rehypeDeck = (
    <RehypeDeck
      seated={faces}
      size={28}
      markScale={0.5}
      bounds={reelRef}
      onPick={(person) => (person.mark === "hype" ? setHypedBySheet(true) : setReplyTo(person))}
    />
  );

  return (
    <section
      ref={reelRef}
      // Desktop (lg): the Shot is a squircle clip, centred, 9:16, at most
      // 608px tall (his pick 5B, 3 Dec). Everything inside — video, mute,
      // progress — sits on the clip; the action rail and the caption are
      // moved OUTSIDE it below. The phone is unchanged: the full stage.
      data-shot-clip
      className="relative h-full w-full lg:absolute lg:left-1/2 lg:top-1/2 lg:h-[min(608px,calc(100dvh-48px))] lg:w-[calc(min(608px,calc(100dvh-48px))*9/16)] lg:-translate-x-1/2 lg:-translate-y-1/2"
      // The clip fades into this; beside the comments, and on the desktop, it is plain black.
      style={{ backgroundColor: commentsOpen || wide ? undefined : tone.dark }}
      onTouchStart={onReelTouchStart}
      onTouchMove={onReelTouchMove}
      onTouchEnd={onReelTouchEnd}
      onTouchCancel={onReelTouchEnd}
    >
      <video
        ref={videoRef}
        src={reel.media_url}
        poster={reel.poster_url || BLANK_POSTER}
        className={`absolute top-0 object-contain lg:rounded-[30px] lg:bg-black ${stageShrinks ? "" : CLIP_BOX}`}
        style={{
          // A Shot is a vertical thing, so the stage stays vertical even
          // once it is small: a 9:16 box as tall as the space allows,
          // centred.
          //
          // The video inside it is object-contain, not cover. Cover meant a
          // clip that was not already 9:16 got zoomed until it filled the
          // stage, and the sides or the ends were simply gone — you uploaded
          // one framing and the app showed another. Nothing re-encodes the
          // file on the way up, so the whole frame was always there; only
          // the player was throwing it away.
          //
          // The trade, stated plainly because the previous comment here
          // argued the other way: a Shot filmed wider than 9:16 now shows
          // with black bands above and below instead of being cropped to
          // its middle. That is the clip as it was filmed, which is what
          // was asked for. A true 9:16 Shot looks identical either way.
          ...shotStage(stageShrinks, pinchScale),
          // Snap back under its own power once the fingers leave, but track
          // them exactly while they are down.
          transition: pinching ? "none" : "transform 220ms ease-out",
        }}
        // Loop is handled in onTimeUpdate when the Shot is trimmed: the
        // native loop would run to the end of the file, past the part its
        // author chose.
        loop={window0.end === null}
        muted={mix.clipMuted}
        playsInline
        preload={preload}
        onClick={handleTap}
        onLoadedMetadata={(e) => primeFrame(e.currentTarget)}
        onLoadedData={() => setFrameReady(true)}
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          const from = window0.start;
          const to = window0.end ?? v.duration;
          // The bar is painted from a frame loop, not from here: this fires
          // about four times a second, which is what made it choppy. A seek
          // while paused still needs it moved, though, and that is this.
          if (to > from && !playing) paint((v.currentTime - from) / (to - from));
          // Watch time, folded in against the trimmed window. The loop below
          // pulls currentTime back to the start, which reads as a replay.
          if (to > from) {
            watchWindow.current = to - from;
            watch.current = advanceWatch(watch.current, v.currentTime - from);
          }
          // A seek landing before the window (or a browser that ignored the
          // initial one) is pulled back in rather than left playing outside.
          if (v.currentTime < from - 0.25) v.currentTime = from;
          else if (window0.end !== null && v.currentTime >= window0.end) v.currentTime = from;
        }}
        onWaiting={() => setBuffering(true)}
        onPlaying={() => {
          setBuffering(false);
          setFrameReady(true);
        }}
        onCanPlay={() => {
          setBuffering(false);
          setFrameReady(true);
        }}
      />

      {/* The words and emoji placed on it, in the same box as the video
          so they shrink with it when the comments open. */}
      <ShotLayers
        layers={reel.layers}
        className={`absolute top-0 ${stageShrinks ? "" : CLIP_BOX}`}
        style={{ ...shotStage(stageShrinks, pinchScale), transition: pinching ? "none" : "transform 220ms ease-out" }}
      />

      {/* Placeholder for the gap before any frame exists. A tinted shimmer
          reads as loading; the previous flat grey read as a dead player. */}
      {!frameReady && !reel.poster_url && (
        <div className="pointer-events-none absolute inset-0 animate-pulse bg-gradient-to-b from-white/[0.07] via-transparent to-white/[0.04]" />
      )}

      {/* Buffering spinner — only while actively loading the visible reel */}
      {buffering && isActive && playing && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <Loader2 size={40} className="animate-spin text-white/80" />
        </div>
      )}

      {/* Double-tap Hype burst â€” matches the feed */}
      {hypeBurst && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <HypeIcon
            size={88}
            className="animate-hype-pop text-hype drop-shadow-[0_4px_20px_rgba(255,208,0,0.5)]"
            fill="currentColor"
          />
        </div>
      )}

      {/* Play/pause glyph.
          This used to be a full-screen <button>, which sat above the video and
          swallowed every tap while paused — so double-tap-to-Hype only worked
          on a playing reel. It is pointer-events-none now: the video below
          keeps handling both gestures, and the glyph is purely feedback that
          fades out on its own. The control itself stays reachable by keyboard
          through the off-screen button after it. */}
      {isActive && (
        <div
          aria-hidden
          className={`pointer-events-none absolute inset-0 z-10 flex items-center justify-center transition-opacity duration-500 ${
            iconShown ? "opacity-100" : "opacity-0"
          }`}
        >
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-black/40 text-white backdrop-blur-sm">
            {playing ? (
              <Pause size={28} className="fill-white" />
            ) : (
              <Play size={30} className="ml-1 fill-white" />
            )}
          </span>
        </div>
      )}
      {isActive && (
        <button type="button" onClick={togglePlay} className="sr-only">
          {playing ? "Pause Shot" : "Play Shot"}
        </button>
      )}

      {/* The scrim exists to hold the caption off the picture. With the
          comments up there is no caption over the video, so it would only be
          darkening a video that is already small. */}
      {!commentsOpen && (
        <div aria-hidden data-shot-shade className="pointer-events-none absolute inset-0 lg:hidden">
          {/* The clip's own lowest part, melting into its tone. */}
          <div className={`absolute top-0 ${CLIP_BOX}`}>
            <div className="absolute inset-x-0 bottom-0" style={{ height: SHADE.melt, background: `linear-gradient(to top, ${tone.dark}, transparent)` }} />
          </div>
          <div className="absolute inset-x-0 top-0" style={{ height: SHADE.top.height, background: `linear-gradient(rgba(0,0,0,${SHADE.top.from}), transparent)` }} />
          {/* Behind the buttons, faint, with no edge anywhere. */}
          <div
            className="absolute bottom-0 right-0"
            style={{
              width: SHADE.side.width,
              height: SHADE.side.height,
              background: `radial-gradient(100% 50% at 100% 50%, rgba(0,0,0,${SHADE.side.from}), transparent)`,
            }}
          />
          {/* Taller while the caption is open, so every line of it is held. */}
          <div
            className="absolute inset-x-0 bottom-0"
            style={{
              height: captionOpen ? SHADE.foot.openHeight : SHADE.foot.height,
              background: `linear-gradient(to top, ${SHADE.foot.stops.map(([at, a]) => `rgba(0,0,0,${a}) ${at * 100}%`).join(", ")})`,
            }}
          />
        </div>
      )}

      {/* Back button — top-left */}
      {onBack && (
      <button
        type="button"
        onClick={onBack}
        aria-label="Go back"
        className="absolute left-3 top-[calc(0.75rem+var(--sat))] z-20 flex h-10 w-10 items-center justify-center rounded-[14px] bg-[rgba(10,10,10,0.52)] text-white lg:hidden"
      >
        <ChevronLeft size={22} />
      </button>
      )}

      {/* "You have seen this one": the signpost the caught-up card hands on
          to. Centred between the back and mute buttons, clear of both. It
          is mounted only while this Shot is the one on screen, so the
          animation starts when it is swiped onto and not before; it fades
          itself out (see .watched-pill). */}
      {watchedBefore && isActive && (
        <div className="watched-pill pointer-events-none absolute inset-x-0 top-[calc(1rem+var(--sat))] z-20 flex justify-center">
          <span
            data-watched-pill
            className="flex h-9 items-center gap-2 rounded-full border border-accent/35 bg-black/80 pl-2.5 pr-3.5 text-xs font-bold text-white backdrop-blur-sm"
          >
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-accent text-accent-ink">
              <Check size={12} strokeWidth={3.4} />
            </span>
            Watched before
          </span>
        </div>
      )}

      {/* Mute toggle — top-right */}
      <button
        type="button"
        onClick={onToggleMute}
        aria-label={muted ? "Unmute" : "Mute"}
        className="absolute right-3 top-[calc(0.75rem+var(--sat))] z-20 flex h-10 w-10 items-center justify-center rounded-[14px] bg-[rgba(10,10,10,0.52)] text-white"
      >
        {muted ? <VolumeX size={20} /> : <Volume2 size={20} />}
      </button>

      {/* The action rail, which stands down entirely once the comments are
          up: every one of these is a thing to do to the Shot, and the sheet
          below is where the doing is happening. Hyping still works without
          it — a double tap on the video always has. */}
      {/* z-30, above the author block below.
          That block is inset-x-0 — the full width of the card — and only
          *looks* clear of this rail because of its pr-16 padding. Padding is
          inside the box, so it still covered the rail, and at the same z-20 it
          came later in the DOM and so won every hit test. It is exactly tall
          enough to reach the last button in this rail and no further, which is
          why the bottom one was dead while every button above it worked. */}
      <div
        data-shot-actions
        className="absolute bottom-3.5 right-2 z-30 flex flex-col items-center gap-2 lg:bottom-0 lg:left-[calc(100%+22px)] lg:right-auto lg:gap-3"
        hidden={commentsOpen}
      >
        {/* On a clip white would be lost on, the buttons get a dark case. It
            ends above the disc, which has a sleeve of its own. */}
        <div
          data-shot-case={tone.bright ? "" : undefined}
          className={`flex w-12 flex-col items-center gap-1.5 lg:gap-3 ${tone.bright ? "rounded-2xl bg-[rgba(10,10,10,0.72)] py-1 lg:bg-transparent lg:py-0" : ""}`}
        >
        <RailButton
          label="Hype"
          tint={hyped ? "text-hype" : undefined}
          count={shows.hypes && hypeCount > 0 ? formatCount(hypeCount) : undefined}
          onClick={toggleHype}
          disabled={hypePending}
        >
          <span className="relative">
            <HypeIcon
              size={29}
              className={`${
                hypeBurst
                  ? "animate-hype-burst"
                  : hypeBreak
                    ? "animate-hype-crack"
                    : ""
              } ${hyped ? "text-hype" : "text-white"}`}
              fill={hyped ? "currentColor" : "none"}
            />
            {showParticles && <HypeParticles size={10} />}
            {hypeBreak && <HypeBreak size={29} />}
            {ghostRise.rising && <GhostRise size={30} />}
          </span>
        </RailButton>

        <RailButton
          label="Comments"
          count={commentCount > 0 ? formatCount(commentCount) : undefined}
          // Signed out there is no sheet to open, and saying it was open hid the buttons.
          onClick={() => (currentUserId ? setCommentsOpen(true) : showToast("Sign in to comment"))}
        >
          <CommentIcon size={28} className="text-white" />
        </RailButton>

        {/* Hold to send it straight to the people you share with most. */}
        <ShareButton
          postId={reel.id}
          targetType="shot"
          label={shows.shares && shareCount > 0 ? `Share, ${formatCount(shareCount)}` : "Share"}
          onOpenSheet={() => (currentUserId ? setShareOpen(true) : showToast("Sign in to share"))}
          // The rail is against the right edge, so the row of faces unrolls
          // to the left from the button rather than off the screen.
          align="end"
          className="flex min-h-11 min-w-11 flex-col items-center justify-center gap-[3px] transition-transform active:scale-90"
        >
          <ShareIcon size={27} weight="bold" className={`text-white ${ICON_SHADOW}`} />
          {shows.shares && shareCount > 0 && <span className={`${RAIL_COUNT} text-white`}>{formatCount(shareCount)}</span>}
        </ShareButton>

        {shows.rehype && (
          <RailButton
            label={rehyped ? "Rehyped" : "Rehype"}
            tint={rehyped ? "text-accent" : undefined}
            count={rehypeCount > 0 ? formatCount(rehypeCount) : undefined}
            onClick={toggleRehype}
            disabled={rehypePending}
          >
            <RehypeIcon size={28} active={rehyped} pulse={rehypePulse} className={rehyped ? "" : "text-white"} />
          </RailButton>
        )}

        <button
          type="button"
          ref={saveButton}
          {...saveMenus.handlers}
          aria-label={saved ? "In your Library. Tap for playlists, hold to file" : "Save"}
          aria-haspopup="menu"
          className={`flex h-11 w-11 flex-col items-center justify-center transition-transform active:scale-90 ${ICON_SHADOW}`}
          // A press that starts here is a tap or a hold-and-slide, never a swipe.
          style={{ touchAction: "none", WebkitTouchCallout: "none" }}
        >
          <Bookmark
            size={28}
            className={saved ? "text-accent" : "text-white"}
            fill={saved ? "currentColor" : "none"}
          />
        </button>
        </div>

        {/* The sound, and the menu, in one button.
            There is no three-dots button in this rail any more. It sat
            directly above the sound's disc — two small round things stacked
            in a column — and together they were most of what made this rail
            as tall as it was. The disc opens ShotSoundMenu, which carries
            the sound on to its page and holds the actions the dots used to
            open. Everything with a confirmation behind it, and everything an
            owner can do to their own Shot, still lives in the sheets below:
            the menu's ⋯ opens them, unchanged.
            The viewer's half of that menu matters: before it existed a
            viewer watching someone else's Shot had no report, no block and
            no way out, on the most viral surface here. */}
        <SoundBox
          track={sound}
          spinning={isActive && playing}
          onActivate={() => setSoundMenuOpen(true)}
          expanded={soundMenuOpen}
        />
      </div>

      {/* Desktop only: the reposts on the clip itself, top left, level with
          the mute button opposite (8 Dec: "Reposts on shots on desktop
          should be inside the shot canvas"). Placed on the squircle like the
          mute button and the progress bar, not on the picture inside it,
          whose edges move with each clip's shape. The rest of the action
          rail stays beside the clip, as picked in 5B. A platform-forced
          difference: on the phone the faces stay in the words above. */}
      {wide && (
        <div data-shot-reposts className="absolute left-4 top-[calc(1rem+var(--sat))] z-20">
          {rehypeDeck}
        </div>
      )}

      {/* Author and caption, which also stand down. Both describe the
          Shot, and with the comments up they would be sitting directly on
          top of a panel that describes it better. */}
      {/* z-31 and untouchable itself: over the 28px seek strip, which would
          otherwise take every press meant for `more`, while what is not a
          button here still lets a press through to the strip and the clip. */}
      <div
        data-shot-words
        className="pointer-events-none absolute inset-x-0 bottom-0 z-[31] flex flex-col gap-1.5 pb-[18px] pl-4 pr-[72px] lg:left-auto lg:right-[calc(100%+22px)] lg:w-[200px] lg:p-0 lg:pb-1"
        hidden={commentsOpen}
      >
        {/* Who passed this on. The faces carry the rehype mark themselves,
            so the line that used to name them here is gone.
            Smaller than a post's, not bigger. At 44 the three faces were
            the loudest thing on the video and the first thing reported
            about this corner; 34 is the size at which they read as people
            who reacted rather than as stickers on the picture. */}
        {!wide && rehypeDeck && <div className="pointer-events-auto self-start empty:hidden">{rehypeDeck}</div>}
        <div className="pointer-events-auto flex min-w-0 max-w-full items-center gap-2.5 self-start">
        <Link
          href={handle ? `/u/${handle}` : "#"}
          className="flex min-h-11 min-w-0 items-center gap-2.5"
        >
          <Avatar
            name={name}
            hue={hue}
            size={36}
            src={reel.profiles?.avatar_url ?? undefined}
            // No ring. It was a plain white stroke that meant nothing —
            // unconditional, so it was never a live or unseen mark — and on
            // a squircle over video it read as a sticker cut out and pasted
            // on. What it was really doing was keeping the face off a bright
            // frame, and a shadow does that without drawing a line: the same
            // job the handle beside it does with `drop-shadow`.
            className="shadow-[0_1px_8px_rgba(0,0,0,0.55)]"
          />
          <span className="truncate text-[15px] font-bold text-white drop-shadow">
            {handle ? `@${handle}` : name}
          </span>
        </Link>
        {!currentUserId ? (
          <button type="button" onClick={() => showToast("Sign in to follow")} className="flex min-h-11 shrink-0 items-center active:scale-95">
            <span className="flex h-8 min-w-16 items-center justify-center rounded-[11px] bg-white/[0.16] px-2.5 text-[13px] font-bold text-white">Follow</span>
          </button>
        ) : (
          follow && follow !== "following" && (
            <FollowButton targetUserId={reel.user_id} initialFollowing={false} initialRequested={follow === "requested"} variant="shot" />
          )
        )}
        </div>
        {/* One line: the caption, with the sound's name in the same place
            for a moment on arrival. `more` opens the rest where it is. */}
        {!commentsOpen && <ShotLine caption={caption} track={sound} active={isActive} open={captionOpen} onOpen={setCaptionOpen} />}
        {/* A link in the caption: a chip naming the site (board 3, "On a
            Shot"). No card over the clip. */}
        {captionLink && !commentsOpen && <div className="pointer-events-auto max-w-full self-start"><LinkChip url={captionLink} /></div>}
        {/* No hype line under the caption. It named the same people the
            deck above it is already showing — "AMAN, MEHUL & 1 other hyped
            this" directly beneath their own two faces — so the bottom of
            every Shot said the same thing twice. The faces carry it, and
            tapping one still opens the full list. */}
      </div>

      {proof && (
        <HypedBySheet
          open={hypedBySheet}
          onClose={() => setHypedBySheet(false)}
          targetType="shot"
          targetId={reel.id}
          total={shows.hypes ? hypeCount : null}
          friendCount={proof.friendCount}
        />
      )}

      {/* Playback progress — thin accent bar hugging the bottom edge of the
          video, which is no longer the bottom of the screen once the video
          has stepped aside for the comments. Also how you move through the
          Shot: the line is the handle, and the strip over it is the part a
          thumb can actually hit. */}
      <div
        className="pointer-events-none absolute inset-x-0 z-30 lg:inset-x-7"
        style={
          stageShrinks
            ? { top: `calc(${VIDEO_H} - ${barH}px)`, height: barH }
            : { bottom: 0, height: barH }
        }
      >
        {/* The real target: 28px of nothing, bottom-aligned on a 3px line.
            Pointer events so a mouse works too, and the touch events are
            stopped here so the feed's vertical swipe never sees a scrub —
            which keeps the two gestures from having to know about each
            other at all. */}
        <div
          ref={scrubRef}
          aria-hidden
          className="pointer-events-auto absolute inset-x-0 bottom-0 z-10 h-7 touch-none"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            scrubStart(e.clientX);
          }}
          onPointerMove={(e) => {
            if (scrubbing) seekToX(e.clientX);
          }}
          onPointerUp={scrubEnd}
          onPointerCancel={scrubEnd}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
        />
        {scrubbing && (
          <span
            ref={timeRef}
            className="pointer-events-none absolute bottom-5 left-1/2 -translate-x-1/2 rounded-full bg-black/80 px-2.5 py-1 text-[11px] font-bold tabular-nums text-white"
          />
        )}
        <div
          className={`absolute inset-x-0 bottom-0 overflow-hidden rounded-full transition-[height,background-color] duration-150 ${
            scrubbing ? "bg-white/40" : "bg-white/[0.26]"
          }`}
          style={{ height: barH }}
        >
          {/* Full width, slid in from the left, so the end that moves carries
              the bar's own round cap. No transition: it is moved every frame. */}
          <div
            ref={fillRef}
            className="h-full w-full rounded-full bg-accent will-change-transform"
            style={{ transform: "translate3d(-100%, 0, 0)" }}
          />
        </div>
      </div>

      {/* What the disc opens: the sound and the one-tap actions, and on its
          second page everything else, named. */}
      <ShotSoundMenu
        track={sound}
        open={soundMenuOpen}
        onClose={() => setSoundMenuOpen(false)}
        isOwner={isOwner}
        who={handle ? `@${handle}` : name}
        saved={currentUserId ? soundSaved : undefined}
        onToggleSave={() => void toggleSoundSave()}
        onCopyLink={() => void copyLink()}
        onNotInterested={notInterested}
        onMute={() => void muteAuthor()}
        onReport={() => setReportOpen(true)}
        onMore={() => setMoreTurns((n) => n + 1)}
        more={
          isOwner ? (
            <>
              <MoreGroup title="Share">
                <MoreRow icon={Send} label="Send in a chat" onClick={closeThen(() => setShareOpen(true))} />
                <MoreRow icon={Link2} label="Copy link" onClick={closeThen(() => void copyLink())} />
              </MoreGroup>
              <MoreGroup title="Your Shot">
                <MoreRow icon={Pencil} label="Edit caption" onClick={closeThen(() => setEditCaption(caption ?? ""))} />
                <MoreRow
                  icon={inShowcase ? BookmarkCheck : Bookmark}
                  label={inShowcase ? "Remove from Showcase" : "Add to Showcase"}
                  hint="Profile highlights"
                  busy={ownerAction === "showcase"}
                  disabled={ownerAction !== null}
                  onClick={() => void toggleShotShowcase()}
                />
                <MoreSwitch
                  icon={shotCommentsOff ? MessageCircleOff : MessageCircle}
                  label="Comments"
                  checked={!shotCommentsOff}
                  disabled={ownerAction !== null}
                  onChange={() => void toggleShotComments()}
                />
                <MoreRow
                  icon={Archive}
                  label="Archive"
                  hint="Kept for you"
                  busy={ownerAction === "archive"}
                  disabled={ownerAction !== null}
                  onClick={() => void archiveShot()}
                />
              </MoreGroup>
              <MoreGroup danger>
                <MoreRow
                  icon={Trash2}
                  label="Delete Shot"
                  hint="5 seconds to undo"
                  danger
                  disabled={ownerAction !== null}
                  onClick={deleteShot}
                />
              </MoreGroup>
            </>
          ) : (
            <>
              <MoreGroup title="This Shot">
                <MoreRow icon={EyeOff} label="Not interested" onClick={closeThen(notInterested)} />
                <MoreRow icon={Send} label="Send in a chat" onClick={closeThen(() => setShareOpen(true))} />
                <MoreRow icon={Link2} label="Copy link" onClick={closeThen(() => void copyLink())} />
                <MoreRow icon={Flag} label="Report Shot" danger onClick={closeThen(() => setReportOpen(true))} />
              </MoreGroup>
              <MoreGroup
                title={handle ? `@${handle}` : name}
                face={
                  <Avatar name={name} hue={hue} size={18} src={reel.profiles?.avatar_url ?? undefined} />
                }
              >
                <MoreRow icon={UserMinus} label="Mute" hint="They won't know" onClick={closeThen(() => void muteAuthor())} />
                <MoreRow icon={Flag} label="Report account" onClick={closeThen(() => setReportAccountOpen(true))} />
                <MoreRow icon={Ban} label="Block" danger onClick={closeThen(() => setConfirmBlock(true))} />
              </MoreGroup>
            </>
          )
        }
      />

      <ConfirmDialog
        open={confirmBlock}
        onClose={() => setConfirmBlock(false)}
        onConfirm={blockAuthor}
        icon={Ban}
        title={`Block ${handle ? `@${handle}` : name}`}
        body="Their Shots and posts disappear from your feeds, and yours from theirs. They aren't told."
        confirmLabel="Block"
      />

      {currentUserId && reportOpen && (
        <ReportSheet
          open
          onClose={() => setReportOpen(false)}
          targetType="shot"
          targetId={reel.id}
          currentUserId={currentUserId}
          onReported={() => showToast("Thanks — we'll take a look.")}
        />
      )}

      {currentUserId && reportAccountOpen && (
        <ReportSheet
          open
          onClose={() => setReportAccountOpen(false)}
          targetType="profile"
          targetId={reel.user_id}
          currentUserId={currentUserId}
          onReported={() => showToast("Thanks — we'll take a look.")}
        />
      )}

      {editCaption !== null && (
        <BottomSheet open onClose={() => setEditCaption(null)} title="Edit caption">
          <form
            className="flex flex-col gap-3 pb-4"
            onSubmit={(e) => {
              e.preventDefault();
              void saveCaption();
            }}
          >
            <textarea
              autoFocus
              value={editCaption}
              onChange={(e) => setEditCaption(e.target.value.slice(0, 300))}
              rows={3}
              aria-label="Caption"
              placeholder="Say something about it…"
              className="input w-full resize-none"
            />
            <p className="text-right text-[11px] text-faint">{editCaption.length}/300</p>
            <button
              type="submit"
              disabled={savingCaption}
              className="flex h-12 items-center justify-center gap-2 rounded-xl bg-accent text-sm font-bold text-accent-ink disabled:opacity-60"
            >
              {savingCaption ? <Loader2 size={16} className="animate-spin" /> : "Save caption"}
            </button>
          </form>
        </BottomSheet>
      )}

      {/* Sheets */}
      {currentUserId && (
        <>
          <CommentsSheet
            open={commentsOpen}
            onClose={() => setCommentsOpen(false)}
            // Where its top edge is, every frame, so the video above can
            // follow it rather than snap between two sizes.
            // On the phone the video makes room above the sheet; on the
            // desktop it keeps its place and the sheet opens beside it.
            reportTop={wide ? undefined : SHEET_TOP}
            beside={wide}
            // The video is up there being watched. Do not darken it.
            dim={false}
            targetType="shot"
            postId={reel.id}
            postOwnerId={reel.user_id}
            currentUserId={currentUserId}
            onCountChange={setCommentCount}
          />
          <ShareSheet
            open={shareOpen}
            onClose={() => setShareOpen(false)}
            targetType="shot"
            postId={reel.id}
          />
          {saveMenus.overlays}
        </>
      )}
      <RehypeReplySheet person={replyTo} kind="shot" targetId={reel.id} onClose={() => setReplyTo(null)} />
    </section>
  );
}

/**
 * One thing to do to a Shot: the icon, and its number under it.
 *
 * The word used to be under every icon — "Hype", "Comment", "Share",
 * "Rehype", "Save", "More" — and six stacked icon-and-word pairs took up
 * most of the right-hand side of the video. The words are gone and only the
 * count is left, which is the part that changes and the part people look
 * for. A count of nothing is nothing: an icon on its own, not a zero.
 *
 * `label` is now the only name this button has, so it is required and it
 * goes on aria-label. Without the word underneath, a button with no label
 * is a button a screen reader announces as "button".
 */
export function RailButton({
  children,
  label,
  count,
  tint = "text-white",
  onClick,
  disabled,
  hold,
}: {
  children: React.ReactNode;
  /** What it does. The accessible name — there is no visible one. */
  label: string;
  /** How many, already formatted. Left out when there are none. */
  count?: string;
  /** The count's colour, which is the icon's once it is on. */
  tint?: string;
  onClick: () => void;
  disabled?: boolean;
  /** Long-press handlers, from useLongPress. */
  hold?: ReturnType<typeof useLongPress>;
}) {
  return (
    <button
      type="button"
      {...hold}
      onClick={onClick}
      disabled={disabled}
      aria-label={count ? `${label}, ${count}` : label}
      className="flex min-h-11 min-w-11 flex-col items-center justify-center gap-[3px] transition-transform active:scale-90 disabled:opacity-60"
    >
      <span className={ICON_SHADOW}>{children}</span>
      {count && (
        <span className={`${RAIL_COUNT} ${tint}`}>
          {count}
        </span>
      )}
    </button>
  );
}
