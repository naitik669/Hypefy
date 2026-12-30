"use client";

import { shotSound } from "@hypefy/core/shot-playback";
import { setClipVolume } from "@/lib/clip-volume";
import { useCallback, useEffect, useMemo, useRef, useState, memo } from "react";
import Link from "next/link";
import { Play, VolumeX, Volume2, Bookmark, MoreHorizontal, Flag, Ban, ChevronRight, Link2, Share2, EyeOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { ReportSheet } from "@/components/ui/ReportSheet";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Avatar } from "@/components/ui/Avatar";
import { AvatarFrame } from "@/components/ui/AvatarFrame";
import { VerifiedBadge } from "@/components/ui/VerifiedBadge";
import { ExpandableText } from "@/components/ui/ExpandableText";
import { RichPostText } from "@/components/ui/RichPostText";
import { ShareIcon } from "@/components/ui/ShareIcon";
import { CommentsSheet } from "@/components/feed/CommentsSheet";
import { ShareSheet } from "@/components/feed/ShareSheet";
import { ShareButton } from "@/components/feed/QuickShare";
import { HypeBreak } from "@/components/feed/HypeBreak";
import { GhostRise, useGhostRise } from "@/components/ghost/GhostRise";
import { shotShows } from "@/lib/shot-settings";
import { HypeProofLine } from "@/components/hype/HypeProofLine";
import { HypedBySheet } from "@/components/hype/HypedBySheet";
import type { HypeProof } from "@/lib/hype-proof";
import { HypeParticles } from "@/components/feed/HypeParticles";
import { useToast } from "@/components/ui/ToastProvider";
import { createClient } from "@/lib/supabase/client";
import { hypeResult } from "@/lib/supabase/typed";
import { formatCount } from "@/lib/format";
import { timeAgoShort } from "@/lib/time";
import { haptics } from "@/lib/haptics";
import {
  isMuted,
  setMuted,
  subscribe,
  claimAudio,
  releaseAudio,
  ownsAudio,
} from "@/lib/shot-audio";
import type { ShotCard } from "@/lib/feed-mix";
import { BLANK_POSTER } from "@/lib/blank-poster";
import { CommentIcon } from "@/components/ui/CommentIcon";
import { RehypeCount, RehypeIcon } from "@/components/ui/RehypeIcon";
import { isRehyped, setRehype, type DeckPerson } from "@/lib/rehype";
import { useRehypeDeck } from "@/lib/use-rehype-deck";
import { RehypeDeck } from "@/components/feed/RehypeDeck";
import { RehypeReplySheet } from "@/components/feed/RehypeReplySheet";
import { PostPeek } from "@/components/feed/PostPeek";
import { useLongPress } from "@/lib/useLongPress";
import { claimPreview, parseTrack } from "@/lib/music";
import { SoundPill } from "@/components/music/SoundPill";
import { hideContent, muteUser, QUIET_COPY } from "@/lib/feed-quiet";
import { HypeIcon } from "@/components/ui/HypeIcon";

/**
 * A Shot, sitting in the post feed.
 *
 * It plays where it sits, and tapping it opens the Shots viewer at this shot.
 *
 * Autoplay in a scrolling list is genuinely expensive — battery, and mobile
 * data spent on things the reader scrolls straight past — so it is bounded on
 * every side rather than simply switched on:
 *
 *  - **Only while actually on screen.** An IntersectionObserver at 60%
 *    visibility starts it and anything less pauses it. Mounting is not
 *    watching: cards mount well before they are visible, because the feed
 *    renders ahead with content-visibility.
 *  - **Nothing loads until it is close.** preload stays "none" until the card
 *    has been near the viewport once, so passing three shots on the way down
 *    a feed does not fetch three videos.
 *  - **Muted, always.** Sound belongs to the Shots tab, where you chose to be.
 *    A feed that starts talking is a feed people close.
 *  - **It stands down** only for Save-Data and 2g-class connections. Those are
 *    about someone's money. prefers-reduced-motion USED to block it too and
 *    that was wrong: Android turns that flag on with battery saver, so a very
 *    ordinary phone setting silently disabled the whole feature.
 *  - **It retries.** A refused play() is not final — browsers and WebViews
 *    gate autoplay behind a first interaction, so the next intersection and
 *    the first touch anywhere both try again.
 *  - **The poster is the video's own `poster`**, not a separate image layered
 *    under it. A paused video showing its poster frame looks identical to a
 *    playing one that has stopped; an image standing in for a video that
 *    failed to start looks like the feature working, which is exactly how a
 *    silent failure hides.
 *
 *  - **Sound is attempted, not assumed.** A Shot is made with sound and the
 *    feed should carry it, but a video that is not muted has its play()
 *    REFUSED until the page has been interacted with. So it asks for sound,
 *    and on refusal falls back to muted and shows the unmute control rather
 *    than simply not playing. Only one card is ever audible — see
 *    lib/shot-audio.
 *
 * Still no FeedImpression: post_views.post_id has a hard foreign key to
 * posts(id), so logging a shot there fails every time.
 *
 * Hype, comment and share live here now. They cost one extra query per shot
 * card for the viewer's own hype state, which FeedList's batch cannot supply
 * because it is keyed on post ids — a handful of shots per feed, fetched only
 * once a card is near the viewport.
 */

/** How much of the card must be visible before it plays. */
const PLAY_RATIO = 0.6;

/**
 * Whether autoplay is welcome, given what the device has told us.
 *
 * Split from the globals so the rule can be tested — the interesting cases
 * are "someone asked us not to", and those are exactly the ones nobody
 * reproduces by hand.
 */
export function autoplayAllowed(env: {
  saveData?: boolean;
  effectiveType?: string;
}): boolean {
  if (env.saveData) return false;
  // "2g" and "slow-2g". Video on either is a way of spending someone's
  // money without asking.
  if (env.effectiveType && /2g$/.test(env.effectiveType)) return false;
  return true;
}

function autoplayUnwelcome(): boolean {
  if (typeof window === "undefined") return true;
  const conn = (
    navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
    }
  ).connection;
  return !autoplayAllowed({
    saveData: conn?.saveData,
    effectiveType: conn?.effectiveType,
  });
}

function ShotFeedCardInner({
  shot,
  currentUserId,
  showId,
  proof,
}: {
  shot: ShotCard;
  currentUserId?: string;
  /** The author's live Show, if they have one — their face opens it. */
  showId?: string;
  /** Who of your people hyped this, fetched once for the whole feed page. */
  proof?: HypeProof;
}) {
  const supabase = createClient();
  const name =
    shot.profiles?.display_name ?? shot.profiles?.username ?? "Someone";
  const username = shot.profiles?.username;

  const [hypedBySheet, setHypedBySheet] = useState(false);
  /** The author may have hidden a count or turned rehypes off (0231). */
  const shows = shotShows(shot, currentUserId);
  const [hyped, setHyped] = useState(false);
  const [hypeCount, setHypeCount] = useState(shot.hype_count ?? 0);
  const [hypePending, setHypePending] = useState(false);
  const ghostRise = useGhostRise("shot", shot.id);
  const [hypeBurst, setHypeBurst] = useState(false);
  const [showParticles, setShowParticles] = useState(false);
  const [hypeBreak, setHypeBreak] = useState(false);
  const [commentCount, setCommentCount] = useState(shot.comment_count ?? 0);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  const [savePending, setSavePending] = useState(false);
  const [saveBurst, setSaveBurst] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [rehyped, setRehyped] = useState(false);
  const [rehypeCount, setRehypeCount] = useState(shot.repost_count ?? 0);
  const [rehypePending, setRehypePending] = useState(false);
  const [rehypePulse, setRehypePulse] = useState(0);
  /** Whose rehype you tapped, and are about to reply to. */
  const [replyTo, setReplyTo] = useState<DeckPerson | null>(null);
  /** Held to lift the whole Shot out of the feed, playing. */
  const [peekOpen, setPeekOpen] = useState(false);
  const [confirmBlock, setConfirmBlock] = useState(false);
  const showToast = useToast();
  const router = useRouter();
  const isOwn = !!currentUserId && currentUserId === shot.user_id;
  const profile = shot.profiles ?? null;
  const profileHref = username ? `/u/${username}` : "#";

  /** Mirrors the shared preference so this card re-renders when it changes. */
  const [muted, setMutedState] = useState(true);
  /** Sound was asked for and the browser said no — until a gesture. */
  const [soundBlocked, setSoundBlocked] = useState(false);

  const wrapRef = useRef<HTMLAnchorElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  /** The song this Shot was made with. With one, the clip's own sound stays
   *  off and the song plays instead: see ReelCard, which does the same. */
  const track = useMemo(() => parseTrack(shot.track), [shot.track]);
  const trackId = track?.id;
  const hasTrack = !!track;
  /** Who is heard and how loud: the same rule the caption screen played. */
  const sound = shotSound({ hasSong: hasTrack, muted, clipVolume: shot.clip_volume });
  const clipMuted = sound.clipMuted;
  /** Under a song with a level of 0, or a Shot from before the mix: the clip is never heard. */
  const clipSilent = hasTrack && sound.clipVolume === 0;
  useEffect(() => setClipVolume(videoRef.current, sound.clipVolume), [sound.clipVolume]);
  /** Set once the card has been near the viewport — gates the download. */
  const [armed, setArmed] = useState(false);
  const [playing, setPlaying] = useState(false);

  /**
   * Who rehyped this Shot, ranked for you. Only once the card is near the
   * viewport, like the hype state below: a feed of ten Shots should not be
   * ten decks fetched for the nine nobody reaches.
   */
  const seated = useRehypeDeck("shot", shot.id, currentUserId, rehyped, armed);

  /** True while the card is the one on screen, so retries know to bother. */
  const inViewRef = useRef(false);

  /**
   * Hold the Shot to lift it out of the feed. A tap still opens the viewer:
   * useLongPress swallows the click a hold ends in.
   */
  const peekPress = useLongPress(() => {
    haptics.select();
    setPeekOpen(true);
  });

  // One copy of a Shot playing at a time. The peek plays its own, and this
  // one is behind it — audible, out of sync, and decoding for nothing.
  useEffect(() => {
    if (!peekOpen) return;
    const v = videoRef.current;
    if (v && !v.paused) {
      v.pause();
      setPlaying(false);
    }
  }, [peekOpen]);

  // The mute preference and the audio owner both live outside React, because
  // they are shared by every card on the page. This mirrors them in.
  useEffect(() => {
    const sync = () => setMutedState(isMuted() || !ownsAudio(shot.id));
    sync();
    return subscribe(sync);
  }, [shot.id]);

  // Whether the viewer has already hyped this. Deferred until the card is
  // near the viewport so a feed of ten shots is not ten queries up front.
  useEffect(() => {
    if (!armed || !currentUserId) return;
    let live = true;
    supabase
      .from("hypes")
      .select("target_id")
      .eq("user_id", currentUserId)
      .eq("target_type", "shot")
      .eq("target_id", shot.id)
      .maybeSingle()
      .then(({ data }) => {
        if (live) setHyped(!!data);
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [armed, currentUserId, shot.id]);

  // And whether you have already rehyped it, on the same terms.
  useEffect(() => {
    if (!armed || !currentUserId) return;
    let live = true;
    void isRehyped(supabase as never, currentUserId, "shot", shot.id).then((yes) => {
      if (live) setRehyped(yes);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [armed, currentUserId, shot.id]);

  // And whether it is already saved, on the same terms: a post card is told
  // this in FeedList's batch, which is keyed on post ids and cannot answer
  // for a Shot.
  useEffect(() => {
    if (!armed || !currentUserId) return;
    let live = true;
    supabase
      .from("saved_shots")
      .select("shot_id")
      .eq("user_id", currentUserId)
      .eq("shot_id", shot.id)
      .maybeSingle()
      .then(({ data }) => {
        if (live) setSaved(!!data);
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [armed, currentUserId, shot.id]);

  async function blockAuthor() {
    setConfirmBlock(false);
    const { error } = await supabase.rpc("block_user", { p_blocked: shot.user_id });
    if (error) {
      showToast(error.message ?? "Couldn't block, try again", "error");
      return;
    }
    haptics.success();
    showToast("Blocked", "success");
    // Their Shots should not still be in the feed after blocking them.
    router.refresh();
  }

  /** Not interested, or its author muted: this card leaves the feed. */
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (gone) videoRef.current?.pause();
  }, [gone]);

  async function notInterested() {
    if (await hideContent(supabase, "shot", shot.id)) {
      setGone(true);
      showToast(QUIET_COPY.hidden, "success");
    } else showToast(QUIET_COPY.hideFailed, "error");
  }

  async function muteAuthor() {
    if (await muteUser(supabase, shot.user_id)) {
      setGone(true);
      showToast(QUIET_COPY.muted(username ? `@${username}` : name), "success");
    } else showToast(QUIET_COPY.muteFailed, "error");
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/shots/${shot.id}`);
      showToast("Link copied");
    } catch {
      showToast("Couldn't copy that link", "error");
    }
  }

  async function toggleSave() {
    if (savePending || !currentUserId) return;
    const prev = saved;
    setSavePending(true);
    setSaved(!prev);
    haptics.select();
    if (!prev) {
      setSaveBurst(true);
      setTimeout(() => setSaveBurst(false), 380);
    }
    const { error } = prev
      ? await supabase
          .from("saved_shots")
          .delete()
          .eq("user_id", currentUserId)
          .eq("shot_id", shot.id)
      : await supabase
          .from("saved_shots")
          .insert({ user_id: currentUserId, shot_id: shot.id });
    setSavePending(false);
    // A unique violation means it is already saved, which is what was asked
    // for. Anything else puts the bookmark back where it was.
    if (error && !/duplicate|unique/i.test(error.message)) {
      setSaved(prev);
      showToast(prev ? "Couldn't unsave" : "Couldn't save", "error");
    } else if (!prev) {
      showToast("Added to Library", "success");
    }
  }

  async function toggleRehype() {
    if (rehypePending) return;
    if (!currentUserId) {
      showToast("Sign in to rehype");
      return;
    }
    const prev = rehyped;
    const prevCount = rehypeCount;
    setRehypePending(true);
    haptics.select();
    setRehyped(!prev);
    setRehypePulse((n) => n + 1);
    setRehypeCount((c) => Math.max(0, c + (prev ? -1 : 1)));

    const res = await setRehype(supabase as never, currentUserId, "shot", shot.id, !prev);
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
          ? "Couldn't undo that rehype."
          : "Couldn't rehype. Try again.",
      "error",
    );
  }

  async function toggleHype() {
    if (hypePending || !currentUserId) return;
    const prev = hyped;
    const prevCount = hypeCount;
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
        p_target_id: shot.id,
        p_owner_id: shot.user_id,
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
    } finally {
      setHypePending(false);
    }
  }

  /**
   * Play, asking for sound first.
   *
   * The order matters and is the whole trick. An unmuted play() is refused
   * outright until the page has a user gesture, and a refusal means NOTHING
   * plays — so trying sound first and falling back to muted is the only way
   * to get both "audible when allowed" and "always plays".
   */
  const attemptPlay = useCallback(async () => {
    const v = videoRef.current;
    if (!v || !inViewRef.current) return;

    // A Shot with a song never asks the video itself for sound.
    const wantSound = !clipSilent && !isMuted() && ownsAudio(shot.id);

    if (wantSound) {
      v.muted = false;
      v.removeAttribute("muted");
      try {
        await v.play();
        setSoundBlocked(false);
        setPlaying(true);
        return;
      } catch {
        // Refused for being audible. Fall through and play silently rather
        // than leaving a dead frame on screen.
        setSoundBlocked(true);
      }
    }

    // React sets `muted` as a DOM property but does not always reflect it as
    // an attribute, and autoplay policies read the attribute. Setting it both
    // ways is the difference between playing and being refused.
    v.muted = true;
    v.setAttribute("muted", "");
    try {
      await v.play();
      setPlaying(true);
    } catch {
      setPlaying(false);
    }
  }, [shot.id, clipSilent]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    if (autoplayUnwelcome()) return;

    const attempt = () => void attemptPlay();

    const io = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        // Arm on the first sighting, at any ratio: this is what lets the
        // video start loading slightly before it is due to play, without
        // loading every shot in the list.
        if (entry.isIntersecting) setArmed(true);

        const v = videoRef.current;
        if (!v) return;

        if (entry.intersectionRatio >= PLAY_RATIO) {
          inViewRef.current = true;
          // The card you are looking at is the one that should be heard.
          claimAudio(shot.id);
          attempt();
        } else {
          inViewRef.current = false;
          releaseAudio(shot.id);
          if (!v.paused) {
            v.pause();
            setPlaying(false);
          }
        }
      },
      // Two thresholds: one to arm, one to play.
      { threshold: [0, PLAY_RATIO] }
    );

    io.observe(el);

    // Autoplay is commonly gated behind a first interaction — notably in the
    // Android WebView the native shell runs in, where nothing plays on its own
    // until the user has touched the page once. One retry on the first touch
    // costs nothing and is the difference between working and not.
    const unlock = () => attempt();
    document.addEventListener("pointerdown", unlock, {
      once: true,
      passive: true,
    });
    document.addEventListener("touchstart", unlock, {
      once: true,
      passive: true,
    });

    return () => {
      io.disconnect();
      document.removeEventListener("pointerdown", unlock);
      document.removeEventListener("touchstart", unlock);
      releaseAudio(shot.id);
      const v = videoRef.current;
      if (v && !v.paused) v.pause();
    };
  }, [attemptPlay, shot.id]);

  // Re-apply the mute state to the element whenever the shared preference or
  // the audio owner changes, without restarting playback.
  //
  // No early return on `v.muted` already matching: React's muted={muted} prop
  // has by this point set the PROPERTY, so a check like that always matches
  // and would skip the two things this effect is actually for — keeping the
  // attribute in sync, and finding out whether the unmute was allowed.
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const wantSound = !clipMuted;

    v.muted = !wantSound;
    // The attribute, separately: autoplay policy reads the attribute rather
    // than the property, so the next play() depends on it being right.
    if (wantSound) v.removeAttribute("muted");
    else v.setAttribute("muted", "");

    if (!wantSound) {
      setSoundBlocked(false);
      return;
    }

    // Turning sound ON mid-playback can be refused, and the browser's way of
    // refusing is to pause or re-mute — leaving the button saying "Mute" over
    // a silent video. Re-asserting through play() is how we find out, and if
    // it is refused we put the shared preference back rather than showing a
    // state the element does not have.
    if (v.paused) return;
    void v.play().then(
      () => setSoundBlocked(false),
      () => {
        v.muted = true;
        v.setAttribute("muted", "");
        setSoundBlocked(true);
        setMuted(true);
      }
    );
  }, [clipMuted]);

  // The song, for as long as this card is the one being heard: playing, not
  // muted (which here also means it owns the feed's sound), and not standing
  // behind its own peek.
  useEffect(() => {
    if (!track || !playing || muted || peekOpen) return;
    return claimPreview(track, { loop: true, audible: true });
    // The id, not the object: a re-render must not restart the song.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackId, playing, muted, peekOpen]);

  // A backgrounded tab keeps firing nothing, so the observer never tells us to
  // stop. Without this a shot carries on decoding while the phone is locked.
  useEffect(() => {
    function onHidden() {
      if (document.visibilityState !== "hidden") return;
      const v = videoRef.current;
      if (v && !v.paused) {
        v.pause();
        setPlaying(false);
      }
    }
    document.addEventListener("visibilitychange", onHidden);
    return () => document.removeEventListener("visibilitychange", onHidden);
  }, []);

  return (
    <article className="relative border-b border-border/50 pb-3" hidden={gone} data-shot-card>
      {/* The post card's header, to the pixel: the same avatar and frame, the
          same name with whatever the author wears on it, the same badge and
          the same timestamp. A Shot is a post you can watch, so its card is a
          post's card — what marks it as one is on the video itself. */}
      <div className="flex items-center gap-3 px-4 py-3">
        <Link
          href={showId ? `/shows/${showId}` : profileHref}
          aria-label={showId ? `Watch ${name}'s Show` : `${name}'s profile`}
          className="shrink-0 transition-transform active:scale-95"
        >
          <AvatarFrame wearer={profile} size={40}>
            <Avatar
              name={name}
              hue={profile?.avatar_hue ?? 280}
              src={profile?.avatar_url ?? undefined}
              size={40}
            />
          </AvatarFrame>
        </Link>
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <Link href={profileHref} className="flex min-w-0 text-sm font-semibold hover:underline">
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
            <VerifiedBadge className="h-3.5 w-3.5 shrink-0" userId={shot.user_id} />
          )}
          <span className="ml-1 text-xs text-faint">
            · {timeAgoShort(shot.created_at)}
          </span>
        </div>
        <button
          type="button"
          aria-label="More"
          onClick={() => setMenuOpen(true)}
          className="-mr-1 flex h-10 w-10 items-center justify-center rounded-full text-muted hover:bg-white/5"
        >
          <MoreHorizontal size={20} />
        </button>
      </div>

      {/* The media and the deck, which is a SIBLING of it: the Shot clips
          what is inside it, and these faces are meant to be dragged off. */}
      <div className="relative mx-4">
      <Link
        ref={wrapRef}
        href={`/shots/${shot.id}`}
        prefetch={false}
        {...peekPress}
        onPointerDown={(e) => {
          // The mute button lives inside this link. Holding it is holding the
          // button, not the Shot.
          if ((e.target as Element)?.closest?.("button")) return;
          peekPress.onPointerDown(e);
        }}
        aria-label={`Open ${name}'s Shot`}
        /* 4:5, not the Shot's native 9:16. A true 9:16 tile is about 1.7
           viewports tall on a phone — one Shot would fill the screen and the
           feed would stop being a feed. This is the same shape band FeedCard
           uses for its gallery, so the two sit together. */
        className="relative block aspect-[4/5] overflow-hidden rounded-2xl bg-black"
      >
        {/* One element, not a video hidden behind an image.

            This used to fade the video in only once `playing` was true, with
            the poster as a separate <img> underneath — which meant a video
            that never started looked exactly like one that had, and the whole
            feature could be broken without leaving a trace on screen. The
            video's own `poster` covers the not-yet-playing case, so what you
            see is always the real element. */}
        <video
          ref={videoRef}
          src={shot.media_url}
          poster={shot.poster_url || BLANK_POSTER}
          // Bound to state, NOT hardcoded. React re-applies its props on
          // every render, so a literal `muted` here would quietly re-mute the
          // element the next time anything in this card re-rendered — the
          // toggle would appear to work and the sound would not come back.
          // clipMuted rather than muted: under a song the clip follows the
          // Shot's own mix (shotSound), as it does on the caption screen.
          muted={clipMuted}
          loop
          playsInline
          // Deliberately NO autoPlay attribute. React sets `muted` as a DOM
          // property and does not emit it as an attribute, so server-rendered
          // markup would carry `autoplay` WITHOUT `muted` — which every
          // autoplay policy reads as "wants to make noise" and refuses. The
          // effect below sets the muted attribute first and then plays, which
          // is the only ordering that reliably works.
          //
          // Nothing is fetched until the card has been near the viewport.
          preload={armed ? "metadata" : "none"}
          className="absolute inset-0 h-full w-full object-cover"
        />

        {/* Scrim so the glyphs and counts stay legible on a bright frame */}
        <span className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/70 to-transparent" />

        {/* What says this is a Shot. On the video rather than in the header,
            where a post has its author and nothing else. */}
        <span className="pointer-events-none absolute left-3 top-3 flex items-center gap-1 rounded-pill bg-black/50 px-2 py-1 text-[10px] font-black tracking-wide text-white backdrop-blur-sm">
          <Play size={9} fill="currentColor" /> SHOT
        </span>

        {/* The play affordance is for the paused state only — once it is
            moving, an overlaid play button is a lie about what tapping does. */}
        {!playing && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm">
              <Play size={26} className="ml-1" fill="currentColor" />
            </span>
          </span>
        )}

        {/* Sound, and the fact that you can have it.
            This used to be a VolumeX glyph with no handler — a statement that
            the feed is silent, offering nothing to do about it.

            preventDefault as well as stopPropagation: the button sits inside
            the Link that opens the Shots viewer, and without both, muting
            navigates away from the thing you were watching.

            Bottom right (Naitik, 1 Dec 2026), the same corner and inset as
            a post's speaker, so sound is in one place on every card. The
            top left already says SHOT and the deck owns the bottom left. */}
        <button
          type="button"
          aria-label={muted ? "Unmute" : "Mute"}
          aria-pressed={!muted}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            haptics.tap();
            // Claim the sound as well as unmuting: tapping unmute on THIS
            // card means you want to hear THIS one, even if another card
            // last claimed it.
            if (muted) claimAudio(shot.id);
            setMuted(!muted);
          }}
          className="absolute bottom-3 right-3 z-20 flex h-9 w-9 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-sm transition-transform active:scale-90"
        >
          {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
        </button>

        {/* Only when the browser actually refused. A permanent "tap for
            sound" hint on a card that is already audible would be noise.
            Sits just above the speaker it is pointing at. */}
        {soundBlocked && muted && (
          <span className="pointer-events-none absolute bottom-14 right-3 z-20 rounded-full bg-black/50 px-2 py-1 text-[10px] font-bold text-white backdrop-blur-sm">
            Tap for sound
          </span>
        )}
      </Link>

        <div className="pointer-events-none absolute bottom-3.5 left-3 z-20">
          <RehypeDeck seated={seated} bounds={wrapRef} onPick={setReplyTo} />
        </div>
      </div>

      {/* The post card's action row, to the same measurements: the same four
          controls, the same spacing, the same counts, Save out on the right. */}
      <div className="flex items-center justify-between px-4 pt-3">
        <div className="flex items-center gap-5">
          <button
            type="button"
            onClick={toggleHype}
            disabled={hypePending || !currentUserId}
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
              {shows.hypes && formatCount(hypeCount)}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setCommentsOpen(true)}
            disabled={!currentUserId}
            aria-label="Comments"
            className="flex items-center gap-1.5 text-sm font-semibold text-foreground transition-transform duration-150 active:scale-90 disabled:opacity-70"
          >
            <CommentIcon size={22} strokeWidth={2.2} />
            {formatCount(commentCount)}
          </button>

          <ShareButton
            postId={shot.id}
            targetType="shot"
            onOpenSheet={() => setShareOpen(true)}
            className="flex items-center gap-1.5 text-sm font-semibold tabular-nums text-foreground transition-transform duration-150 active:scale-90"
          >
            <ShareIcon size={21} weight="bold" />
            {shows.shares && (shot.share_count ?? 0) > 0 && formatCount(shot.share_count ?? 0)}
          </ShareButton>
        </div>

        <div className="flex items-center gap-5">
        {/* Beside Save, as on the post card: both are about keeping or passing
            the Shot on, where the three on the left are reactions to it. */}
        {shows.rehype && (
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
        )}

        <button
          type="button"
          onClick={toggleSave}
          disabled={savePending || !currentUserId}
          aria-label="Save"
          aria-pressed={saved}
          className="text-foreground transition-transform duration-150 active:scale-90 disabled:opacity-70"
        >
          <Bookmark
            size={21}
            strokeWidth={2.2}
            className={`${saveBurst ? "animate-hype-burst" : ""} transition-colors ${
              saved ? "text-accent" : ""
            }`}
            fill={saved ? "currentColor" : "none"}
          />
        </button>
        </div>
      </div>

      {/* Who of your people hyped this. A Shot card in the feed is not
          full-bleed, so it takes the same plain line a post does; the glass
          squircle is for the full-screen viewer. */}
      {proof && (
        <div className="px-4 pt-2">
          <HypeProofLine
            previewers={proof.previewers}
            // Hidden: only the people you follow, whom it names, are counted.
            total={shows.hypes ? hypeCount : proof.previewers.length}
            onOpen={() => setHypedBySheet(true)}
          />
        </div>
      )}
      {proof && (
        <HypedBySheet
          open={hypedBySheet}
          onClose={() => setHypedBySheet(false)}
          targetType="shot"
          targetId={shot.id}
          total={shows.hypes ? hypeCount : null}
          friendCount={proof.friendCount}
        />
      )}

      {track && <SoundPill track={track} className="mx-4 mt-2" />}

      {/* Caption, written the way a post's is: the author, then what they
          said, clamped with a more / less toggle. */}
      {shot.caption && (
        <ExpandableText className="px-4 pt-2 text-sm leading-snug" clampClass="line-clamp-2">
          <p>
            <Link href={profileHref} className="font-semibold hover:underline">
              {username ? `@${username}` : name}
            </Link>{" "}
            <RichPostText text={shot.caption} />
          </p>
        </ExpandableText>
      )}

      {/* What the ⋯ offers. Everything a post's menu offers that makes sense
          for a Shot — share, copy link, save — plus Report and Block for
          someone else's. The owner's destructive set (delete, showcase) still
          lives in the Shots viewer rather than being duplicated here. */}
      <BottomSheet open={menuOpen} onClose={() => setMenuOpen(false)} title="Shot">
        <div className="flex flex-col pb-2">
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              setShareOpen(true);
            }}
            className="flex items-center gap-3 px-5 py-4 text-left transition-colors hover:bg-white/5"
          >
            <Share2 size={20} className="text-foreground" />
            <span>
              <span className="block text-sm font-semibold">Share</span>
              <span className="block text-xs text-muted">Send it to someone, or anywhere else</span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              void copyLink();
            }}
            className="flex items-center gap-3 px-5 py-4 text-left transition-colors hover:bg-white/5"
          >
            <Link2 size={20} className="text-foreground" />
            <span>
              <span className="block text-sm font-semibold">Copy link</span>
              <span className="block text-xs text-muted">A link straight to this Shot</span>
            </span>
          </button>
          <button
            type="button"
            disabled={!currentUserId}
            onClick={() => {
              setMenuOpen(false);
              void toggleSave();
            }}
            className="flex items-center gap-3 px-5 py-4 text-left transition-colors hover:bg-white/5 disabled:opacity-50"
          >
            <Bookmark size={20} className={saved ? "text-accent" : "text-foreground"} fill={saved ? "currentColor" : "none"} />
            <span>
              <span className="block text-sm font-semibold">{saved ? "Saved" : "Save"}</span>
              <span className="block text-xs text-muted">
                {saved ? "Take it out of your Library" : "Keep it in your Library"}
              </span>
            </span>
          </button>
          <Link
            href={`/shots/${shot.id}`}
            onClick={() => setMenuOpen(false)}
            className="flex items-center gap-3 px-5 py-4 text-left transition-colors hover:bg-white/5"
          >
            <Play size={20} className="text-foreground" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">Open in Shots</span>
              <span className="block text-xs text-muted">
                {isOwn ? "Delete, showcase and more" : "Watch it full screen"}
              </span>
            </span>
            <ChevronRight size={18} className="text-faint" />
          </Link>
          {!isOwn && (
            <>
              <button
                type="button"
                disabled={!currentUserId}
                onClick={() => {
                  setMenuOpen(false);
                  void notInterested();
                }}
                className="flex items-center gap-3 px-5 py-4 text-left transition-colors hover:bg-white/5 disabled:opacity-50"
              >
                <EyeOff size={20} className="text-foreground" />
                <span>
                  <span className="block text-sm font-semibold">Not interested</span>
                  <span className="block text-xs text-muted">Take this Shot out of your feed</span>
                </span>
              </button>
              <button
                type="button"
                disabled={!currentUserId}
                onClick={() => {
                  setMenuOpen(false);
                  void muteAuthor();
                }}
                className="flex items-center gap-3 px-5 py-4 text-left transition-colors hover:bg-white/5 disabled:opacity-50"
              >
                <VolumeX size={20} className="text-foreground" />
                <span>
                  <span className="block text-sm font-semibold">Mute {username ? `@${username}` : name}</span>
                  <span className="block text-xs text-muted">Stop seeing their posts, Shots and Shows. They won&rsquo;t be told</span>
                </span>
              </button>
              <button
                type="button"
                disabled={!currentUserId}
                onClick={() => {
                  setMenuOpen(false);
                  setReportOpen(true);
                }}
                className="flex items-center gap-3 px-5 py-4 text-left transition-colors hover:bg-white/5 disabled:opacity-50"
              >
                <Flag size={20} className="text-foreground" />
                <span>
                  <span className="block text-sm font-semibold">Report Shot</span>
                  <span className="block text-xs text-muted">Tell us what&rsquo;s wrong with this</span>
                </span>
              </button>
              <button
                type="button"
                disabled={!currentUserId}
                onClick={() => {
                  setMenuOpen(false);
                  setConfirmBlock(true);
                }}
                className="flex items-center gap-3 px-5 py-4 text-left text-danger transition-colors hover:bg-danger/10 disabled:opacity-50"
              >
                <Ban size={20} />
                <span>
                  <span className="block text-sm font-semibold">
                    Block {username ? `@${username}` : name}
                  </span>
                  <span className="block text-xs opacity-70">You stop seeing each other</span>
                </span>
              </button>
            </>
          )}
        </div>
      </BottomSheet>

      <ConfirmDialog
        open={confirmBlock}
        onClose={() => setConfirmBlock(false)}
        onConfirm={blockAuthor}
        icon={Ban}
        title={`Block ${username ? `@${username}` : name}`}
        body="Their Shots and posts disappear from your feeds, and yours from theirs. They aren't told."
        confirmLabel="Block"
      />

      {currentUserId && reportOpen && (
        <ReportSheet
          open
          onClose={() => setReportOpen(false)}
          targetType="shot"
          targetId={shot.id}
          currentUserId={currentUserId}
          onReported={() => showToast("Thanks — we'll take a look.", "success")}
        />
      )}

      {currentUserId && (
        <>
          <CommentsSheet
            open={commentsOpen}
            onClose={() => setCommentsOpen(false)}
            targetType="shot"
            postId={shot.id}
            postOwnerId={shot.user_id}
            currentUserId={currentUserId}
            onCountChange={setCommentCount}
          />
          <ShareSheet
            open={shareOpen}
            onClose={() => setShareOpen(false)}
            targetType="shot"
            postId={shot.id}
          />
        </>
      )}

      {/* Held open, and playing: a Shot lifted out of the feed as a frozen
          frame would be less of it than the card it came from. 9/16, its true
          shape, rather than the 4:5 the feed crops it to. */}
      {peekOpen && (
        <PostPeek
          src={shot.poster_url || BLANK_POSTER}
          videoSrc={shot.media_url}
          aspectRatio={9 / 16}
          postId={shot.id}
          targetType="shot"
          author={{
            id: shot.user_id,
            name,
            username: username ?? null,
            avatarUrl: profile?.avatar_url ?? null,
            hue: profile?.avatar_hue ?? 280,
            verified: !!profile?.is_verified,
            cosmetics: profile,
          }}
          caption={shot.caption}
          currentUserId={currentUserId ?? ""}
          hyped={hyped}
          hypeCount={shows.hypes ? hypeCount : undefined}
          commentCount={commentCount}
          saved={saved}
          rehyped={rehyped}
          rehypeCount={rehypeCount}
          onRehype={shows.rehype ? () => void toggleRehype() : undefined}
          onHype={() => void toggleHype()}
          onComment={() => setCommentsOpen(true)}
          onShare={() => setShareOpen(true)}
          onSave={() => void toggleSave()}
          onClose={() => setPeekOpen(false)}
        />
      )}

      <RehypeReplySheet
        person={replyTo}
        kind="shot"
        targetId={shot.id}
        onClose={() => setReplyTo(null)}
      />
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
export const ShotFeedCard = memo(ShotFeedCardInner);
