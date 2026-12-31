import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  Animated,
  Easing,
  FlatList,
  Image,
  Linking,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useFocusEffect, router, useLocalSearchParams } from "expo-router";
import { VideoView, useVideoPlayer, type VideoPlayer } from "expo-video";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { setRehype } from "@hypefy/core/rehype";
import { navSpace } from "@hypefy/tokens";
import { formatCount } from "@hypefy/core/format";
import { supabase } from "@/supabase";
import { signedIn } from "@/auth/who";
import { loadShot, loadShots, startAt, trimOf, type Shot } from "@/shots/load";
import { shotMix } from "@/shots/song";
import { countAsWatched, watchTracker, type WatchTracker } from "@/shots/watch";
import { preview } from "@/music/preview";
import { loadShotViewer, NO_SHOT_VIEWER, setShotSaved, shotLink, type ShotViewer } from "@/shots/viewer";
import { ShareSheet } from "@/share/ShareSheet";
import { Avatar } from "@/avatar";
import { AvatarFrame } from "@/cosmetics/AvatarFrame";
import { CommentIcon, ShareIcon, RehypeIcon } from "@/glyphs";
import { useHype } from "@/feed/useHype";
import { Bookmark, ChevronLeft, Link2, Pause, Play, Volume2, VolumeX } from "lucide-react-native";
import { SafetyMenu } from "@/safety/SafetyMenu";
import * as Clipboard from "expo-clipboard";
import { originalTrackFor, parseTrack } from "@hypefy/core/track";
import { saveSound, soundSaveState, unsaveSound } from "@hypefy/core/sound-shelf";
import { NO_EXCLUSIONS, QUIET_COPY, hideContent, isQuieted, muteUser, unhideContent, unmuteUser, type FeedExclusions } from "@hypefy/core/feed-quiet";
import { loadReelExclusions } from "@hypefy/core/reel-people";
import { getBlockedIds } from "@hypefy/core/blocked";
import { shotShows } from "@hypefy/core/shot-settings";
import { dismissShot, shotAfter, withoutDismissed } from "@hypefy/core/shot-dismiss";
import { undoable } from "@/comments/actions";
import { SoundDisc } from "@/music/SoundDisc";
import { ShotLine } from "@/shots/ShotLine";
import { ShotFollow } from "@/shots/ShotFollow";
import { ShotShade } from "@/shots/ShotShade";
import { useShotTone } from "@/shots/tone";
import { clipHeight } from "@hypefy/core/shot-look";
import { CommentsSheet } from "@/shots/CommentsSheet";
import { aboveComments, pinch, TALK } from "@/shots/stage";
import { useSheet } from "@/motion/SheetModal";
import { HoldButton } from "@/nav/HoldButton";
import { useQuickShare } from "@/share/useQuickShare";
import { useSaveMenus } from "@/library/useSaveMenus";
import { ReelLine } from "@/shots/ReelLine";
import { FaceDeck } from "@/shots/FaceDeck";
import { HypedBySheet, ReplySheet } from "@/shots/FaceSheets";
import { loadFaces, NO_FACES, type ShotFaces } from "@/shots/faces";
import { fetchMe, mergeDecks, seatDeck, type DeckPerson } from "@hypefy/core/rehype";
import { ShotWords } from "@/shots/ShotWords";
import { reelTaps } from "@/shots/reel-play";
import { HypePop, HypeStar, useHypeFx } from "@/feed/HypeFx";
import { firstPreviewable, hostLabel } from "@hypefy/core/link-preview";
import * as Haptics from "expo-haptics";
import { SoundCard } from "@/shots/SoundCard";
import { EmptyReel, EndCard, WatchedPill, type NewCheck } from "@/shots/EndCard";
import { counted, marked, newerShots, olderShots, orderSlides, reelSlides, slideKey, type Slide } from "@/shots/reel";
import {
  cardBefore,
  chapterBreak,
  forgetSeenAtOpen,
  markShotSeen,
  reelEnds,
  seenAtOpen,
  SEEN_AFTER_MS,
  THIN_REEL,
  type SeenAtOpen,
} from "@hypefy/core/shots-seen";
import { NoticeStrip } from "@/settings/controls";
import { Sheet } from "@/library/Sheet";
import { setArchived, setCommentsOff } from "@hypefy/core/post-controls";
import {
  CAPTION_MAX,
  OWNER_WORDS,
  deleteShotRow,
  deleteWithUndo,
  loadOwnerState,
  saveShotCaption,
  setShotShowcase,
} from "@/shots/owner";
import type { OwnerRows } from "@/shots/SoundCard";
import { releaseOnServer } from "@/media/release";
import { siteOrigin } from "@/site";
import { tolerate } from "@hypefy/core/query";
import type { Session } from "@supabase/supabase-js";
import { useNotice } from "@/settings/notice";
import { failedLoad } from "@/ui/refresh-failure";
import { base, palette, type, family, radius } from "@/theme";

/**
 * Shots — the first screen that needs a native module.
 *
 * **This is why the over-the-air run ended.** `expo-video` is native
 * code, so the JS that imports it cannot run inside the binary installed
 * before it existed. `app.json`'s version went to 1.1.0 in the same
 * change, which moves `runtimeVersion` with it: updates published from
 * now are served only to 1.1.0 builds, and the 1.0.0 app on a device
 * keeps what it has instead of being handed JS that would crash it.
 *
 * One page per Shot, paged by the screen's own height rather than by a
 * guess — a reel that stops between two clips is the thing that makes a
 * player feel broken.
 *
 * **Only the Shot on screen plays, and only while this tab is on
 * screen.** Both halves matter: a decoder per off-screen clip is how a
 * phone's video pipeline runs out (the web's own notes put the WebView
 * ceiling at 6-16 concurrent decoders), and audio from a tab nobody is
 * looking at is worse than no audio.
 */
/** Back, or Home when there is nothing behind: the web's safeBack. */
function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace("/home");
}

/** Why the reel did not load, in words a person wrote. */
function pageReason(e: unknown): string {
  const why = failedLoad({ hasData: false, message: e instanceof Error ? e.message : "" });
  return why.show === "page" ? why.message : why.text;
}

export default function Shots() {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [shots, setShots] = useState<Shot[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [current, setCurrent] = useState(0);
  /** The Shot a feed card was tapped on, which the reel opens at. */
  const { start } = useLocalSearchParams<{ start?: string }>();
  /** The tapped Shot, once it was looked for: it may leave the reel after that without being fetched back. */
  const [asked, setAsked] = useState<string | null>(null);
  const [focused, setFocused] = useState(true);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [viewer, setViewer] = useState<ShotViewer>(NO_SHOT_VIEWER);
  /** What you had watched when the reel was loaded: new Shots first, then these. Held still while you watch. */
  const [seen, setSeen] = useState<SeenAtOpen | null>(null);
  /** "Watch again" was pressed this many times: each is a new shuffle. */
  const [round, setRound] = useState(0);
  /** A new number starts the list again from its top. */
  const [top, setTop] = useState(0);
  const [check, setCheck] = useState<NewCheck>("idle");
  /** A short page came back: there is nothing older. */
  const [noMore, setNoMore] = useState(false);
  const fetchingMore = useRef(false);
  /** Where the next page starts, once one has been read. */
  const pageFrom = useRef<string | null>(null);
  /** Who and what every page after the first leaves out, asked for once a load. */
  const quiet = useRef<Promise<FeedExclusions> | null>(null);
  const leftOut = useCallback(
    () =>
      (quiet.current ??= loadReelExclusions(supabase as never, null).catch(() => {
        // Not kept: the next page asks again.
        quiet.current = null;
        return NO_EXCLUSIONS;
      })),
    [],
  );
  /** Muted or blocked from this reel: every Shot of theirs is off it. */
  const [goneAuthors, setGoneAuthors] = useState<ReadonlySet<string>>(() => new Set());
  /** The Shot to stand on once the slides have changed: Shots before it may have gone, or it may have come back. */
  const goTo = useRef<string | null>(null);
  const list = useRef<FlatList<Slide<Shot>>>(null);
  /** Sound on by default, one switch for the reel: the web's muted state. */
  const [muted, setMuted] = useState(false);
  /** Two fingers are looking closer at a Shot, so the reel holds still. */
  const [heldStill, setHeldStill] = useState(false);
  /** The Shot a tap paused. Swiping to another clears it, so the next plays. */
  const [pausedId, setPausedId] = useState<string | null>(null);
  /** Taken off the reel this visit: Not interested (core shot-dismiss), or your own deleted or archived. */
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
  /** The Undo strip for the last Not interested or delete, while its window is open. */
  const [undo, setUndo] = useState<{ text: string; run: () => void } | null>(null);
  const [notice, say] = useNotice();
  /** A held hide, flushed when the screen goes (the web flushes on pagehide). */
  const [held] = useState(() => new Set<{ flush: () => void }>());
  useEffect(() => () => held.forEach((h) => h.flush()), [held]);

  /** Undo put it back: in the reel, and on screen, as the web's restoreShot. */
  const back = useCallback((id: string) => {
    goTo.current = id;
    setDismissed((d) => {
      const next = new Set(d);
      next.delete(id);
      return next;
    });
  }, []);

  /** The web's notInterested: off the reel now, the hide held for Undo's window. */
  const notInterested = useCallback(
    (id: string) => {
      if (!viewerId) return;
      dismissShot({
        drop: () => setDismissed((d) => new Set(d).add(id)),
        restore: () => back(id),
        hide: () => hideContent(supabase as never, "shot", id),
        unhide: () => unhideContent(supabase as never, viewerId, "shot", id),
        schedule: (commit) => {
          const h = undoable(async () => {
            held.delete(h);
            setUndo(null);
            await commit();
          });
          held.add(h);
          return () => {
            held.delete(h);
            h.cancel();
          };
        },
        offerUndo: (run) =>
          setUndo({
            text: QUIET_COPY.shotRemoved,
            run: () => {
              setUndo(null);
              run();
            },
          }),
        failed: () => say(QUIET_COPY.shotHideFailed, "error"),
      });
    },
    [viewerId, held, say, back],
  );

  /** Off the reel for good: your own, archived (the web's setDeleted, off every feed). */
  const gone = useCallback((id: string) => setDismissed((d) => new Set(d).add(id)), []);

  /** The web's deleteShot (shots/owner deleteWithUndo): off now, gone after Undo's window. */
  const deleteShot = useCallback(
    (shot: Shot) => {
      deleteWithUndo({
        drop: () => gone(shot.id),
        restore: () => back(shot.id),
        remove: () => deleteShotRow(supabase as never, shot.id),
        // The clip and poster, through the site: the row is already gone,
        // and this never blocks or undoes it.
        release: () =>
          void accessToken().then((token) =>
            releaseOnServer({
              fetch: (url, init) => fetch(url, init),
              origin: siteOrigin(),
              token,
              row: { media_url: shot.media_url, poster_url: shot.poster_url },
            }),
          ),
        schedule: (commit) => {
          const h = undoable(async () => {
            held.delete(h);
            setUndo(null);
            await commit();
          });
          held.add(h);
          return () => {
            held.delete(h);
            h.cancel();
          };
        },
        offerUndo: (run) =>
          setUndo({
            text: OWNER_WORDS.deleted,
            run: () => {
              setUndo(null);
              run();
            },
          }),
        failed: (problem) => say(problem, "error"),
      });
    },
    [gone, held, say, back],
  );

  /*
   * Shots is the one tab with no header, so it pads for its own notch —
   * the navigator starts every other scene below TopBar. The bar's room
   * at the bottom is the shared figure, as everywhere else.
   */
  const pageHeight = height - navSpace(insets.bottom);

  const fetchAll = useCallback(async (): Promise<
    { kind: "ok"; shots: Shot[]; viewer: ShotViewer; viewerId: string } | { kind: "failed"; message: string } | { kind: "signed-out" }
  > => {
    try {
      const user = signedIn(await supabase.auth.getUser());
      if (!user) return { kind: "signed-out" };
      const shots = await loadShots(supabase as never, user.id);
      // What you have already done to each, so a hyped Shot arrives hyped.
      const viewer = await loadShotViewer(supabase as never, user.id, shots.map((s) => s.id));
      return { kind: "ok", shots, viewer, viewerId: user.id };
    } catch (e) {
      return {
        kind: "failed",
        // Never the server's own words, or "TypeError: Failed to fetch".
        message: pageReason(e),
      };
    }
  }, []);

  const apply = useCallback((result: Awaited<ReturnType<typeof fetchAll>>) => {
    if (result.kind === "signed-out") {
      router.replace("/");
      return;
    }
    if (result.kind === "failed") {
      setError(result.message);
      return;
    }
    setError(null);
    setViewerId(result.viewerId);
    setViewer(result.viewer);
    setShots(result.shots);
    pageFrom.current = null;
    quiet.current = null;
    forgetSeenAtOpen();
    setSeen(seenAtOpen(result.shots.filter((s) => s._watched).map((s) => s.id)));
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const result = await fetchAll();
      if (!cancelled) apply(result);
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchAll, apply]);

  const addMarks = useCallback(
    (mine: ShotViewer) =>
      setViewer((v) => ({
        hyped: new Set([...v.hyped, ...mine.hyped]),
        saved: new Set([...v.saved, ...mine.saved]),
        rehyped: new Set([...v.rehyped, ...mine.rehyped]),
      })),
    [],
  );

  /*
   * What you do to a Shot is kept here, not only on its card: the list lets
   * go of a card two swipes away, and one drawn again from what was loaded
   * would show your hype as not given, and the next tap would take it back.
   */
  const keepHype = useCallback((id: string, on: boolean, count: number) => {
    setViewer((v) => {
      const hyped = marked(v.hyped, id, on);
      return hyped === v.hyped ? v : { ...v, hyped };
    });
    setShots((s) => s && counted(s, id, { hype_count: count }));
  }, []);
  const keepRehype = useCallback((id: string, on: boolean, count: number) => {
    setViewer((v) => {
      const rehyped = marked(v.rehyped, id, on);
      return rehyped === v.rehyped ? v : { ...v, rehyped };
    });
    setShots((s) => s && counted(s, id, { repost_count: count }));
  }, []);
  const keepSave = useCallback(
    (id: string, on: boolean) =>
      setViewer((v) => {
        const saved = marked(v.saved, id, on);
        return saved === v.saved ? v : { ...v, saved };
      }),
    [],
  );

  /*
   * The Shot that was tapped may not be in the reel: posted since this tab
   * loaded (it stays mounted), or past the newest eighty. It is fetched and
   * put in, or the reel would open at somebody else's Shot.
   */
  const missing = !!start && !!shots && !shots.some((s) => s.id === start) && asked !== start;
  useEffect(() => {
    if (!missing || !start || !viewerId) return;
    let live = true;
    void (async () => {
      const found = await loadShot(supabase as never, start).catch(() => null);
      // Blocked, either way round: a link is not a way past it, and the words
      // are the ones for a Shot that is gone.
      const blocked = found ? await getBlockedIds(supabase as never).catch(() => null) : null;
      const mine = found && blocked && !blocked.has(found.user_id) ? await loadShotViewer(supabase as never, viewerId, [found.id]).catch(() => null) : null;
      if (!live) return;
      // Without what you have done to it, a tap could take your hype away.
      if (!found || !mine) {
        setAsked(start);
        say("Couldn't open that Shot.", "error");
        return;
      }
      addMarks(mine);
      setAsked(start);
      setShots((s) => (s && !s.some((x) => x.id === found.id) ? [found, ...s] : s));
    })();
    return () => {
      live = false;
    };
    // `say` is new on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missing, start, viewerId]);

  /*
   * Leaving the tab stops the sound. `useFocusEffect` fires on blur as
   * well as focus, which a plain effect does not — a tab navigator keeps
   * the scene mounted, so without this the audio follows you to Home.
   */
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );

  /*
   * The viewability callback, typed from the list itself.
   *
   * `ViewToken` is not exported from react-native in this version — it
   * comes from @react-native/virtualized-lists as `ListViewToken` — and
   * the prop knows its own shape, so taking the type from the prop is
   * both shorter and immune to that moving again.
   */
  type Viewable = NonNullable<
    React.ComponentProps<typeof FlatList>["onViewableItemsChanged"]
  >;
  /*
   * A lazy useState, not `useRef(...).current`.
   *
   * The ref form is what most React Native examples use and
   * react-hooks/refs rejects it: reading `.current` during render is the
   * thing the rule exists to stop. The initialiser runs once either way,
   * so the identity is just as stable — and FlatList requires that
   * stability, because changing this prop mid-list throws.
   *
   * The carousel hit the same rule in #72 and this is the same fix.
   */
  const [onViewable] = useState<Viewable>(
    // Wrapped in an arrow that RETURNS the handler: useState treats a
    // function argument as a lazy initialiser, so passing the handler
    // directly would call it with no arguments instead of storing it.
    (): Viewable =>
      ({ viewableItems }) => {
        const first = viewableItems[0];
        if (first?.index != null) {
          setCurrent(first.index);
          setPausedId(null);
        }
      },
  );

  /*
   * 80%, so a clip counts as current only when it is most of the screen.
   * At 50% a slow swipe makes two clips viewable at once and both would
   * take a turn at being "the one playing".
   */
  const [viewabilityConfig] = useState(() => ({ itemVisiblePercentThreshold: 80 }));

  /*
   * A Shot opened from a link opens on that Shot, in the order it came, with
   * no cards; the tab puts what is new first and ends with one.
   */
  const remember = !start;
  const order = useMemo(() => {
    if (!shots) return { items: [] as Shot[], caughtUpBefore: null };
    if (!remember || !seen) return { items: startAt(shots, start), caughtUpBefore: null };
    return orderSlides(shots, seen, round);
  }, [shots, remember, seen, round, start]);
  const shown = useMemo(() => withoutDismissed(order.items, dismissed).filter((s) => !goneAuthors.has(s.user_id)), [order.items, dismissed, goneAuthors]);
  const caughtUpBefore = useMemo(() => cardBefore(order.items, shown, order.caughtUpBefore), [order, shown]);
  const slides = useMemo(() => reelSlides(shown, { caughtUpBefore, ends: remember && noMore }), [shown, caughtUpBefore, remember, noMore]);
  const chapter = useMemo(() => chapterBreak(shown, caughtUpBefore), [shown, caughtUpBefore]);
  const ends = useMemo(() => reelEnds(shown), [shown]);
  useEffect(() => {
    const at = goTo.current ? slides.findIndex((s) => s.kind === "shot" && s.shot.id === goTo.current) : -1;
    if (at < 0) return;
    goTo.current = null;
    list.current?.scrollToIndex({ index: at, animated: false });
  }, [slides]);

  /** Off with everything of theirs, and on to the next Shot that stays: the web's dropAuthor. */
  const dropAuthor = (userId: string) => {
    goTo.current = shotAfter(
      slides.map((s) => (s.kind === "shot" ? { kind: "post", post: s.shot } : { kind: s.kind })),
      current,
      (s) => s.user_id === userId,
    );
    setGoneAuthors((g) => new Set(g).add(userId));
  };
  /** The mute is already written; Undo takes it back, and lands on the Shot it was pressed on. */
  const mutedAuthor = (shot: Shot, who: string) => {
    if (!viewerId) return;
    dropAuthor(shot.user_id);
    const h = undoable(() => {
      held.delete(h);
      setUndo(null);
    });
    held.add(h);
    setUndo({
      text: QUIET_COPY.muted(who),
      run: () => {
        held.delete(h);
        h.cancel();
        setUndo(null);
        void unmuteUser(supabase as never, viewerId, shot.user_id).then((ok) => {
          if (!ok) {
            say("Couldn't unmute. Try again.", "error");
            return;
          }
          goTo.current = shot.id;
          setGoneAuthors((g) => {
            const next = new Set(g);
            next.delete(shot.user_id);
            return next;
          });
        });
      },
    });
  };

  /** Shots with what you have done to them, or nothing: without the marks a tap could take your hype away. */
  const withMarks = useCallback(
    async (more: Shot[]) => {
      if (viewerId && more.length > 0) addMarks(await loadShotViewer(supabase as never, viewerId, more.map((s) => s.id)));
      return more;
    },
    [viewerId, addMarks],
  );

  // The next page, as you near the end. A refused one is asked for again at
  // the next swipe; it never ends the reel.
  useEffect(() => {
    if (!shots || shots.length === 0 || !viewerId || noMore || fetchingMore.current || current < slides.length - 2) return;
    fetchingMore.current = true;
    void (async () => {
      try {
        const out = await leftOut();
        const page = await olderShots(supabase as never, shots, {
          from: pageFrom.current,
          leaveOut: (s) => isQuieted(s, "shot", out) || goneAuthors.has(s.user_id),
        });
        const more = await withMarks(page.shots);
        // Only now: a page whose marks were refused is asked for again.
        pageFrom.current = page.from;
        if (more.length > 0) setShots((s) => s && [...s, ...more.filter((m) => !s.some((x) => x.id === m.id))]);
        if (page.last) setNoMore(true);
      } catch (e) {
        console.warn("[shots] older Shots did not load", e);
      } finally {
        fetchingMore.current = false;
      }
    })();
  }, [current, slides.length, shots, viewerId, noMore, withMarks, leftOut, goneAuthors]);

  const on = slides[current];
  const watchingId = focused && on?.kind === "shot" ? on.shot.id : null;
  useEffect(() => {
    if (!remember || !watchingId) return;
    const t = setTimeout(() => markShotSeen(watchingId), SEEN_AFTER_MS);
    return () => clearTimeout(t);
  }, [remember, watchingId]);

  const fromTheTop = () => {
    setCurrent(0);
    setPausedId(null);
    setTop((n) => n + 1);
  };
  /** From the top again, in a different order. */
  const watchAgain = () => {
    void Haptics.selectionAsync();
    setCheck("idle");
    setRound((r) => r + 1);
    fromTheTop();
  };
  /** Anything posted since this reel was loaded? */
  const checkForNew = async () => {
    if (check === "checking" || !shots) return;
    setCheck("checking");
    try {
      const out = await leftOut();
      const fresh = await withMarks(await newerShots(supabase as never, shots, (s) => isQuieted(s, "shot", out) || goneAuthors.has(s.user_id)));
      if (fresh.length === 0) {
        setCheck("none");
        return;
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setCheck("idle");
      // New ones are unwatched, so they sort to the top: start there.
      setShots((s) => s && [...fresh.filter((f) => !s.some((x) => x.id === f.id)), ...s]);
      fromTheTop();
    } catch {
      // Not "Nothing new yet": nobody knows.
      setCheck("idle");
      say("Couldn't check for new Shots. Try again.", "error");
    }
  };

  if (error) {
    return (
      <View style={[base.screen, base.centre, { paddingTop: insets.top }]}>
        <Text style={base.title}>Could not load Shots</Text>
        <Text style={[base.body, styles.gap]}>{error}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Try again"
          style={styles.retry}
          onPress={() => void fetchAll().then(apply)}
        >
          <Text style={styles.retryText}>Try again</Text>
        </Pressable>
      </View>
    );
  }

  if (!shots || missing) {
    return (
      <View style={[base.screen, base.centre]}>
        <ActivityIndicator color={palette.accent} />
      </View>
    );
  }

  if (shots.length === 0 || (noMore && shown.length === 0)) {
    return (
      <View style={[base.screen, base.centre, { paddingTop: insets.top }]}>
        <EmptyReel />
      </View>
    );
  }

  return (
    <View style={base.screen}>
      <FlatList
        // A new start remounts the list at its top, where that Shot now is.
        key={`${start ?? "reel"}-${top}`}
        ref={list}
        data={slides}
        keyExtractor={slideKey}
        renderItem={({ item: slide, index }) => {
          if (slide.kind !== "shot") {
            const last = slide.kind === "end";
            return (
              <EndCard
                variant={slide.kind}
                thin={shots.length < THIN_REEL}
                total={shown.length}
                check={check}
                height={pageHeight}
                topInset={insets.top}
                newCount={chapter.newCount}
                watchedCount={chapter.watchedCount}
                abovePoster={last ? ends.lastPoster : chapter.abovePoster}
                belowPoster={last ? ends.firstPoster : chapter.belowPoster}
                onAgain={watchAgain}
                onCheck={() => void checkForNew()}
                onContinue={() => list.current?.scrollToIndex({ index: index + 1, animated: true })}
              />
            );
          }
          const item = slide.shot;
          return (
          <Reel
            shot={item}
            watchedBefore={item.id === caughtUpBefore}
            onHyped={keepHype}
            onRehyped={keepRehype}
            onSaved={keepSave}
            height={pageHeight}
            topInset={insets.top}
            onBack={start ? goBack : undefined}
            active={index === current && focused}
            near={index === current || index === current + 1}
            paused={pausedId === item.id}
            muted={muted}
            viewerId={viewerId}
            hyped={viewer.hyped.has(item.id)}
            savedAtFirst={viewer.saved.has(item.id)}
            rehypedAtFirst={viewer.rehyped.has(item.id)}
            onTogglePause={() => setPausedId((p) => (p === item.id ? null : item.id))}
            onToggleMute={() => setMuted((m) => !m)}
            // A block or a mute takes their Shots out of the reel at once, as on the web.
            onBlocked={dropAuthor}
            onMuted={mutedAuthor}
            onNotInterested={notInterested}
            onDelete={deleteShot}
            onGone={gone}
            onPinch={setHeldStill}
            say={say}
          />
          );
        }}
        pagingEnabled
        scrollEnabled={!heldStill}
        showsVerticalScrollIndicator={false}
        snapToInterval={pageHeight}
        snapToAlignment="start"
        decelerationRate="fast"
        getItemLayout={(_, index) => ({
          length: pageHeight,
          offset: pageHeight * index,
          index,
        })}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={viewabilityConfig}
        // One ahead and one behind: enough that a swipe lands on a loaded
        // page, few enough that no stack of decoders builds up.
        windowSize={3}
        initialNumToRender={1}
        maxToRenderPerBatch={2}
        removeClippedSubviews
      />
      {/* The web's Undo toast after Not interested, as the phone's strip. */}
      {undo ? (
        <View style={[styles.strip, { bottom: navSpace(insets.bottom) + 16 }]}>
          <Text style={styles.stripText} numberOfLines={1}>
            {undo.text}
          </Text>
          <Pressable accessibilityRole="button" hitSlop={8} onPress={undo.run}>
            <Text style={styles.stripAction}>Undo</Text>
          </Pressable>
        </View>
      ) : (
        <NoticeStrip text={notice} bottom={navSpace(insets.bottom) + 16} />
      )}
    </View>
  );
}

function Reel({
  shot,
  height,
  topInset,
  onBack,
  active,
  near,
  paused,
  muted,
  viewerId,
  hyped,
  savedAtFirst,
  rehypedAtFirst,
  watchedBefore,
  onHyped,
  onRehyped,
  onSaved,
  onTogglePause,
  onToggleMute,
  onBlocked,
  onMuted,
  onNotInterested,
  onDelete,
  onGone,
  onPinch,
  say,
}: {
  shot: Shot;
  height: number;
  topInset: number;
  /** Left out on the Shots tab, where there is nothing behind it. */
  onBack?: () => void;
  active: boolean;
  /** On screen, or the next one: worth loading its faces. */
  near: boolean;
  /** Paused by a tap on this Shot. Swiping on clears it, as the web's reel does. */
  paused: boolean;
  /** One switch for the whole reel, as the web's (ReelsFeed's own muted state). */
  muted: boolean;
  viewerId: string | null;
  /** Whether you had hyped it when the reel loaded. */
  hyped: boolean;
  savedAtFirst: boolean;
  rehypedAtFirst: boolean;
  /** The first Shot past the caught-up card says you have seen it. */
  watchedBefore: boolean;
  /** Kept by the screen, which outlives this card. */
  onHyped: (id: string, on: boolean, count: number) => void;
  onRehyped: (id: string, on: boolean, count: number) => void;
  onSaved: (id: string, on: boolean) => void;
  onTogglePause: () => void;
  onToggleMute: () => void;
  onBlocked: (userId: string) => void;
  /** Muted: off the reel like a block, with Undo in the strip. */
  onMuted: (shot: Shot, who: string) => void;
  /** Off the reel, with Undo (the screen runs core shot-dismiss). */
  onNotInterested: (id: string) => void;
  /** Your own: deleted with Undo, or gone from the reel (archived). The screen runs both. */
  onDelete: (shot: Shot) => void;
  onGone: (id: string) => void;
  /** Two fingers are on the picture, or a hold menu is up, so the reel must not turn. */
  onPinch: (on: boolean) => void;
  /** A line in the screen's notice strip, for the web's toasts. */
  say: (text: string, kind?: "success" | "error") => void;
}) {
  /** The sound card the disc opens, and what it opens next. */
  const [cardOpen, setCardOpen] = useState(false);
  const [soundSaved, setSoundSaved] = useState<boolean | undefined>(undefined);
  const [soundSavePending, setSoundSavePending] = useState(false);
  const [safety, setSafety] = useState<{ start: "report" | "confirm"; profile: boolean } | null>(null);
  /** Your own Shot's rows in the card (shots/owner); undefined until read. */
  const [owner, setOwner] = useState<OwnerRows>({ busy: null });
  /** Rewriting the caption, with the words so far; and the caption as last saved here. */
  const [editCaption, setEditCaption] = useState<string | null>(null);
  const [savingCaption, setSavingCaption] = useState(false);
  const [caption, setCaption] = useState<string | null>(shot.caption ?? null);
  const trim = trimOf(shot);
  const hype = useHype(shot.id, shot.user_id, { hyped, count: shot.hype_count ?? 0 }, "shot");
  const [saved, setSavedState] = useState(savedAtFirst);
  const [savePending, setSavePending] = useState(false);
  const [rehyped, setRehypedState] = useState(rehypedAtFirst);
  const [rehypeCount, setRehypeCount] = useState(shot.repost_count ?? 0);
  const [rehypePending, setRehypePending] = useState(false);
  const { width } = useWindowDimensions();
  const { fx, play: playFx } = useHypeFx();
  /** The big star over a double-tapped clip; a new number plays it again. */
  const [pop, setPop] = useState(0);
  /** A finger on the playback line holds the clip still (shots/ReelLine). */
  const [scrubbing, setScrubbing] = useState(false);
  /** The clip is waiting for more of itself. */
  const [buffering, setBuffering] = useState(false);
  /** The web's Send to sheet covers the clip, so it stops the clip. */
  const [shareOpen, setShareOpen] = useState(false);
  /** The comments, over the Shot, which makes room above them and plays on. */
  const [talking, setTalking] = useState(false);
  const [comments, setComments] = useState(shot.comment_count ?? 0);
  const talk = useSheet(talking, () => setTalking(false));
  /** Two fingers on the picture: it stops for as long as they look, and then does whatever it was doing. */
  const [pinching, setPinching] = useState(false);
  const running = active && !paused && !shareOpen && !scrubbing && !pinching;
  const [zoom] = useState(() => new Animated.Value(1));
  const [fingers] = useState(() => zoomWith(zoom, setPinching));
  useEffect(() => onPinch(pinching), [pinching, onPinch]);
  useEffect(() => {
    if (!hype.pending) onHyped(shot.id, hype.state.hyped, hype.state.count);
  }, [hype.pending, hype.state.hyped, hype.state.count, onHyped, shot.id]);
  useEffect(() => {
    if (!rehypePending) onRehyped(shot.id, rehyped, rehypeCount);
  }, [rehypePending, rehyped, rehypeCount, onRehyped, shot.id]);
  useEffect(() => {
    if (!savePending) onSaved(shot.id, saved);
  }, [savePending, saved, onSaved, shot.id]);
  const [people, setPeople] = useState<ShotFaces>(NO_FACES);
  /** Your own face, so a rehype seats you on the frame of the tap. */
  const [self, setSelf] = useState<DeckPerson | null>(null);
  useEffect(() => {
    if (!near || !viewerId) return;
    let live = true;
    void Promise.all([loadFaces(supabase as never, shot.id, viewerId), fetchMe(supabase as never, viewerId)]).then(([got, me]) => {
      if (!live) return;
      setPeople(got);
      setSelf(me);
    });
    return () => {
      live = false;
    };
  }, [near, viewerId, shot.id]);
  const faces = useMemo(() => mergeDecks(seatDeck(people.others, people.me ?? self, rehyped), people.hypers), [people, self, rehyped]);
  /** Whose rehype you tapped, and are about to reply to. */
  const [replyTo, setReplyTo] = useState<DeckPerson | null>(null);
  const [hypedBy, setHypedBy] = useState(false);
  const [captionOpen, setCaptionOpen] = useState(false);
  const [icon] = useState(() => new Animated.Value(0));
  /** The watch being folded while this is the Shot on screen (shots/watch). */
  const watch = useRef<WatchTracker | null>(null);

  const player = useVideoPlayer(shot.media_url, (p) => {
    p.loop = true;
    p.muted = false;
    // A trimmed Shot starts where its author said it starts. Seeking
    // before play rather than after avoids a frame of the cut-off head.
    if (trim.start > 0) p.currentTime = trim.start;
  });

  useEffect(() => {
    if (running) player.play();
    else player.pause();
  }, [running, player]);
  useEffect(() => {
    const sub = player.addListener("statusChange", ({ status }) => setBuffering(status === "loading"));
    return () => sub.remove();
  }, [player]);

  /*
   * The song, and the clip under it (shots/song): the web's ReelCard plays
   * the song for as long as this is the Shot on screen, playing and not
   * muted, at the mix its author chose. The id, not the object, keys the
   * claim, so a re-render does not start the song again.
   */
  const mix = shotMix(shot, { onScreen: active, playing: running, muted });
  useEffect(() => {
    setSound(player, mix.clipMuted, mix.clipVolume);
  }, [mix.clipMuted, mix.clipVolume, player]);
  const song = mix.song;
  const songId = song?.id ?? null;
  useEffect(() => {
    if (!song) return;
    return preview.claim(song, { loop: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [songId]);

  /*
   * The end of a trim. expo-video loops the WHOLE file, so a Shot trimmed
   * to its first three seconds would run on into the part the author cut.
   * Polled rather than driven by an event, because there is no "reached
   * time" event to subscribe to.
   */
  useEffect(() => {
    if (!active || scrubbing) return;
    const timer = setInterval(() => {
      const end = trim.end ?? player.duration;
      // Folded in before the loop's seek, as the web does, so the jump back
      // to the start reads as a replay (shots/watch).
      watch.current?.advance(player.currentTime - trim.start, end - trim.start);
      if (trim.end !== null && player.currentTime >= trim.end) seek(player, trim.start);
    }, 250);
    return () => clearInterval(timer);
  }, [active, scrubbing, player, trim.end, trim.start]);

  /*
   * Watched, and how much (shots/watch). The view counts after WATCH_MS on
   * screen and playing; the watch time goes when this stops being the Shot
   * on screen, or the app leaves the foreground — the common way a session
   * ends on a phone, and one that unmounts nothing.
   */
  useEffect(() => {
    if (!running || !viewerId) return;
    return countAsWatched(supabase as never, shot.id, viewerId);
  }, [running, viewerId, shot.id]);
  useEffect(() => {
    if (!active || !viewerId) return;
    const tracker = watchTracker(supabase as never, shot.id);
    watch.current = tracker;
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active") tracker.flush();
    });
    return () => {
      sub.remove();
      watch.current = null;
      tracker.flush();
    };
  }, [active, viewerId, shot.id]);

  /** The web's flashIcon: the glyph, then a fade after 1.2s. */
  function togglePause() {
    onTogglePause();
    icon.stopAnimation();
    icon.setValue(1);
    Animated.timing(icon, { toValue: 0, delay: 1200, duration: 500, useNativeDriver: true }).start();
  }

  /** The rail's star: the web's toggleHype, with its burst, or the star snapping when it is taken back. */
  function pressHype() {
    if (hype.pending) return;
    const up = !hype.state.hyped;
    playFx(up ? "up" : "down");
    if (up) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    else void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    hype.toggle();
  }

  /*
   * One tap plays or pauses after a beat; two hype, and only ever add: a
   * double tap on a Shot you have hyped plays the star again and takes
   * nothing back.
   */
  const [taps] = useState(() => reelTaps());
  useEffect(() =>
    taps.answer({
      single: togglePause,
      double: () => {
        setPop((n) => n + 1);
        if (!hype.state.hyped && !hype.pending && viewerId) pressHype();
        else playFx("up");
      },
    }),
  );
  useEffect(() => {
    if (!active) taps.cancel();
    return () => taps.cancel();
  }, [active, taps]);

  /** The web's toggleRehype: optimistic, then put back if refused. */
  async function toggleRehype() {
    if (!viewerId || rehypePending) return;
    const prev = rehyped;
    const prevCount = rehypeCount;
    setRehypePending(true);
    setRehypedState(!prev);
    setRehypeCount((c) => Math.max(0, c + (prev ? -1 : 1)));
    if (prev) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    else void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    const res = await setRehype(
      supabase as never,
      viewerId,
      "shot",
      shot.id,
      !prev,
      // Credit the person whose rehype brought it here, as the web does.
      prev ? null : (shot._rehypedById ?? null),
    );
    setRehypePending(false);
    if (res.ok) {
      setRehypedState(res.rehyped);
      if (!prev) say("Rehyped to your followers", "success");
      return;
    }
    setRehypedState(prev);
    setRehypeCount(prevCount);
    say(
      res.reason === "not-allowed"
        ? "Shots from private accounts can't be rehyped."
        : prev
          ? "Couldn't undo that. Try again."
          : "Couldn't rehype. Try again.",
      "error",
    );
  }

  /** The web's persistSave: fill now, put it back if the write is refused. */
  async function persistSave(next: boolean): Promise<boolean> {
    if (!viewerId || savePending) return false;
    setSavePending(true);
    setSavedState(next);
    void Haptics.selectionAsync();
    const ok = await setShotSaved(supabase as never, viewerId, shot.id, next);
    setSavePending(false);
    if (!ok) {
      setSavedState(!next);
      say(next ? "Couldn't save that Shot." : "Couldn't unsave that Shot.", "error");
    }
    return ok;
  }
  const saveMenus = useSaveMenus({ target: { shot: shot.id }, userId: viewerId, saved, setSaved: setSavedState, persist: persistSave, onHold: onPinch, say, iconSize: 28 });
  const quickShare = useQuickShare({ viewerId, kind: "shot", id: shot.id, near: active, onOpenSheet: () => setShareOpen(true), onHold: onPinch, say });

  const profile = shot.profiles;
  const name = profile?.display_name || profile?.username || "Someone";
  const target = {
    type: "shot" as const,
    id: shot.id,
    authorId: shot.user_id,
    username: profile?.username,
  };
  const isOwner = !!viewerId && viewerId === shot.user_id;
  /** The clip's own dark tone, and whether white buttons would be lost on it. */
  const tone = useShotTone(shot.poster_url ?? null, near);
  /** The author may have hidden a count or turned rehypes off (0231). */
  const shows = shotShows(shot, viewerId);
  const shares = shows.shares && (shot.share_count ?? 0) > 0 ? formatCount(shot.share_count ?? 0) : null;
  const who = profile?.username ? `@${profile.username}` : name;
  /** What it sounds like: its song, or its own audio as a sound (the web's `sound`). */
  const sound = parseTrack(shot.track) ?? originalTrackFor(shot);

  /** Opening the card asks whether the sound is kept (undefined draws no bookmark). */
  const openCard = () => {
    setCardOpen(true);
    if (!viewerId) return;
    void soundSaveState(supabase as never, viewerId, sound).then(setSoundSaved, () => setSoundSaved(undefined));
    // Your own: whether it is on your Showcase and taking comments, read
    // each time the card opens (the web reads them as its menu opens).
    if (isOwner)
      void loadOwnerState(supabase as never, shot.id).then(
        (state) => setOwner((o) => ({ ...o, inShowcase: state?.inShowcase, commentsOff: state?.commentsOff })),
        () => undefined,
      );
  };

  /** The web's saveCaption. */
  async function saveCaption() {
    if (editCaption === null || savingCaption) return;
    setSavingCaption(true);
    const saved = await saveShotCaption(supabase as never, shot.id, editCaption);
    setSavingCaption(false);
    if (!saved) {
      say(OWNER_WORDS.captionFailed, "error");
      return;
    }
    setCaption(saved.caption);
    setEditCaption(null);
    say(OWNER_WORDS.captionSaved, "success");
  }

  /** The web's toggleShotShowcase: the card closes either way. */
  async function toggleShowcase() {
    if (owner.inShowcase === undefined) return;
    const next = !owner.inShowcase;
    setOwner((o) => ({ ...o, busy: "showcase" }));
    const ok = await setShotShowcase(supabase as never, shot.id, next);
    setOwner((o) => ({ ...o, busy: null, inShowcase: ok ? next : o.inShowcase }));
    if (!ok) say(OWNER_WORDS.showcaseFailed, "error");
    setCardOpen(false);
  }

  /** The web's toggleShotComments: a switch, so the card stays open. */
  async function toggleComments() {
    if (owner.commentsOff === undefined) return;
    const next = !owner.commentsOff;
    setOwner((o) => ({ ...o, busy: "comments" }));
    const problem = await setCommentsOff(supabase as never, "shot", shot.id, next);
    setOwner((o) => ({ ...o, busy: null, commentsOff: problem ? o.commentsOff : next }));
    if (problem) say(problem, "error");
    else say(next ? OWNER_WORDS.commentsOff : OWNER_WORDS.commentsOn, "success");
  }

  /** The web's archiveShot: off every feed, this reel included. */
  async function archive() {
    setOwner((o) => ({ ...o, busy: "archive" }));
    const problem = await setArchived(supabase as never, "shot", shot.id, true);
    setOwner((o) => ({ ...o, busy: null }));
    if (problem) {
      say(problem, "error");
      return;
    }
    setCardOpen(false);
    onGone(shot.id);
    say(OWNER_WORDS.archived, "success");
  }

  /** The web's toggleSoundSave, kept the way the sound page keeps it. */
  async function toggleSoundSave() {
    if (!viewerId || soundSaved === undefined || soundSavePending) return;
    const was = soundSaved;
    setSoundSavePending(true);
    setSoundSaved(!was);
    void Haptics.selectionAsync();
    const ok = was ? await unsaveSound(supabase as never, viewerId, sound.id) : await saveSound(supabase as never, viewerId, sound);
    setSoundSavePending(false);
    if (!ok) {
      setSoundSaved(was);
      say("Couldn't update that. Try again.", "error");
      return;
    }
    say(was ? "Removed from your Library" : "Sound saved to your Library", "success");
  }

  async function copyLink() {
    try {
      await Clipboard.setStringAsync(shotLink(shot.id));
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      say("Link copied", "success");
    } catch {
      say("Couldn't copy that link", "error");
    }
  }

  async function muteAuthor() {
    if (await muteUser(supabase as never, shot.user_id)) onMuted(shot, who);
    else say(QUIET_COPY.muteFailed, "error");
  }
  const half = height * TALK;
  /** The clip fills the width from the top; what is left under it takes its tone. */
  const clip = clipHeight(width, height);
  const up = aboveComments(width, height, clip);
  /** 0 with the comments resting at half the screen, 1 with them gone; everything that makes room follows it. */
  const stage = {
    transform: [
      { translateY: talk.y.interpolate({ inputRange: [0, half], outputRange: [up.shift, 0], extrapolate: "clamp" }) },
      { scale: talk.y.interpolate({ inputRange: [0, half], outputRange: [up.scale, 1], extrapolate: "clamp" }) },
      { scale: zoom },
    ],
  };
  const lineUp = { transform: [{ translateY: talk.y.interpolate({ inputRange: [0, half], outputRange: [-half, 0], extrapolate: "clamp" }) }] };
  const link = firstPreviewable(caption);

  return (
    <View style={[styles.page, { height, backgroundColor: talking ? "#000000" : tone.dark }]} {...fingers}>
      <Animated.View style={[styles.fill, stage]}>
        {/* The clip's own box: 9:16 from the top, as the web's CLIP_BOX. */}
        <View style={[styles.clip, { height: clip }]}>
        {/* The poster, under the video, so the page is never black. */}
        {shot.poster_url && (
          <Image
            source={{ uri: shot.poster_url }}
            style={styles.fill}
            resizeMode="contain"
            accessibilityLabel={`Shot by ${name}`}
          />
        )}
        {/* The whole frame, never cropped to the screen: the web's object-contain. */}
        <VideoView
          player={player}
          style={styles.video}
          contentFit="contain"
          nativeControls={false}
          // A surface of its own does not follow a scale frame by frame; this one is drawn with the page.
          surfaceType="textureView"
          accessibilityLabel={`Shot by ${name}`}
        />

        <ShotWords layers={shot.layers} width={width} height={clip} />
        </View>

        {/* One tap plays or pauses, two hype, as on the web. */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={paused ? "Play Shot" : "Pause Shot"}
          onPress={taps.tap}
          style={styles.fill}
        />
        {buffering && running && (
          <View pointerEvents="none" style={[styles.fill, styles.centre]}>
            <ActivityIndicator size={40} color="rgba(255,255,255,0.8)" />
          </View>
        )}
        {pop > 0 && (
          <View pointerEvents="none" style={[styles.fill, styles.centre]}>
            <HypePop key={pop} />
          </View>
        )}
        <Animated.View pointerEvents="none" style={[styles.fill, styles.centre, { opacity: icon }]}>
          <View style={styles.playMark}>
            {paused ? (
              <Play size={30} color="#ffffff" fill="#ffffff" style={{ marginLeft: 4 }} />
            ) : (
              <Pause size={28} color="#ffffff" fill="#ffffff" />
            )}
          </View>
        </Animated.View>
      </Animated.View>

      {!talking && <ShotShade clip={clip} tone={tone.dark} open={captionOpen} />}

      {/* Back, top left, as the web's, and only on a Shot opened from
          somewhere: on the tab there is nowhere to go back to. */}
      {onBack && (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Go back"
        hitSlop={4}
        onPress={onBack}
        style={[styles.chip, { left: 12, top: topInset + 12 }]}
      >
        <ChevronLeft size={22} color="#ffffff" />
      </Pressable>
      )}

      {watchedBefore && active && <WatchedPill top={topInset + 16} />}

      {/* Mute, top right. */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={muted ? "Unmute" : "Mute"}
        hitSlop={4}
        onPress={onToggleMute}
        style={[styles.chip, { right: 12, top: topInset + 12 }]}
      >
        {muted ? <VolumeX size={20} color="#ffffff" /> : <Volume2 size={20} color="#ffffff" />}
      </Pressable>

      {/* The action rail: the web's bottom-6 right-3 gap-2 column of
          RailButtons, a count under each only when there is one. */}
      <View style={[styles.rail, talking && styles.away]}>
        {/* On a clip white would be lost on, the buttons get a dark case. It
            ends above the disc, which has a sleeve of its own. */}
        <View style={[styles.actions, tone.bright && styles.case]}>
        <RailButton
          label={hype.state.hyped ? "Remove your hype" : "Hype this Shot"}
          count={shows.hypes ? hype.state.count : undefined}
          tint={hype.state.hyped ? palette.hype : undefined}
          selected={hype.state.hyped}
          busy={hype.pending}
          onPress={pressHype}
        >
          <HypeStar size={29} hyped={hype.state.hyped} color="#ffffff" fx={fx} />
        </RailButton>

        <RailButton
          label="Comments"
          count={comments}
          onPress={() => setTalking(true)}
        >
          <CommentIcon size={28} color="#ffffff" />
        </RailButton>

        <HoldButton label={shares ? `Share, ${shares}` : "Share"} hint="Hold to send to a friend" {...quickShare.press} style={styles.railItem}>
          <ShareIcon size={27} color="#ffffff" strokeWidth={2.5} />
          {shares ? <Text style={styles.railCount}>{shares}</Text> : null}
        </HoldButton>

        {shows.rehype && (
          <RailButton
            label={rehyped ? "Rehyped" : "Rehype"}
            count={rehypeCount}
            tint={rehyped ? palette.accent : undefined}
            selected={rehyped}
            busy={rehypePending}
            onPress={() => void toggleRehype()}
          >
            <RehypeIcon size={28} active={rehyped} color="#ffffff" />
          </RailButton>
        )}

        <HoldButton label={saved ? "In your Library. Tap for playlists, hold to file" : "Save"} hint="Hold for your playlists" selected={saved} {...saveMenus.press} style={styles.railItem}>
          <Bookmark size={28} color={saved ? palette.accent : "#ffffff"} fill={saved ? palette.accent : "none"} />
        </HoldButton>
        </View>

        {/* The sound and the menu in one button: the web's ShotSound disc,
            which opens the sound card (report and block are inside it). */}
        <SoundDisc track={sound} spinning={running} onPress={openCard} expanded={cardOpen} />
      </View>

      <SoundCard
        track={sound}
        open={cardOpen}
        reelHeight={height}
        onClose={() => setCardOpen(false)}
        isOwner={isOwner}
        who={who}
        face={<Avatar name={name} hue={profile?.avatar_hue ?? 200} size={18} src={profile?.avatar_url} />}
        saved={viewerId ? soundSaved : undefined}
        owner={isOwner ? owner : undefined}
        actions={{
          onOpenSound: () => router.push({ pathname: "/sound/[trackId]", params: { trackId: sound.id } }),
          onToggleSave: () => void toggleSoundSave(),
          onCopyLink: () => void copyLink(),
          onNotInterested: () => onNotInterested(shot.id),
          onMute: () => void muteAuthor(),
          onReport: () => setSafety({ start: "report", profile: false }),
          onSend: () => setShareOpen(true),
          onReportAccount: () => setSafety({ start: "report", profile: true }),
          onBlock: () => setSafety({ start: "confirm", profile: true }),
          onEditCaption: () => setEditCaption(caption ?? ""),
          onToggleShowcase: () => void toggleShowcase(),
          onToggleComments: () => void toggleComments(),
          onArchive: () => void archive(),
          onDelete: () => onDelete(shot),
        }}
      />
      {safety && (
        <SafetyMenu
          key={`${safety.start}-${safety.profile}`}
          open
          startAt={safety.start}
          onClose={() => setSafety(null)}
          target={safety.profile ? { type: "profile", id: shot.user_id, authorId: shot.user_id, username: profile?.username } : target}
          viewerId={viewerId}
          onBlocked={onBlocked}
        />
      )}

      {/* Author and caption: the web's pl-4 pr-[72px] pb-[18px] gap-1.5 block. */}
      <View style={[styles.words, talking && styles.away]} pointerEvents="box-none">
        {/* Who passed this on, and who you follow that hyped it. */}
        <FaceDeck seated={faces} here={active} size={28} onPick={(p) => (p.mark === "hype" ? setHypedBy(true) : setReplyTo(p))} />
        <View style={styles.who}>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={`${name}'s profile`}
          disabled={!profile?.username}
          onPress={() =>
            profile?.username &&
            router.push({ pathname: "/u/[username]", params: { username: profile.username } })
          }
          style={styles.author}
        >
          <View style={styles.avatarShadow}>
            <AvatarFrame wearer={profile} size={36}>
              <Avatar name={name} hue={profile?.avatar_hue ?? 200} size={36} src={profile?.avatar_url} />
            </AvatarFrame>
          </View>
          <Text style={styles.handle} numberOfLines={1}>
            {profile?.username ? `@${profile.username}` : name}
          </Text>
        </Pressable>
        {viewerId && !isOwner ? <ShotFollow me={viewerId} authorId={shot.user_id} active={active} /> : null}
        </View>
        <ShotLine caption={caption} track={sound} active={active} open={captionOpen} onOpen={setCaptionOpen} />
        {/* A link in the caption: a chip naming the site. No card over the clip. */}
        {link ? (
          <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(link)} style={styles.linkChip}>
            <Link2 size={14} strokeWidth={2.4} color="#ffffff" />
            <Text numberOfLines={1} style={styles.linkText}>
              {hostLabel(link)}
            </Text>
          </Pressable>
        ) : null}
      </View>

      <Animated.View pointerEvents="box-none" style={[styles.fill, lineUp]}>
        <ReelLine player={player} active={active} running={running} start={trim.start} end={trim.end} width={width} onHold={setScrubbing} />
      </Animated.View>
      <CommentsSheet sheet={talk} shotId={shot.id} ownerId={shot.user_id} onCount={setComments} />

      {quickShare.overlay}
      {saveMenus.overlay}
      <ReplySheet person={replyTo} shotId={shot.id} onClose={() => setReplyTo(null)} />
      <HypedBySheet open={hypedBy} shotId={shot.id} total={shows.hypes ? hype.state.count : null} friendCount={people.friendCount} onClose={() => setHypedBy(false)} />
      {shareOpen && <ShareSheet open={shareOpen} onClose={() => setShareOpen(false)} kind="shot" id={shot.id} />}

      {/* The web's Edit caption sheet: the box, its count, Save caption. */}
      {editCaption !== null && (
        <Sheet
          open
          onClose={() => setEditCaption(null)}
          title="Edit caption"
          footer={
            <Pressable
              accessibilityRole="button"
              disabled={savingCaption}
              onPress={() => void saveCaption()}
              style={[styles.saveCaption, savingCaption && styles.dim]}
            >
              {savingCaption ? (
                <ActivityIndicator size="small" color={palette.accentInk} />
              ) : (
                <Text style={styles.saveCaptionText}>Save caption</Text>
              )}
            </Pressable>
          }
        >
          <TextInput
            autoFocus
            multiline
            value={editCaption}
            onChangeText={(t) => setEditCaption(t.slice(0, CAPTION_MAX))}
            maxLength={CAPTION_MAX}
            accessibilityLabel="Caption"
            placeholder="Say something about it…"
            placeholderTextColor={palette.faint}
            style={styles.captionInput}
          />
          <Text style={styles.captionCount}>
            {editCaption.length}/{CAPTION_MAX}
          </Text>
        </Sheet>
      )}
    </View>
  );
}

/** The session's access token, for the site's routes (the phone has no cookie there). */
async function accessToken(): Promise<string | null> {
  try {
    const { session } = tolerate<{ session: Session | null }>(await supabase.auth.getSession(), "session");
    return session?.access_token ?? null;
  } catch {
    return null;
  }
}

/** Two fingers on the picture. The page takes the touch from the reel under it the moment there are two. */
function zoomWith(zoom: Animated.Value, onPinching: (on: boolean) => void) {
  const p = pinch({
    start() {
      onPinching(true);
      void Haptics.selectionAsync();
    },
    scale: (to) => zoom.setValue(to),
    end() {
      onPinching(false);
      // A look, not a mode: 220ms ease-out back to where it was.
      Animated.timing(zoom, { toValue: 1, duration: 220, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
    },
  });
  return PanResponder.create({
    onStartShouldSetPanResponderCapture: (e) => p.wants(e.nativeEvent.touches),
    onMoveShouldSetPanResponderCapture: (e) => p.wants(e.nativeEvent.touches),
    onPanResponderTerminationRequest: () => false,
    onShouldBlockNativeResponder: () => true,
    onPanResponderMove: (e) => p.move(e.nativeEvent.touches),
    onPanResponderRelease: () => p.stop(),
    onPanResponderTerminate: () => p.stop(),
  }).panHandlers;
}

/** Writes to the player, outside the component: the compiler forbids writing to a hook's value. */
function seek(player: VideoPlayer, t: number) {
  player.currentTime = t;
}
function setSound(player: VideoPlayer, muted: boolean, volume: number) {
  player.muted = muted;
  player.volume = volume;
}

/**
 * The web's RailButton: min-h-11 column, gap-0.5, the count in 11px bold
 * under the icon and left out when there are none.
 */
function RailButton({
  label,
  count,
  tint,
  selected,
  busy,
  onPress,
  children,
}: {
  label: string;
  count?: number;
  /** The count's colour, which is the icon's once it is on. */
  tint?: string;
  selected?: boolean;
  busy?: boolean;
  onPress: () => void;
  children: React.ReactNode;
}) {
  const shown = count && count > 0 ? formatCount(count) : null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={shown ? `${label}, ${shown}` : label}
      accessibilityState={{ selected: !!selected, busy: !!busy }}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [styles.railItem, pressed && styles.pressed]}
    >
      {children}
      {shown ? <Text style={[styles.railCount, tint ? { color: tint } : null]}>{shown}</Text> : null}
    </Pressable>
  );
}

const SHADOW = { textShadowColor: "rgba(0, 0, 0, 0.5)", textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2 };

const styles = StyleSheet.create({
  /** While the comments are up a Shot is only its picture, as on the web. Kept mounted, so nothing starts over. */
  away: { display: "none" },
  // The web's .input, rows={3}: rounded-2xl border surface px-4 py-3 text-sm.
  captionInput: {
    minHeight: 84,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingHorizontal: 16,
    paddingVertical: 12,
    color: palette.foreground,
    fontFamily: family.normal,
    fontSize: type.sm,
    textAlignVertical: "top",
  },
  // text-right text-[11px] text-faint, inside gap-3
  captionCount: { marginTop: 12, textAlign: "right", color: palette.faint, fontFamily: family.normal, fontSize: 11 },
  // h-12 rounded-xl bg-accent text-sm font-bold text-accent-ink
  saveCaption: { height: 48, alignItems: "center", justifyContent: "center", borderRadius: 12, backgroundColor: palette.accent },
  saveCaptionText: { color: palette.accentInk, fontFamily: family.bold, fontSize: type.sm },
  dim: { opacity: 0.6 },
  // The Undo strip: the scheduled list's, over the reel.
  strip: {
    position: "absolute",
    alignSelf: "center",
    maxWidth: "90%",
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 999,
    backgroundColor: palette.elevated,
    borderWidth: 1,
    borderColor: palette.border,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  stripText: { flexShrink: 1, color: palette.foreground, fontFamily: family.semibold, fontSize: 12 },
  stripAction: { color: palette.accent, fontFamily: family.bold, fontSize: 12 },
  page: { width: "100%", backgroundColor: "#000000", overflow: "hidden" },
  fill: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0 },
  centre: { alignItems: "center", justifyContent: "center" },
  playMark: { width: 64, height: 64, borderRadius: 32, backgroundColor: "rgba(0, 0, 0, 0.4)", alignItems: "center", justifyContent: "center" },
  clip: { position: "absolute", left: 0, right: 0, top: 0 },
  // Sized outright: pinned edges alone leave a video at its own size in a browser.
  video: { position: "absolute", left: 0, top: 0, width: "100%", height: "100%" },
  // h-10 w-10 rounded-[14px] bg-[rgba(10,10,10,0.52)]
  chip: { position: "absolute", width: 40, height: 40, borderRadius: 14, backgroundColor: "rgba(10, 10, 10, 0.52)", alignItems: "center", justifyContent: "center" },

  // absolute bottom-3.5 right-2 z-30 gap-2
  rail: { position: "absolute", right: 8, bottom: 14, alignItems: "center", gap: 8, zIndex: 30 },
  // w-12 gap-1.5, and on a bright clip rounded-2xl py-1
  actions: { width: 48, alignItems: "center", gap: 6 },
  case: { borderRadius: 16, paddingVertical: 4, backgroundColor: "rgba(10, 10, 10, 0.72)" },
  railItem: { minHeight: 44, minWidth: 44, alignItems: "center", justifyContent: "center", gap: 3 },
  pressed: { transform: [{ scale: 0.9 }] },
  railCount: { color: "#ffffff", fontFamily: family.bold, fontSize: 13, lineHeight: 15, fontVariant: ["tabular-nums"], ...SHADOW },

  words: { zIndex: 20, position: "absolute", left: 0, right: 0, bottom: 0, paddingLeft: 16, paddingRight: 72, paddingBottom: 18, gap: 6 },
  who: { flexDirection: "row", alignItems: "center", gap: 10 },
  author: { flexShrink: 1, minHeight: 44, flexDirection: "row", alignItems: "center", gap: 10 },
  // shadow-[0_1px_8px_rgba(0,0,0,0.55)], on the avatar's own 30% corner
  avatarShadow: { borderRadius: 36 * 0.3, boxShadow: "0 1px 8px rgba(0, 0, 0, 0.55)" },
  handle: { color: "#ffffff", fontFamily: family.bold, fontSize: 15, flexShrink: 1, ...SHADOW },

  // self-start rounded-xl bg-black/60 px-2.5 py-1.5 gap-1.5 text-xs font-bold
  linkChip: { alignSelf: "flex-start", maxWidth: "100%", flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 12, backgroundColor: "rgba(0, 0, 0, 0.6)", paddingHorizontal: 10, paddingVertical: 6 },
  linkText: { flexShrink: 1, color: "#ffffff", fontFamily: family.bold, fontSize: 12 },

  gap: { marginTop: 10 },
  retry: {
    marginTop: 24,
    backgroundColor: palette.accent,
    borderRadius: radius.pill,
    paddingHorizontal: 22,
    minHeight: 44,
    minWidth: 120,
    alignItems: "center",
    justifyContent: "center",
  },
  retryText: { color: palette.accentInk, fontFamily: family.bold, fontSize: type.sm },
});
