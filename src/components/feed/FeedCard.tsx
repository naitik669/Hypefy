"use client";

import { useEffect, useMemo, useRef, useState, memo } from "react";
import dynamic from "next/dynamic";
import { overlayCount } from "@/lib/overlay-stack";
import Link from "next/link";
import { Bookmark, MoreHorizontal, Maximize2 } from "lucide-react";
import { ShareIcon } from "@/components/ui/ShareIcon";
import { createClient } from "@/lib/supabase/client";
import { didFirstThing } from "@hypefy/core/first-things";
import { Avatar } from "@/components/ui/Avatar";
import { ZoomViewer } from "@/components/ui/ZoomViewer";
import { ExpandableText } from "@/components/ui/ExpandableText";
import { RichPostText } from "@/components/ui/RichPostText";
import { timeAgoShort } from "@/lib/time";
const CommentsSheet = dynamic(
  () => import("@/components/feed/CommentsSheet").then((m) => m.CommentsSheet),
  { ssr: false },
);
import { FeedImpression } from "@/components/feed/FeedImpression";
import { PostPeek } from "@/components/feed/PostPeek";
import { PostActionsSheet } from "@/components/feed/PostActionsSheet";
const ShareSheet = dynamic(
  () => import("@/components/feed/ShareSheet").then((m) => m.ShareSheet),
  { ssr: false },
);
import { ShareButton } from "@/components/feed/QuickShare";
import { EditPostSheet } from "@/components/feed/EditPostSheet";
import { HypeParticles } from "@/components/feed/HypeParticles";
import { HypeBreak } from "@/components/feed/HypeBreak";
import { GhostRise, useGhostRise } from "@/components/ghost/GhostRise";
import { HypeProofLine } from "@/components/hype/HypeProofLine";
import { hypersToDeck } from "@/lib/hype-proof";
import { mergeDecks } from "@/lib/rehype";
import { HypedBySheet } from "@/components/hype/HypedBySheet";
import type { HypeProof } from "@/lib/hype-proof";
import { VerifiedBadge } from "@/components/ui/VerifiedBadge";
import { AvatarFrame } from "@/components/ui/AvatarFrame";
import { HyperStar } from "@/components/ui/HyperStar";
import { MutualHyperBadge } from "@/components/ui/MutualHyperBadge";
import { FollowButton } from "@/components/profile/FollowButton";
import { formatCount } from "@/lib/format";
import { haptics } from "@/lib/haptics";
import { altFor, postSlots, type PostSlot } from "@/lib/post-media";
import { OptimizedImage } from "@/components/ui/OptimizedImage";
import { feedRatio } from "@/lib/aspect";
import { useToast } from "@/components/ui/ToastProvider";
import { TrackChip } from "@/components/music/TrackChip";
import { MusicMuteButton } from "@/components/music/MusicMuteButton";
import { parseTrack } from "@/lib/music";
import { optimistic, settle } from "@/lib/hype";
import { isRehyped, setRehype, type DeckPerson } from "@/lib/rehype";
import { useRehypeDeck } from "@/lib/use-rehype-deck";
import { RehypeDeck } from "@/components/feed/RehypeDeck";
import { RehypeReplySheet } from "@/components/feed/RehypeReplySheet";
import { RehypeCount, RehypeIcon } from "@/components/ui/RehypeIcon";
import { PollBlock, parsePoll } from "@/components/feed/PollBlock";
import { useSaveMenus } from "@/components/saved/SaveMenus";
import { CommentIcon } from "@/components/ui/CommentIcon";
import { HypeIcon } from "@/components/ui/HypeIcon";
import { LinkRow } from "@/components/feed/LinkRow";
import { CommentLine } from "@/components/feed/CommentLine";
import type { FeedComment } from "@hypefy/core/feed-comment";
import { firstPreviewable } from "@/lib/link-preview";
import { noteOwn } from "@/lib/feed-snapshot";

/**
 * How far outside the viewport a card starts loading its rehype deck.
 *
 * Generous enough that the faces are there by the time the card is, and
 * small enough that a feed of a hundred mounted cards does not ask about
 * ninety of them. The chat thread arms its videos on the same margin.
 */
const DECK_MARGIN = "200px";

export type FeedPost = {
  id: string;
  user_id: string;
  caption: string | null;
  body: string | null;
  image_url: string | null;
  image_urls?: string[];
  /** The ordered slots, which may include a clip. Validated by postSlots. */
  media?: unknown;
  /** width / height chosen in the composer. Null on posts made before 0035
   *  and on text-only posts — those keep rendering square, which is the shape
   *  they were actually composed and cropped at. */
  aspect_ratio?: number | null;
  hashtags: string[];
  mentions: string[];
  hype_count: number;
  comment_count: number;
  created_at: string;
  profiles: {
    id: string | null;
    display_name: string | null;
    username: string | null;
    avatar_hue: number | null;
    avatar_url?: string | null;
    profile_tags: string[] | null;
    is_verified?: boolean | null;
    is_premium?: boolean | null;
    name_font?: string | null;
    name_glow?: string | null;
    avatar_decoration?: string | null;
  } | null;
  initialHyped?: boolean;
  initialSaved?: boolean;
  /** Whether the viewer has rehyped this. Undefined means ask the database. */
  initialRehyped?: boolean;
  repost_count?: number | null;
  /** Attached song ({id,title,artist,artwork,preview} jsonb) — see src/lib/music. */
  track?: unknown;
  /** Poll ({options: string[]} jsonb) — see PollBlock. */
  poll?: unknown;
  /** The rehype this post actually reached you through, by user id. Who
   *  they are is shown by the deck on the photo, not by a line of text. */
  _repostedById?: string | null;
};

/**
 * What this post actually carries, slot by slot.
 *
 * postSlots prefers `media` and falls back to the photo columns, so a post
 * made before video existed behaves exactly as it always did — there is no
 * backfill and none is needed.
 *
 * The de-duplication the old getImages did is gone on purpose. It was
 * guarding against image_url being repeated inside image_urls, which the
 * fallback branch already avoids by choosing one or the other; applied to
 * slots it would silently drop a post that deliberately repeats a photo.
 */
function slotsFor(post: FeedPost): PostSlot[] {
  return postSlots({
    media: post.media,
    image_urls: post.image_urls ?? null,
    image_url: post.image_url ?? null,
  });
}

/**
 * One still per slot, for everything that needs a picture rather than a
 * player: the zoom viewer, the peek, the share preview.
 *
 * A video contributes its poster. A clip with no poster contributes an
 * empty string, which those callers already treat as nothing to show.
 */
function stillsOf(slots: readonly PostSlot[]): string[] {
  return slots.map((slot) => (slot.kind === "image" ? slot.url : slot.poster ?? ""));
}

/** How far a feed photo may be pinched. */
export const ZOOM_MIN = 1;
export const ZOOM_MAX = 4;

/**
 * Pinch ratio, clamped.
 *
 * Floored at 1 rather than allowed below: shrinking the photo inside its own
 * frame leaves a gap in the card, which reads as a rendering fault rather
 * than as zooming out. Guarded against a zero starting gap, which would put
 * NaN into a transform and blank the image.
 */
/**
 * Does this post's photo own a sideways drag?
 *
 * Only when there is somewhere to go: a post with two or more photos moves
 * between them. On a post with one, a sideways drag is nobody's — so it goes
 * back to the tab swipe, which is what a sideways drag means everywhere else
 * in the app. Before this, every post swallowed it and a single-photo post
 * was a dead patch of screen you could not swipe off.
 */
export function ownsSwipe(imageCount: number): boolean {
  return imageCount > 1;
}

export function clampZoom(ratio: number): number {
  if (!Number.isFinite(ratio)) return ZOOM_MIN;
  return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, ratio));
}

function FeedCardInner({
  post,
  currentUserId,
  initialIsHyper,
  initialIsMutualHyper,
  initialFollowing,
  initialRequested,
  focusCommentId = null,
  initialSlide = 0,
  showId,
  proof,
  topComment,
  priority,
}: {
  post: FeedPost;
  currentUserId: string;
  /**
   * The author's live Show, if they have one.
   *
   * Their face then opens it instead of their profile — the same rule the
   * profile page's own avatar follows, and the same entry point the ring at
   * the top of the feed uses.
   */
  showId?: string;
  /** Who of your people hyped this, fetched once for the whole feed page. */
  proof?: HypeProof;
  /**
   * The one comment shown under the post (his note 7), fetched once for the
   * whole feed page like `proof`. Undefined on a standalone card, which
   * shows no line: on a post's own page the comments are already below it.
   */
  topComment?: FeedComment;
  /** Hyper status resolved by the parent (FeedList) — skips a per-card query.
   *  Undefined for standalone cards (post page, profile viewer), which self-fetch. */
  initialIsHyper?: boolean;
  initialIsMutualHyper?: boolean;
  /**
   * Whether you already follow the author, resolved by the parent the
   * same way hyper status is — one query for the page rather than one
   * per card. Undefined on a standalone card, which self-fetches.
   */
  initialFollowing?: boolean;
  /** A request sent to a private account and not yet answered. */
  initialRequested?: boolean;
  /**
   * Open comments on mount, landing on this one. Passed only by /p/[postId]
   * from ?comment= in the URL, so a "replied to your comment" notification
   * has somewhere to point — a comment was not a place before this.
   */
  focusCommentId?: string | null;
  /**
   * Which photo to open on. Passed only by /p/[postId] from ?slide= in the
   * URL, so a shared photo opens on that photo and not on the first.
   */
  initialSlide?: number;
  /**
   * This card's first photo is the page's largest contentful paint. Set by
   * FeedList for the first card only: every other image stays lazy, and
   * marking more than one defeats the point by making the browser race them.
   */
  priority?: boolean;
}) {
  const supabase = createClient();
  const slots = slotsFor(post);
  const images = stillsOf(slots);

  // Resolve the current user ourselves when the parent didn't pass one,
  // so hype/save work on every surface (profile modal, search, discover...).
  const [uid, setUid] = useState(currentUserId);

  const [hypedBySheet, setHypedBySheet] = useState(false);
  const [hyped, setHyped] = useState(post.initialHyped ?? false);
  const [hypeCount, setHypeCount] = useState(post.hype_count);
  const [hypePending, setHypePending] = useState(false);
  const ghostRise = useGhostRise("post", post.id);
  const [hypeBurst, setHypeBurst] = useState(false);
  const [showParticles, setShowParticles] = useState(false);
  /** Un-hyping: the star snaps in two and the halves fall. */
  const [hypeBreak, setHypeBreak] = useState(false);
  const [saveBurst, setSaveBurst] = useState(false);

  const [saved, setSaved] = useState(post.initialSaved ?? false);
  const [rehyped, setRehyped] = useState(post.initialRehyped ?? false);
  const [rehypeCount, setRehypeCount] = useState(post.repost_count ?? 0);
  const [rehypePending, setRehypePending] = useState(false);
  const [rehypePulse, setRehypePulse] = useState(0);
  /** The deck on the photo: who rehyped this, ranked for you, and you once you have. */
  /**
   * Whether this card is close enough to the screen to ask who rehyped it.
   *
   * `useRehypeDeck` takes this flag for exactly this reason — "enabled lets a
   * feed load only what is on or near the screen" — and this card was the one
   * caller that never passed it. Both Shot paths gate theirs. So a feed page
   * mounted twenty cards and all twenty asked at once, before anyone had
   * scrolled to any of them.
   *
   * Measured: rehype_deck was called 29,475 times at a mean of 112ms, with a
   * maximum of 7.9 seconds and a standard deviation of 507ms — against a
   * minimum of 1.3ms and no disk reads. A second entry in pg_stat_statements
   * with a different parameter shape, and no burst behind it, ran at 1.5ms.
   * The query was never slow; twenty copies of it arriving together were.
   *
   * Decided in the initialiser rather than the effect for the same reason as
   * ChatVideo: a browser with no observer must still show its faces, nothing
   * should set state in an effect body, and the `window` half keeps the
   * server's answer false so it does not fetch during SSR.
   */
  const [deckNear, setDeckNear] = useState(
    () => typeof window !== "undefined" && typeof IntersectionObserver === "undefined",
  );
  const seated = useRehypeDeck("post", post.id, uid, rehyped, deckNear);
  /**
   * The three faces this post shows: who passed it on, then who you follow
   * that hyped it. One row rather than two — six faces on a photograph read
   * as clutter rather than as people.
   */
  const faces = useMemo(
    () => mergeDecks(seated, hypersToDeck(proof?.previewers ?? [], uid)),
    [seated, proof, uid],
  );
  /** Whose rehype you tapped, and are about to reply to. */
  const [replyTo, setReplyTo] = useState<DeckPerson | null>(null);
  const [savePending, setSavePending] = useState(false);

  const [imgIdx, setImgIdx] = useState(() =>
    Math.min(Math.max(Math.trunc(initialSlide) || 0, 0), Math.max(images.length - 1, 0)),
  );
  // JS-controlled swipe: one image per gesture, no native scroll momentum
  /** The card itself, so an attached song plays with the post. */
  const cardRef = useRef<HTMLElement>(null);

  // Arms `deckNear` above, once, when the card comes within DECK_MARGIN.
  useEffect(() => {
    if (deckNear) return;
    const el = cardRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setDeckNear(true);
      },
      { rootMargin: DECK_MARGIN },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [deckNear]);
  const galleryTouchStartX = useRef(0);
  const galleryTouchStartY = useRef(0);
  /** When the finger landed, and whether it has since moved like a scroll. */
  const galleryTouchStartAt = useRef(0);
  const galleryMoved = useRef(false);
  const galleryIsTouchEvent = useRef(false);

  /**
   * Five gestures share this one element, so the guards below ARE the design:
   *
   *   tap            → nothing (kept for the desktop click path)
   *   double-tap     → Hype
   *   swipe sideways → next / previous image
   *   hold           → peek: the photo lifts and STAYS, until tapped away
   *   pinch          → the photo itself grows past the card's borders;
   *                    zoom and pan, springing back on release
   *
   * Hold and pinch are deliberately different answers. Holding asks "what is
   * that?" and wants the whole picture for a second; pinching asks "what is
   * in the corner of it?" and wants to steer. Sending both to the same
   * full-screen viewer, as this did, answered neither well.
   *
   * The corner expand button is gone from touch as a result — it was always
   * visible, sat on top of the photo it existed to reveal, and had to be hit
   * exactly.
   */
  const HOLD_MS = 350;
  /** Movement that means "swiping", not "holding". */
  const HOLD_SLOP_PX = 10;
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** A hold or pinch happened; the release that follows is not a tap. */
  const gestureConsumed = useRef(false);
  const [peekSrc, setPeekSrc] = useState<string | null>(null);

  /** Live pinch transform. Identity when idle, so nothing is composited. */
  const [pinch, setPinch] = useState({ scale: 1, x: 0, y: 0 });
  const [pinching, setPinching] = useState(false);
/**
   * The photo is zoomed, or on its way back from being zoomed.
   *
   * It used to be a rect, because the zoom was a copy of the photo
   * portalled over the card and the copy had to be placed exactly on top
   * of the original. It is not a copy any more — the photo in the post is
   * the thing that grows — so all that is left to know is whether to
   * relax what would otherwise clip it.
   */
  const [zooming, setZooming] = useState(false);
  const galleryRef = useRef<HTMLDivElement | null>(null);
  /** The virtualisation wrapper, while it is being held open. */
  const uncontained = useRef<HTMLElement | null>(null);

  /**
   * Let the photo out of the card, and put it back.
   *
   * The feed virtualises with `content-visibility: auto`, which implies
   * paint containment: the wrapper clips its contents to its own box
   * whatever the gallery inside it asks for, and raising z-index does not
   * help because a contained ancestor is the end of the line. That is why
   * this used to be done with a copy in a portal.
   *
   * It does not have to be. The containment belongs to one ancestor and
   * is only there to skip work for cards nobody is looking at — and the
   * card being pinched is, by definition, the one card on screen. So it
   * is turned off for the length of the gesture and turned back on after.
   * Nothing moves when it goes: contain-intrinsic-size only stands in for
   * a subtree that is being skipped, and this one is not.
   */
  function letPhotoOut(open: boolean) {
    if (open) {
      let el: HTMLElement | null = galleryRef.current?.parentElement ?? null;
      while (el && getComputedStyle(el).contentVisibility !== "auto") el = el.parentElement;
      uncontained.current = el;
    }
    const el = uncontained.current;
    if (!el) return;
    el.style.contentVisibility = open ? "visible" : "";
    if (!open) uncontained.current = null;
  }
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pinchFrom = useRef<{
    dist: number;
    midX: number;
    midY: number;
  } | null>(null);

  function clearHold() {
    if (holdTimer.current) {
      clearTimeout(holdTimer.current);
      holdTimer.current = null;
    }
  }

  /**
   * Two fingers, from a React event or a native one.
   *
   * It has to be both: a pinch that begins on the gallery is tracked on
   * the window from then on, because at 4x the fingers are nowhere near
   * the element they started on.
   */
  type Pointers = { length: number; [index: number]: { clientX: number; clientY: number } };

  function twoFingerState(t: Pointers) {
    return {
      dist: Math.hypot(
        t[0].clientX - t[1].clientX,
        t[0].clientY - t[1].clientY
      ),
      midX: (t[0].clientX + t[1].clientX) / 2,
      midY: (t[0].clientY + t[1].clientY) / 2,
    };
  }

  /** What the page's overflow was before a pinch locked it. */
  const pageLock = useRef<{ html: string; body: string } | null>(null);

  /**
   * Hold the feed still for the length of the pinch.
   *
   * The gallery is touch-action: pan-y so a finger on a photo still
   * scrolls the feed, and that permission covers two fingers as well —
   * Chrome scrolls them on the compositor, before any handler is asked,
   * so cancelling the move cannot stop it. The page slid away underneath
   * while the photo was being zoomed on top of it. Taking the scroll off
   * the page for the gesture is the only thing that reaches a scroll
   * already handed to the compositor; the same pair PostPeek uses, and
   * the position survives it.
   */
  function lockPage(on: boolean) {
    const html = document.documentElement;
    if (on) {
      if (pageLock.current) return;
      pageLock.current = { html: html.style.overflow, body: document.body.style.overflow };
      html.style.overflow = "hidden";
      document.body.style.overflow = "hidden";
      return;
    }
    if (!pageLock.current) return;
    html.style.overflow = pageLock.current.html;
    document.body.style.overflow = pageLock.current.body;
    pageLock.current = null;
  }

  const pinchMove = useRef<((e: TouchEvent) => void) | null>(null);
  const pinchEnd = useRef<((e: TouchEvent) => void) | null>(null);

  /**
   * Follow the fingers on the window, not on the photo.
   *
   * Tracking through the gallery's own handlers only worked while both
   * fingers stayed over it. They do not: the photo grows to four times
   * the card, so the fingers spreading it leave almost immediately, and
   * a pinch that began on a peeked photo never touches the gallery at
   * all. The window sees every one of them.
   */
  function trackPinch() {
    stopTracking();
    const move = (e: TouchEvent) => {
      const from = pinchFrom.current;
      if (!from || e.touches.length < 2) return;
      // Two fingers here are ours. Without this the page scrolls under
      // the gesture, which touch-action: pan-y permits and which drags
      // the card out from under the photo being zoomed.
      if (e.cancelable) e.preventDefault();
      const now = twoFingerState(e.touches);
      setPinch({
        scale: clampZoom(now.dist / Math.max(1, from.dist)),
        // Pan follows the midpoint, which is what makes it steerable
        // rather than just growing from the centre.
        x: now.midX - from.midX,
        y: now.midY - from.midY,
      });
    };
    const end = (e: TouchEvent) => {
      // One finger lifted of two still leaves a finger down, but the
      // pinch is over — there is nothing left to measure a distance
      // between.
      if (e.touches.length >= 2) return;
      endPinch();
    };
    pinchMove.current = move;
    pinchEnd.current = end;
    window.addEventListener("touchmove", move, { passive: false });
    window.addEventListener("touchend", end);
    window.addEventListener("touchcancel", end);
  }

  function stopTracking() {
    if (pinchMove.current) window.removeEventListener("touchmove", pinchMove.current);
    if (pinchEnd.current) {
      window.removeEventListener("touchend", pinchEnd.current);
      window.removeEventListener("touchcancel", pinchEnd.current);
    }
    pinchMove.current = null;
    pinchEnd.current = null;
  }

  function beginPinch(t: Pointers) {
    clearHold();
    setPeekSrc(null);
    gestureConsumed.current = true;
    if (settleTimer.current) {
      clearTimeout(settleTimer.current);
      settleTimer.current = null;
    }
    letPhotoOut(true);
    lockPage(true);
    setZooming(true);
    pinchFrom.current = twoFingerState(t);
    trackPinch();
    setPinch({ scale: 1, x: 0, y: 0 });
    setPinching(true);
  }

  function endPinch() {
    // Unconditionally, before the early return. These are non-passive
    // touchmove listeners on `window` that call preventDefault, so one
    // orphaned set does not merely leak — it stops the page scrolling,
    // which is indistinguishable from a freeze. The guard below is
    // about the spring-back, not about the listeners.
    stopTracking();
    if (!pinchFrom.current) return;
    pinchFrom.current = null;
    // Straight away, not after the spring: the photo settling is no
    // reason to keep the feed from moving.
    lockPage(false);
    setPinching(false);
    // Springs back rather than staying zoomed. The photo lives in a feed —
    // leaving it parked at 3× would mean every scroll past it starts in a
    // state nobody chose, and there is no obvious way back to normal.
    setPinch({ scale: 1, x: 0, y: 0 });
    // Held one beat past the spring, so the card does not close around
    // the photo mid-animation — clipping it on release makes it snap
    // rather than settle.
    settleTimer.current = setTimeout(() => {
      settleTimer.current = null;
      letPhotoOut(false);
      setZooming(false);
    }, 260);
  }

  useEffect(
    () => () => {
      if (settleTimer.current) clearTimeout(settleTimer.current);
      stopTracking();
      lockPage(false);
    },
    []
  );

  /**
   * A second finger beats the peek that is already open.
   *
   * Resting two fingers on a photo and then spreading them is an
   * ordinary way to pinch, and it takes longer than the 350ms hold — so
   * the peek would open first, and because it is a full-screen portal
   * the second finger landed on it rather than on the gallery. The
   * pinch never started: you got a copy of the photo sitting over the
   * post, and no zoom, which is exactly what a pinch is not for.
   *
   * On the window, because by now the fingers are on the peek.
   */
  useEffect(() => {
    if (!peekSrc) return;
    const onStart = (e: TouchEvent) => {
      if (e.touches.length < 2) return;
      setPeekSrc(null);
      beginPinch(e.touches);
    };
    window.addEventListener("touchstart", onStart);
    return () => window.removeEventListener("touchstart", onStart);
    // beginPinch closes over state setters and refs only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peekSrc]);

  function onGalleryTouchStart(e: React.TouchEvent) {
    // Something is open over the post — the share row, a sheet. The finger
    // that opened it started here, so its moves still arrive at the gallery
    // unless it is told to let them go.
    if (overlayCount() > 0) return;
    galleryIsTouchEvent.current = true;
    gestureConsumed.current = false;
    clearHold();

    if (e.touches.length > 1) {
      beginPinch(e.touches);
      return;
    }

    galleryTouchStartX.current = e.touches[0].clientX;
    galleryTouchStartY.current = e.touches[0].clientY;
    galleryTouchStartAt.current = e.timeStamp;
    galleryMoved.current = false;
    holdTimer.current = setTimeout(() => {
      holdTimer.current = null;
      gestureConsumed.current = true;
      haptics.select();
      setPeekSrc(images[imgIdx] ?? null);
    }, HOLD_MS);
  }

  function onGalleryTouchMove(e: React.TouchEvent) {
    if (overlayCount() > 0) return;
    if (e.touches.length > 1) {
      // A second finger can land after the first — start the pinch from
      // wherever they are now, not from the single-finger origin. The
      // window takes it from there.
      if (!pinchFrom.current) beginPinch(e.touches);
      return;
    }

    if (gestureConsumed.current) return;
    const dx = Math.abs(e.touches[0].clientX - galleryTouchStartX.current);
    const dy = Math.abs(e.touches[0].clientY - galleryTouchStartY.current);
    // Either axis: sideways is a swipe between images, vertical is the feed
    // scrolling past. Neither should still be arming a hold.
    if (dx > HOLD_SLOP_PX || dy > HOLD_SLOP_PX) {
      clearHold();
      galleryMoved.current = true;
    }
  }

  function onGalleryTouchEnd(e: React.TouchEvent) {
    clearHold();
    // Lifting one finger of two ends the pinch; the remaining finger must not
    // then be read as a swipe from wherever it happens to be.
    if (pinchFrom.current) {
      endPinch();
      return;
    }
    if (gestureConsumed.current) {
      gestureConsumed.current = false;
      // Deliberately does NOT close the peek: it stays until tapped.
      return;
    }

    const dx = galleryTouchStartX.current - e.changedTouches[0].clientX;
    const dy = galleryTouchStartY.current - e.changedTouches[0].clientY;
    if (ownsSwipe(images.length) && Math.abs(dx) >= 30 && Math.abs(dx) > Math.abs(dy)) {
      // Swipe detected — advance exactly ONE image regardless of velocity
      setImgIdx((i) =>
        dx > 0 ? Math.min(i + 1, images.length - 1) : Math.max(i - 1, 0)
      );
    } else if (
      // A tap is a touch that stayed put and lifted quickly. Anything that
      // moved was the feed scrolling — two quick flicks up used to count as a
      // double-tap and hype whatever photo was under your thumb.
      !galleryMoved.current &&
      Math.abs(dx) < HOLD_SLOP_PX &&
      Math.abs(dy) < HOLD_SLOP_PX &&
      e.timeStamp - galleryTouchStartAt.current < 250
    ) {
      handleImageTap(e.changedTouches[0].clientX, e.changedTouches[0].clientY, e.timeStamp);
    }
  }
  function onGalleryTouchCancel() {
    clearHold();
    endPinch();
    gestureConsumed.current = false;
    setPeekSrc(null);
  }
  function onGalleryClick(e: React.MouseEvent) {
    // On touch devices onTouchEnd already handled the tap; skip click synthesis.
    if (galleryIsTouchEvent.current) return;
    handleImageTap(e.clientX, e.clientY, e.timeStamp); // desktop mouse click
  }
  function onGalleryContextMenu(e: React.MouseEvent) {
    // A long press on an image raises the WebView's own save/copy callout,
    // which would land on top of the viewer we just opened.
    e.preventDefault();
  }
  const showToast = useToast();
  // The bookmark: a tap saves and drops down the folders, a hold fans them
  // out, and the very first save explains the hold (see useSaveMenus).
  const saveButton = useRef<HTMLButtonElement>(null);
  const saveMenus = useSaveMenus({
    button: saveButton,
    target: { post: post.id },
    userId: uid,
    saved,
    setSaved,
    persist: persistSave,
    onSignedOut: () => showToast("Sign in to save"),
    iconSize: 21,
  });
  // A ?comment= link opens the sheet itself — landing on the post with the
  // comments closed is the same dead end the notification already had.
  const [commentsOpen, setCommentsOpen] = useState(!!focusCommentId);
  // Spent once. Reopening comments by hand later should not drag you back to
  // whichever comment the notification was about.
  const [focusId, setFocusId] = useState(focusCommentId);
  const [commentCount, setCommentCount] = useState(post.comment_count);
  const [shareOpen, setShareOpen] = useState(false);
  /**
   * Whether each sheet has ever been opened on this card.
   *
   * They used to be mounted always, just with open={false} — so
   * CommentsSheet (1,426 lines) and ShareSheet (796) sat in the chunk
   * every feed card pulled, whether or not anyone tapped either.
   * Mounting is deferred to the first open and then kept: a sheet that
   * unmounts on close cannot animate out.
   */
  const [commentsUsed, setCommentsUsed] = useState(!!focusCommentId);
  const [shareUsed, setShareUsed] = useState(false);

  function openComments() {
    setCommentsUsed(true);
    setCommentsOpen(true);
  }
  function openShare() {
    setShareUsed(true);
    setShareOpen(true);
  }
  const [actionsOpen, setActionsOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const [zoomOpen, setZoomOpen] = useState(false);
  const [liveCaption, setLiveCaption] = useState(post.caption);
  const [liveBody, setLiveBody] = useState(post.body);
  const captionLink = firstPreviewable(liveCaption) ?? firstPreviewable(liveBody);
  const [isHyper, setIsHyper] = useState(initialIsHyper ?? false);
  const [isMutualHyper, setIsMutualHyper] = useState(
    initialIsMutualHyper ?? false
  );
  const postTrack = parseTrack(post.track);
  const postPoll = parsePoll(post.poll);

  // -Infinity, not 0: the times are the events own, counted from when the
  // page opened, so a first tap in the first 300ms of that would otherwise
  // read as the second half of a double-tap and hype the post.
  const lastTapRef = useRef({ at: -Infinity, x: 0, y: 0 });

  // What Back puts on this post if the feed is resumed (lib/feed-snapshot):
  // the feed's own copy still carries the state it was fetched with.
  useEffect(() => {
    noteOwn(post.id, { hyped, saved });
  }, [post.id, hyped, saved]);

  // â”€â”€ Self-sync: resolve user + fetch hype/save/comment state â”€â”€
  useEffect(() => {
    let active = true;
    async function sync() {
      let id = uid;
      if (!id) {
        const { data } = await supabase.auth.getUser();
        id = data.user?.id ?? "";
        if (active && id) setUid(id);
      }
      if (!id) return;

      // Always re-fetch the authoritative hype count + comment count
      const [hypeRow, savedRow, countRow, rehypedNow] = await Promise.all([
        post.initialHyped === undefined
          ? supabase
              .from("hypes")
              .select("id")
              .eq("user_id", id)
              .eq("target_type", "post")
              .eq("target_id", post.id)
              .maybeSingle()
          : Promise.resolve({ data: post.initialHyped ? { id: "x" } : null }),
        post.initialSaved === undefined
          ? supabase
              .from("saved_posts")
              .select("id")
              .eq("user_id", id)
              .eq("post_id", post.id)
              .maybeSingle()
          : Promise.resolve({ data: post.initialSaved ? { id: "x" } : null }),
        supabase
          .from("posts")
          .select("hype_count, comment_count, repost_count")
          .eq("id", post.id)
          .maybeSingle(),
        post.initialRehyped === undefined
          ? isRehyped(supabase as never, id, "post", post.id)
          : Promise.resolve(post.initialRehyped),
      ]);

      if (!active) return;
      setHyped(!!hypeRow.data);
      setSaved(!!savedRow.data);
      setRehyped(rehypedNow);
      if (countRow.data) {
        setHypeCount(countRow.data.hype_count ?? post.hype_count);
        setCommentCount(countRow.data.comment_count ?? post.comment_count);
        setRehypeCount((countRow.data as { repost_count?: number | null }).repost_count ?? 0);
      }
    }
    sync();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [post.id]);

  // ── Hyper relationship: does the viewer have this author as a Hyper,
  // and is it mutual (they've added the viewer back too)? Re-run after the
  // ··· menu's "Add/Remove Hyper" action so the badge updates immediately.
  const syncHyperRef = useRef<() => void>(() => {});
  useEffect(() => {
    let active = true;
    async function syncHyper() {
      let id = uid;
      if (!id) {
        const { data } = await supabase.auth.getUser();
        id = data.user?.id ?? "";
      }
      if (!id || id === post.user_id) return;
      const { data } = await supabase
        .from("close_friends")
        .select("user_id, friend_id")
        .or(
          `and(user_id.eq.${id},friend_id.eq.${post.user_id}),and(user_id.eq.${post.user_id},friend_id.eq.${id})`
        );
      if (!active) return;
      const rows = data ?? [];
      const iAdded = rows.some(
        (r: any) => r.user_id === id && r.friend_id === post.user_id
      );
      const theyAdded = rows.some(
        (r: any) => r.user_id === post.user_id && r.friend_id === id
      );
      setIsHyper(iAdded);
      setIsMutualHyper(iAdded && theyAdded);
    }
    syncHyperRef.current = syncHyper;
    // Parent (FeedList) already resolved the status for feed cards — only
    // self-fetch for standalone cards. The ref still lets the ⋯ menu re-sync.
    if (initialIsHyper === undefined) syncHyper();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [post.id, uid]);

  /**
   * Do you follow the author?
   *
   * Resolved by the parent for feed cards and fetched here for the
   * standalone ones — the post page, the profile viewer — exactly as
   * hyper status is. Two rows at most, and only when nobody has
   * answered already.
   */
  const [following, setFollowing] = useState(initialFollowing ?? false);
  const [requested, setRequested] = useState(initialRequested ?? false);
  useEffect(() => {
    if (initialFollowing !== undefined) return;
    if (!uid || uid === post.user_id) return;
    let active = true;
    void (async () => {
      const [{ data: f }, { data: r }] = await Promise.all([
        supabase.from("follows").select("id").eq("follower_id", uid).eq("following_id", post.user_id).maybeSingle(),
        supabase.from("follow_requests").select("target_id").eq("requester_id", uid).eq("target_id", post.user_id).maybeSingle(),
      ]);
      if (!active) return;
      setFollowing(!!f);
      setRequested(!!r);
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, post.user_id, initialFollowing]);

  const profile = post.profiles;
  const name = profile?.display_name ?? profile?.username ?? "User";
  const username = profile?.username;
  const hue = profile?.avatar_hue ?? 280;
  const profileHref =
    post.user_id === uid ? "/profile" : username ? `/u/${username}` : "#";

  /** Reshare to your followers, or take it back. Optimistic, rolled back on failure. */
  async function toggleRehype() {
    if (rehypePending) return;
    if (!uid) {
      showToast("Sign in to rehype");
      return;
    }
    const prev = rehyped;
    const prevCount = rehypeCount;
    setRehypePending(true);
    // The deck follows this at once: your face takes its seat, or leaves it.
    setRehyped(!prev);
    setRehypePulse((p) => p + 1);
    setRehypeCount((c) => Math.max(0, c + (prev ? -1 : 1)));
    if (prev) haptics.tap();
    else haptics.success();

    // Whose rehype put this post in front of you — known exactly when the feed
    // surfaced it through one, and nothing otherwise. Never a guess: a route
    // built on a guess would show a path the post did not take.
    const via = prev ? null : (post._repostedById ?? null);
    const res = await setRehype(supabase as never, uid, "post", post.id, !prev, via);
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
        ? "Posts from private accounts can't be rehyped."
        : prev
          ? "Couldn't undo that. Try again."
          : "Couldn't rehype. Try again.",
      "error",
    );
  }

  async function toggleHype() {
    if (hypePending) return;
    if (!uid) {
      showToast("Sign in to hype");
      return;
    }
    const prev = hyped,
      prevCount = hypeCount;
    setHypePending(true);
    // The optimistic step comes from @hypefy/core/hype, which the phone
    // uses too. It floors the count at zero: this column is denormalised
    // and the feed read it seconds ago, so un-hyping from a stale 0 would
    // otherwise show -1.
    const guess = optimistic({ hyped: prev, count: prevCount });
    setHyped(guess.hyped);
    setHypeCount(guess.count);
    if (!prev) {
      haptics.success();
      setHypeBurst(true);
      setShowParticles(true);
      setTimeout(() => setHypeBurst(false), 380);
      setTimeout(() => setShowParticles(false), 640);
    } else {
      // Taking it back used to be silent, which made the destructive half of
      // the toggle the one with no feedback.
      haptics.tap();
      setHypeBreak(true);
      setTimeout(() => setHypeBreak(false), 520);
    }
    try {
      const { data, error } = await supabase.rpc("toggle_hype", {
        p_target_type: "post",
        p_target_id: post.id,
        p_owner_id: post.user_id,
      });
      if (error) throw error;
      // The server's answer wins; when it cannot be read the optimistic
      // state stands, because the write itself did succeed.
      const next = settle(guess, data);
      setHyped(next.hyped);
      setHypeCount(next.count);
      // Was this one placed for you? Asked after every hype; see GhostRise.
      if (next.hyped) void ghostRise.ask();
      if (next.hyped) didFirstThing();
    } catch {
      setHyped(prev);
      setHypeCount(prevCount);
      showToast("Couldn't hype. Try again.", "error");
    } finally {
      setHypePending(false);
    }
  }

  // Double-tap to Hype -- only ever ADDS a hype, never removes one.
  function playBurst() {
    setHypeBurst(true);
    setShowParticles(true);
    setTimeout(() => setHypeBurst(false), 380);
    setTimeout(() => setShowParticles(false), 640);
  }

  /**
   * The time comes from the event, not the clock: the tap that decides a
   * double-tap is read out of the event that caused it, and reading the clock
   * inside a function declared during render is a different thing to reason
   * about.
   */
  function handleImageTap(x = 0, y = 0, at = 0) {
    const now = at;
    const last = lastTapRef.current;
    // Both taps close together in time AND on the same spot.
    if (now - last.at < 300 && Math.hypot(x - last.x, y - last.y) < 40) {
      if (!hyped && !hypePending) {
        toggleHype(); // hypes (burst handled inside)
      } else {
        playBurst(); // already hyped â†’ replay heart, do NOT unhype
      }
    }
    lastTapRef.current = { at: now, x, y };
  }

  /** Save or unsave for real; resolves whether it worked. No success toast:
   *  the bookmark filling in, and the menu over it, say so. */
  async function persistSave(next: boolean): Promise<boolean> {
    if (savePending || !uid) return false;
    const prev = saved;
    setSavePending(true);
    setSaved(next);
    haptics.select();
    if (next) {
      setSaveBurst(true);
      setTimeout(() => setSaveBurst(false), 360);
    }
    const { error } = next
      ? await supabase.from("saved_posts").insert({ user_id: uid, post_id: post.id })
      : await supabase.from("saved_posts").delete().eq("user_id", uid).eq("post_id", post.id);
    setSavePending(false);
    // Already saved is what a save wanted.
    if (error && !(next && /duplicate|unique/i.test(error.message))) {
      setSaved(prev);
      showToast(next ? "Couldn't save" : "Couldn't unsave", "error");
      return false;
    }
    return true;
  }

  /** The plain toggle, for the full-screen peek, which has no room for menus. */
  async function toggleSave() {
    if (!uid) return showToast("Sign in to save");
    const next = !saved;
    if (await persistSave(next)) showToast(next ? "Added to Library" : "Removed", next ? "success" : undefined);
  }

  if (deleted) return null;

  /**
   * The post's own words, and its poll.
   *
   * Both are part of what was posted, so both belong above the row of
   * buttons, as the photo does. With a photo they stay underneath it, in the
   * place everyone reads a caption. Without one, the audit found the buttons
   * first and the words after them, past the gap where the photo would have
   * been, and the poll below the buttons on every post that had one.
   */
  const words = (liveCaption || liveBody) ? (
    <ExpandableText className="px-4 pt-2 text-sm leading-snug" clampClass="line-clamp-2">
      {liveCaption && (
        <p>
          <Link href={profileHref} className="font-semibold hover:underline">
            {username ? `@${username}` : name}
          </Link>{" "}
          <RichPostText text={liveCaption} />
        </p>
      )}
      {liveBody && (
        <p className="mt-1 text-foreground/85">
          <RichPostText text={liveBody} />
        </p>
      )}
    </ExpandableText>
  ) : null;

  const poll = postPoll ? (
    <PollBlock postId={post.id} poll={postPoll} currentUserId={uid} isOwn={uid === post.user_id} />
  ) : null;

  return (
    <article ref={cardRef} className="relative border-b border-border/50 pb-3">
      {/* Telemetry only — records that this card was actually on screen.
          Nothing reads it yet; it exists so there is history to rank with
          later. Skips the author's own posts. */}
      {post.user_id !== uid && (
        <FeedImpression postId={post.id} viewerId={uid} />
      )}
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-3">
        {/* Their face takes you to them: their Show while one is live,
            otherwise their profile. It used to open their avatar full-screen,
            which is a photo of a person where you expected the person. */}
        <Link
          href={showId ? `/shows/${showId}` : profileHref}
          aria-label={showId ? `Watch ${name}'s Show` : `${name}'s profile`}
          className="shrink-0 transition-transform active:scale-95"
        >
          <AvatarFrame wearer={profile} size={40}>
            <Avatar
              name={name}
              hue={hue}
              size={40}
              src={profile?.avatar_url ?? undefined}
            />
          </AvatarFrame>
        </Link>
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <Link
            href={profileHref}
            className="flex min-w-0 text-sm font-semibold hover:underline"
          >
            {/*
              * Plain, deliberately.
              *
              * A name font and a glow are for the places a person is the
              * subject — their profile, their card, the top of a chat with
              * them. The feed is a list of other people's posts, and six
              * different faces down one scroll reads as six different
              * apps: the glow competes with the picture it sits above, and
              * Script at 14px is simply harder to read than the name is
              * worth. The cosmetics are not lost, they are just not worn
              * here.
              */}
            <span className="min-w-0 truncate">{name}</span>
          </Link>
          {profile?.is_verified && (
            <VerifiedBadge className="h-3.5 w-3.5 shrink-0" userId={post.user_id} />
          )}
          {isHyper && <HyperStar className="h-3.5 w-3.5 shrink-0" />}
          {isMutualHyper && <MutualHyperBadge />}
          <span className="ml-1 text-xs text-faint">
            · {timeAgoShort(post.created_at)}
          </span>
        </div>
        {/* Follow, beside the ⋯ rather than inside it.

            Never on your own post: there is nothing to follow, and a
            disabled button there would only ask to be pressed. The
            button keeps itself in step with every other copy of itself
            through FollowButton's own window event, so following
            somebody from one of their posts updates the rest of their
            posts in the feed without a refetch.

            Gone once you follow, which the audit found on nearly every
            post in a feed largely made of people you follow: a box that
            says what you already know, on every card. A request still
            shows, because it can be taken back. Unfollowing lives in the
            ⋯ menu. */}
        {uid && uid !== post.user_id && (!following || requested) && (
          <FollowButton
            targetUserId={post.user_id}
            targetUsername={profile?.username ?? null}
            currentUserId={uid}
            initialFollowing={following}
            initialRequested={requested}
            variant="mini"
            hollow
            className="-mr-0.5 shrink-0"
          />
        )}

        {/* THREE DOTS -- fully functional */}
        <button
          type="button"
          aria-label="More"
          onClick={() => setActionsOpen(true)}
          className="-mr-1 flex h-10 w-10 items-center justify-center rounded-full text-muted hover:bg-white/5"
        >
          <MoreHorizontal size={20} />
        </button>
      </div>

      {/* Image gallery -- swipe/scroll between images; double-tap to Hype */}
      {images.length > 0 && (
        <div className="relative">
        <div
          ref={galleryRef}
          className="group relative mx-4 overflow-hidden rounded-2xl"
          // Tells SwipeNav this element owns its sideways drags. It is
          // overflow-hidden with a JS transform, so nothing about its computed
          // style identifies it as a carousel — without this, swiping between
          // a post's photos was read as a tab swipe and landed you in
          // Messages. Only when there are photos to move between: see
          // ownsSwipe.
          {...(ownsSwipe(images.length) ? { "data-hswipe": "" } : {})}
          onTouchStart={onGalleryTouchStart}
          onTouchMove={onGalleryTouchMove}
          onTouchEnd={onGalleryTouchEnd}
          onTouchCancel={onGalleryTouchCancel}
          onContextMenu={onGalleryContextMenu}
          onClick={onGalleryClick}
          // pan-y keeps the feed scrolling under the photo while taking the
          // browser's own pinch-to-zoom off the table, so two fingers here
          // mean our gesture rather than zooming the whole page.
          style={{
            touchAction: "pan-y",
            WebkitTouchCallout: "none",
            WebkitUserSelect: "none",
            userSelect: "none",
            // Only while zoomed. The rest of the time the carousel needs
            // its clip, or the next photo in the strip shows beside this
            // one, and the card needs to stay flat in the stack.
            ...(zooming
              ? { overflow: "visible", zIndex: 60, borderRadius: 16 }
              : null),
          }}
        >
          {/* The backdrop, dimming everything the photo is growing over.
              A child of the gallery rather than a portal, so it sits in
              the same stacking context as the photo: above every other
              card, below this one. It fades in with the zoom rather than
              snapping on, so a gentle pinch does not flash the screen
              dark for a gesture that was barely a gesture. */}
          {zooming && (
            <div
              aria-hidden
              className="pointer-events-none fixed inset-0 bg-black"
              style={{
                opacity: Math.min(Math.max(pinch.scale - 1, 0) / 1.2, 1) * 0.72,
                transition: pinching ? "none" : "opacity 240ms ease-out",
              }}
            />
          )}

          {/* Transform-based slide — no native scroll so velocity cannot skip frames */}
          <div
            className="flex transition-transform duration-300 ease-out will-change-transform"
            style={{ transform: `translateX(-${imgIdx * 100}%)` }}
          >
            {slots.map((slot, i) => (
              // Frame the post in the shape it was composed at, within the
              // shapes the feed draws (see feedRatio). This was hardcoded to
              // aspect-square, so a 3:4 or 16:9 post got cropped a second time
              // back to a square and the composer's picker did nothing; then it
              // honoured the stored ratio exactly, and a 0.4 screenshot took
              // two and a half screens on its own.
              <div
                key={i}
                className="relative w-full shrink-0 select-none"
                style={{
                  aspectRatio: String(feedRatio(post.aspect_ratio)),
                  // The one being pinched carries the gesture. The others
                  // are hidden for its duration: with the gallery's clip
                  // off they would otherwise spill out beside it.
                  ...(zooming && i !== imgIdx ? { visibility: "hidden" as const } : null),
                  ...(zooming && i === imgIdx
                    ? {
                        zIndex: 1,
                        transform: `translate3d(${pinch.x}px, ${pinch.y}px, 0) scale(${pinch.scale})`,
                        // Tracks the fingers exactly while they are down;
                        // springs home on its own once they leave.
                        transition: pinching
                          ? "none"
                          : "transform 240ms cubic-bezier(0.16,1,0.3,1)",
                        willChange: "transform",
                      }
                    : null),
                }}
              >
                {slot.kind === "video" ? (
                  /*
                   * Muted, looping and inline, the way the feed's Shot card
                   * plays: sound in a feed you are scrolling past is not
                   * something anybody asked for, and an unmuted autoplay is
                   * refused by the browser anyway, which would leave a
                   * frozen frame instead of a playing clip.
                   *
                   * object-contain, not cover. A post's clip is framed by
                   * the composer's aspect picker like every photo beside
                   * it, and cropping it again here would be the same
                   * mistake the Shots player just had fixed.
                   */
                  <video
                    src={slot.url}
                    poster={slot.poster ?? undefined}
                    aria-label={altFor(slots, i)}
                    className="absolute inset-0 h-full w-full bg-black object-contain"
                    muted
                    loop
                    playsInline
                    autoPlay
                    preload="metadata"
                    draggable={false}
                  />
                ) : (
                <OptimizedImage
                  src={slot.url}
                  /* What the author wrote, or the position in the post.
                     This was the caption on every photo of a carousel —
                     the same sentence ten times, describing none of them. */
                  alt={altFor(slots, i)}
                  sizes="(max-width: 480px) 100vw, 448px"
                  className="object-cover"
                  draggable={false}
                  // Only the photo actually on screen at load: the rest of
                  // the gallery is off to the side behind a swipe.
                  priority={priority && i === 0}
                />
                )}
              </div>
            ))}
          </div>

          {/* Double-tap burst (centred over the gallery) */}
          {hypeBurst && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <HypeIcon
                size={88}
                className="animate-hype-pop text-hype drop-shadow-[0_4px_20px_rgba(255,208,0,0.5)]"
                fill="currentColor"
              />
            </div>
          )}
          {showParticles && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <HypeParticles size={16} />
            </div>
          )}

          {/* The left/right arrows used to sit here, and the "2/5" counter in
              the top-right corner with them. Both were chrome parked on top of
              the photograph — two dark pills over the middle of the image and
              one over its corner, on every gallery post, permanently. Swiping
              is how anyone actually moves through these, and the dots below
              already say where you are and how many there are; tapping a dot
              still jumps straight to that image, so nothing was lost with a
              pointer either. */}

          {/* The expand button used to sit here. Hold or pinch the photo
              instead — see onGalleryTouchStart. Kept for pointer devices,
              which have neither gesture, but only while hovering, so it no
              longer covers the corner of every photo on a phone. */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setZoomOpen(true);
            }}
            aria-label="View full image"
            className="absolute bottom-2.5 right-2.5 z-10 hidden h-8 w-8 items-center justify-center rounded-full bg-black/50 text-white opacity-0 backdrop-blur-sm transition-opacity group-hover:opacity-100 hover:bg-black/70 focus-visible:opacity-100 [@media(hover:hover)]:flex"
          >
            <Maximize2 size={15} />
          </button>

          {/* Multi-image position dots. Not while zoomed: they are pinned
              to the bottom of the card and the photo has grown past them,
              so they end up floating in the middle of the picture. */}
          {images.length > 1 && !zooming && (
            <div className="absolute inset-x-0 bottom-2.5 flex justify-center gap-1.5">
              {images.map((_, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setImgIdx(i);
                  }}
                  className={`h-1.5 rounded-full transition-all ${
                    i === imgIdx ? "w-4 bg-white" : "w-1.5 bg-white/50"
                  }`}
                />
              ))}
            </div>
          )}

          {/* The speaker, in the corner of the picture the sound is
              coming from. It mutes everywhere, not only this post —
              MusicMuteButton says so the first time it is used. */}
          {postTrack && (
            <div className="absolute bottom-3 right-3 z-20">
              <MusicMuteButton onMedia />
            </div>
          )}

        </div>

          {/* Who passed this on. A sibling of the photo rather than a child:
              the photo clips what is inside it, and these faces are meant to
              be dragged off it. */}
          {/* One crowd, three seats, rehypes first. A tap goes wherever
              that face's own mark points: a rehype is something to reply
              to, a hype is a name on a list. */}
          <div className="pointer-events-none absolute bottom-3.5 left-7 z-20">
            <RehypeDeck
              seated={faces}
              bounds={galleryRef}
              onPick={(person) =>
                person.mark === "hype" ? setHypedBySheet(true) : setReplyTo(person)
              }
            />
          </div>
        </div>
      )}

      {images.length === 0 && words}
      {poll}

      {/* Actions */}
      <div className="flex items-center justify-between px-4 pt-3">
        <div className="flex items-center gap-5">
          <button
            type="button"
            onClick={toggleHype}
            disabled={hypePending}
            aria-pressed={hyped}
            aria-label="Hype"
           
            className="flex items-center gap-1.5 text-sm font-semibold tabular-nums transition-transform duration-150 active:scale-90 disabled:opacity-70"
          >
            <span className="relative">
              <HypeIcon
                size={23}
                strokeWidth={2.2}
                className={`${
                  hypeBurst
                    ? "animate-hype-burst"
                    : hypeBreak
                    ? "animate-hype-crack"
                    : ""
                } transition-colors ${hyped ? "text-hype" : "text-foreground"}`}
                fill={hyped ? "currentColor" : "none"}
              />
              {showParticles && <HypeParticles size={9} />}
              {hypeBreak && <HypeBreak size={23} />}
              {ghostRise.rising && <GhostRise size={22} />}
            </span>
            <span className={hyped ? "text-hype" : "text-foreground"}>
              {formatCount(hypeCount)}
            </span>
          </button>

          <button
            type="button"
            onClick={openComments}
            aria-label="Comments"
            className="flex items-center gap-1.5 text-sm font-semibold text-foreground transition-transform duration-150 active:scale-90"
          >
            <CommentIcon size={22} strokeWidth={2.2} />
            {formatCount(commentCount)}
          </button>

          {/* Tap opens the share sheet; hold sends straight to the people
              you share with most. */}
          <ShareButton
            postId={post.id}
            // The photo on screen goes with it, so the chat shows that one.
            slide={images.length > 1 ? imgIdx : undefined}
            onOpenSheet={openShare}
            className="flex items-center gap-1.5 text-sm font-semibold tabular-nums text-foreground transition-transform duration-150 active:scale-90"
          >
            <ShareIcon size={21} weight="bold" />
            {((post as any).share_count ?? 0) > 0 &&
              formatCount((post as any).share_count)}
          </ShareButton>
        </div>

        <div className="flex items-center gap-5">
          {/* Rehype sits with Save: both are about keeping or passing on the
            post, where Hype, Comment and Share are about reacting to it. */}
          <button
            type="button"
            onClick={toggleRehype}
            disabled={rehypePending}
            aria-pressed={rehyped}
            aria-label={rehyped ? "Rehyped. Tap to undo" : "Rehype"}
            className={`flex items-center gap-1.5 text-sm font-semibold tabular-nums transition-transform duration-150 active:scale-90 disabled:opacity-70 ${
              rehyped ? "text-accent" : "text-foreground"
            }`}
          >
            <RehypeIcon size={23} active={rehyped} pulse={rehypePulse} />
            {rehypeCount > 0 && (
              <RehypeCount value={formatCount(rehypeCount)} pulse={rehypePulse} active={rehyped} />
            )}
          </button>

          <button
            type="button"
            ref={saveButton}
           
            {...saveMenus.handlers}
            aria-label={saved ? "In your Library. Tap for playlists, hold to file" : "Save"}
            aria-haspopup="menu"
            className="text-foreground transition-transform duration-150 active:scale-90"
            // A press that starts here is a tap or a hold-and-slide, never a scroll.
            style={{ touchAction: "none", WebkitTouchCallout: "none" }}
          >
            <Bookmark
              size={21}
              strokeWidth={2.2}
              className={`${
                saveBurst ? "animate-hype-burst" : ""
              } transition-colors ${saved ? "text-accent" : ""}`}
              fill={saved ? "currentColor" : "none"}
            />
          </button>
        </div>
      </div>

      {/* Who, of the people you follow, hyped this. The count above stays
          exact but loses its weight; these two names carry the bold. */}
      {proof && (
        <div className="px-4 pt-2">
          <HypeProofLine
            previewers={proof.previewers}
            total={hypeCount}
            onOpen={() => setHypedBySheet(true)}
            // Only where no deck is on the card: with a photo, these same
            // three faces are already seated on it.
            faces={images.length === 0}
          />
        </div>
      )}
      {proof && (
        <HypedBySheet
          open={hypedBySheet}
          onClose={() => setHypedBySheet(false)}
          targetType="post"
          targetId={post.id}
          total={hypeCount}
          friendCount={proof.friendCount}
        />
      )}

      {/* Caption -- clamps long text with a more / less toggle.
          Under the photo, with the buttons above it; a post with no photo
          puts it higher, where the photo would have been. */}
      {images.length > 0 && words}

      {/* A link in the words: the slim row (design P1), first link only. */}
      {captionLink && <LinkRow url={captionLink} />}

      {/* What someone said about it, if anyone has (his note 7). */}
      {topComment && <CommentLine comment={topComment} onOpen={openComments} />}

      {/* The song, under the words.

          The disc keeps the case it had in the corner of the photo — the
          roll, and the title unrolling out from behind it — but the
          picture is left alone. It sits with the caption because a song
          is something the post says rather than something you do to it,
          which is what the row of buttons above is for.

          Watches the card, not itself: the song is the post's, so it
          starts when the post is what you are looking at, not once you
          have scrolled all the way down to the caption. */}
      {postTrack && (
        <div className="flex items-center px-4 pt-2.5">
          <TrackChip track={postTrack} autoPlayInView watch={cardRef} overlay />
        </div>
      )}



      {/* Sheets */}
      {commentsUsed && (
      <CommentsSheet
        open={commentsOpen}
        onClose={() => {
          setCommentsOpen(false);
          setFocusId(null);
        }}
        postId={post.id}
        postOwnerId={post.user_id}
        currentUserId={uid}
        onCountChange={(n) => setCommentCount(n)}
        focusCommentId={focusId}
        // The post stands above the thread and shrinks into its header as the
        // sheet is pulled up, rather than being covered by it (his notes 3
        // and 7). The photo is the one that was on screen, not the first.
        stage={{
          thumb: images[imgIdx] ?? images[0] ?? null,
          name,
          username: username ?? null,
          caption: (liveCaption || liveBody) ?? null,
          avatarHue: hue,
          avatarSrc: profile?.avatar_url ?? null,
        }}
      />
      )}

      {saveMenus.overlays}

      {shareUsed && (
      <ShareSheet
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        postId={post.id}
        imageUrls={images.length > 0 ? images : undefined}
        initialImageIdx={imgIdx}
      />
      )}

      {/* Opened by a hold and it stays. Given the card's own author, caption
          and actions so it is a post you can act on, not just a bigger photo
          you have to dismiss before you can do anything about it. */}
      {peekSrc && (
        <PostPeek
          src={peekSrc}
          aspectRatio={post.aspect_ratio}
          postId={post.id}
          author={{
            id: post.user_id,
            name,
            username: username ?? null,
            avatarUrl: profile?.avatar_url ?? null,
            hue,
            verified: !!profile?.is_verified,
            cosmetics: profile,
          }}
          caption={post.caption ?? null}
          currentUserId={uid}
          hyped={hyped}
          hypeCount={hypeCount}
          commentCount={commentCount}
          saved={saved}
          rehyped={rehyped}
          rehypeCount={rehypeCount}
          onRehype={toggleRehype}
          onHype={toggleHype}
          onComment={openComments}
          onShare={openShare}
          onSave={toggleSave}
          onClose={() => setPeekSrc(null)}
        />
      )}

      {zoomOpen && images[imgIdx] && (
        <ZoomViewer src={images[imgIdx]} onClose={() => setZoomOpen(false)} />
      )}

      <PostActionsSheet
        open={actionsOpen}
        onClose={() => setActionsOpen(false)}
        postId={post.id}
        postUserId={post.user_id}
        postUsername={username ?? null}
        currentUserId={uid}
        onHyperChange={() => syncHyperRef.current()}
        onDelete={() => setDeleted(true)}
        onRestore={() => setDeleted(false)}
        onHide={() => setDeleted(true)}
        preview={{ image: images[0] ?? null, caption: liveCaption ?? liveBody ?? null }}
        onEdit={() => setEditOpen(true)}
      />

      <EditPostSheet
        open={editOpen}
        onClose={() => setEditOpen(false)}
        postId={post.id}
        initialCaption={liveCaption}
        initialBody={liveBody}
        onSaved={(c, b) => {
          setLiveCaption(c || null);
          setLiveBody(b || null);
        }}
      />
      <RehypeReplySheet person={replyTo} kind="post" targetId={post.id} onClose={() => setReplyTo(null)} />
    </article>
  );
}

/**
 * Memoised because the feed appends rather than replaces.
 *
 * Every new page re-ran this component's render for every card
 * already on screen — content-visibility skips their layout and paint
 * but not their reconciliation. All of this component's props are
 * data: FeedList passes no inline callbacks, so a shallow comparison
 * is enough and the identities hold across an append.
 */
export const FeedCard = memo(FeedCardInner);
