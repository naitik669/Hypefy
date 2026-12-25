import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import { VideoView, useVideoPlayer, type VideoPlayer } from "expo-video";
import { LayoutGrid, MoreHorizontal, X } from "lucide-react-native";
import { showDurationMs, showMediaKind } from "@hypefy/core/show-media";
import { storyGesture } from "@hypefy/core/story-gesture";
import { timeAgo } from "@hypefy/core/time";
import type { User } from "@supabase/supabase-js";
import { tolerate } from "@hypefy/core/query";
import { supabase } from "@/supabase";
import { Avatar } from "@/avatar";
import { SafetyMenu } from "@/safety/SafetyMenu";
import { ShowMenu } from "@/own/ShowMenu";
import { ResultsSheet } from "@/shows/ResultsSheet";
import { safetyRows } from "@/safety/menu";
import { loadReel, recordView, type ReelShow } from "@/shows/reel";
import { LayerStack } from "@/shows/LayerStack";
import { hasUndrawn } from "@/shows/layers";
import { preview } from "@/music/preview";
import { loadEmbeds, type EmbedState } from "@/shows/embeds";
import { hasQuestion, hasTallied, loadMyAnswers, loadTallies, type PollState } from "@/shows/answer";
import { hasLive, hasMeter, hypeShow, loadShowHyped, loadStickerState } from "@/shows/stickers";
import { EMPTY_STICKER_STATE, type StickerState } from "@hypefy/core/show-stickers";
import { markWatched } from "@/shows/ring";
import { base, palette, type, family, radius } from "@/theme";

/**
 * Watching Shows: the web's ShowViewer (src/components/shows/ShowViewer.tsx)
 * for the parts that make it a viewer. One person's live Shows, oldest
 * first (or one shared Show's), a bar per Show along the top, the face,
 * name and time, the caption at the foot. Tap the left third to go back,
 * the rest to go on; swipe sideways to move, down to leave; hold to pause.
 * The gesture rules are core's storyGesture, the same as the web's.
 *
 * A view is recorded as the web records it (viewers only, once each), and
 * the bubble on Home greys when you come back.
 *
 * What was arranged on the picture is drawn over it, above the gesture
 * surface and below the chrome, as the web's is: words, emoji, songs,
 * mentions, tags, links, places and times (src/shows/LayerStack.tsx).
 *
 * Not ported yet, and said here rather than hidden: polls, questions and
 * the other layers that answer back (a Show that carries one says so at
 * the foot), Hype, replies, and who has watched your own with its view
 * count. On somebody else's the ⋯ menu is Report and Block; on your own it
 * is the web's owner menu, Showcase and Delete (own/ShowMenu).
 */

/** Moves the player; a function because the player is a hook's value. */
function seek(player: VideoPlayer, secs: number): void {
  player.currentTime = secs;
}

export default function ShowScreen() {
  const { showId } = useLocalSearchParams<{ showId: string }>();
  const [reel, setReel] = useState<{ shows: ReelShow[]; start: number } | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    let dropped = false;
    void (async () => {
      try {
        const [who, found] = await Promise.all([supabase.auth.getUser(), loadReel(supabase as never, String(showId))]);
        if (dropped) return;
        setViewerId(tolerate<{ user: User | null }>(who, "who is signed in")?.user?.id ?? null);
        setReel(found);
        if (found) setIdx(found.start);
      } catch (e) {
        if (!dropped) setError(e instanceof Error ? e.message : "That didn't load.");
      }
    })();
    return () => {
      dropped = true;
    };
  }, [showId]);

  const close = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace("/home");
  }, []);

  if (error) {
    return (
      <View style={[base.screen, base.centre]}>
        <Text style={base.title}>{"That didn't load"}</Text>
        <Text style={[base.body, styles.gapText]}>{error}</Text>
        <Pressable accessibilityRole="button" style={styles.cta} onPress={close}>
          <Text style={styles.ctaText}>Go back</Text>
        </Pressable>
      </View>
    );
  }
  if (reel === undefined) {
    return (
      <View style={[styles.full, base.centre]}>
        <ActivityIndicator color={palette.accent} />
      </View>
    );
  }
  if (reel === null) {
    // The web's GoneScreen for a Show, in its words.
    return (
      <View style={[base.screen, base.centre]}>
        <Text style={base.title}>{"This Show's off air"}</Text>
        <Text style={[base.body, styles.gapText]}>{"It was deleted, expired, or isn't available right now."}</Text>
        <Pressable accessibilityRole="button" style={styles.cta} onPress={close}>
          <Text style={styles.ctaText}>Go back</Text>
        </Pressable>
      </View>
    );
  }

  const show = reel.shows[idx];
  return (
    <OneShow
      key={show.id}
      show={show}
      idx={idx}
      total={reel.shows.length}
      viewerId={viewerId}
      onNext={() => (idx < reel.shows.length - 1 ? setIdx(idx + 1) : close())}
      onPrev={() => idx > 0 && setIdx(idx - 1)}
      onClose={close}
      onBlocked={close}
    />
  );
}

/**
 * One Show on screen. Exported for the Showcase player
 * (app/showcase/[showcaseId]/index.tsx), which plays a board through this same
 * screen, as the web's board page reuses its ShowViewer.
 */
export function OneShow({
  show,
  idx,
  total,
  viewerId,
  onNext,
  onPrev,
  onClose,
  onBlocked,
  board,
}: {
  show: ReelShow;
  idx: number;
  total: number;
  viewerId: string | null;
  onNext: () => void;
  onPrev: () => void;
  onClose: () => void;
  onBlocked: () => void;
  /**
   * Playing a Showcase board (web `board` + `hideMenu`): the header says
   * where in the board you are, and the ⋯ menu is left out, because every
   * action in it acts on the Show's own row rather than the board's entry.
   * `reactable` is false for a Shot or an upload on a board, which has no
   * Show row to take a view.
   */
  board?: { id: string; title: string; reactable: boolean };
}) {
  const insets = useSafeAreaInsets();
  const [progress, setProgress] = useState(0);
  const [held, setHeld] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [frame, setFrame] = useState({ width: 0, height: 0 });
  const width = frame.width;
  const [calloutOpen, setCalloutOpen] = useState(false);
  /** Which of your own stickers' results are open; null is closed (the web's `results`). */
  const [results, setResults] = useState<string | null>(null);
  const [clipSecs, setClipSecs] = useState<number | null>(null);
  /*
   * Another screen pushed over this one (a profile from a mention, the Show
   * creator from Add yours). The phone's stack keeps the viewer mounted
   * underneath, where the web's navigation unmounts it, so its clock must
   * hold: left running, it reaches the end and close()'s router.back()
   * takes away the screen on top instead.
   */
  const [away, setAway] = useState(false);
  useFocusEffect(
    useCallback(() => {
      setAway(false);
      return () => setAway(true);
    }, []),
  );
  const paused = held || menuOpen || calloutOpen || results !== null || away;
  const undrawn = hasUndrawn(show.layers);

  // The Show's song plays while it is up, pauses with its clock (hold, menu,
  // a callout, a screen on top), and stops when the viewer closes — the
  // web's ShowViewer effect. Only the part its author picked, round and round.
  const song = show.song;
  useEffect(() => {
    if (!song) return;
    if (paused) preview.pause();
    else preview.ensurePlaying(song, song.length ? { loop: true } : undefined);
  }, [song, paused]);
  useEffect(() => () => preview.stop(), []);

  /*
   * What the server knows about this Show's polls, and what you answered
   * its questions: one call each, and none for a Show that carries neither,
   * as the web's viewer does.
   */
  const [polls, setPolls] = useState<Record<string, PollState>>({});
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [stickers, setStickers] = useState<StickerState>(EMPTY_STICKER_STATE);
  const [hyped, setHyped] = useState(false);
  const [embeds, setEmbeds] = useState<Record<string, EmbedState>>({});
  useEffect(() => {
    let dropped = false;
    void (async () => {
      const [tallies, mine, live, hypedIt, looked] = await Promise.all([
        hasTallied(show.layers) ? loadTallies(supabase as never, show.id) : Promise.resolve({}),
        hasQuestion(show.layers) ? loadMyAnswers(supabase as never, show.id, viewerId) : Promise.resolve({}),
        hasLive(show.layers) ? loadStickerState(supabase as never, show.id) : Promise.resolve(EMPTY_STICKER_STATE),
        hasMeter(show.layers) ? loadShowHyped(supabase as never, show.id, viewerId) : Promise.resolve(false),
        // What its posts, Shots and Hype cards look like now; none asked for when it carries none.
        loadEmbeds(supabase as never, show.layers),
      ]);
      if (dropped) return;
      setEmbeds(looked);
      setPolls(tallies);
      setAnswers(mine);
      setStickers(live);
      setHyped(hypedIt);
    })();
    return () => {
      dropped = true;
    };
  }, [show.id, show.layers, viewerId]);
  const video = showMediaKind(show.media_url) === "video";

  // Seen, here and on the server, the moment it is on screen.
  const countsView = board ? board.reactable : true;
  useEffect(() => {
    if (!countsView) return;
    markWatched(show.id);
    void recordView(supabase as never, show, viewerId);
  }, [show, viewerId, countsView]);

  // Measured over the window that plays, as the web's bar is.
  const start = show.trim_start ?? 0;
  const windowSecs = clipSecs == null ? null : Math.max(0, (show.trim_end ?? clipSecs) - start);
  const duration = showDurationMs(show.media_url, windowSecs);

  // The clock. Elapsed time is kept across pauses, so a hold resumes where it was.
  const elapsed = useRef(0);
  const next = useRef(onNext);
  useEffect(() => {
    next.current = onNext;
  });
  useEffect(() => {
    if (paused) return;
    let last = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      elapsed.current += now - last;
      last = now;
      const p = Math.min(elapsed.current / duration, 1);
      setProgress(p);
      if (p >= 1) {
        clearInterval(timer);
        next.current();
      }
    }, 50);
    return () => clearInterval(timer);
  }, [paused, duration]);

  const press = useRef<{ x: number; y: number; t: number } | null>(null);
  const layout = useRef({ width: 0, prev: onPrev, next: onNext, close: onClose });
  useEffect(() => {
    layout.current = { width, prev: onPrev, next: onNext, close: onClose };
  });
  const pan = useStoryPan(press, layout, setHeld);

  const target = { type: "show" as const, id: show.id, authorId: show.user_id, username: show.author.username };
  const own = !!viewerId && viewerId === show.user_id;
  const hasMenu = !board && (own || safetyRows(target, viewerId).length > 0);

  return (
    <View style={styles.full} onLayout={(e: LayoutChangeEvent) =>
        setFrame({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })
      }>
      <View style={StyleSheet.absoluteFill} {...pan.panHandlers}>
        {video ? (
          <ShowClip show={show} paused={paused} onLength={setClipSecs} />
        ) : (
          <Image
            source={{ uri: show.media_url }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            accessibilityLabel={`Show by ${show.author.name}`}
          />
        )}
      </View>

      {/* What was arranged on the picture: above the surface, so a press on
          a sticker is the sticker's, and below the chrome. */}
      <LayerStack
        layers={show.layers}
        frame={frame}
        live={{
          showId: show.id,
          polls,
          answers,
          stickers,
          isAuthor: viewerId === show.user_id,
          onResults: viewerId === show.user_id ? setResults : undefined,
          hyped,
          embeds,
          // The Hype meter hypes, never un-hypes; the server says whether it took.
          onHype: () => {
            setHyped(true);
            void hypeShow(supabase as never, show).then(setHyped);
          },
        }}
        onHold={setCalloutOpen}
      />

      {/* Progress bars */}
      <View pointerEvents="none" style={[styles.bars, { top: insets.top + 12 }]}>
        {Array.from({ length: total }).map((_, i) => (
          <View key={i} style={styles.bar}>
            <View
              style={[styles.barFill, { width: i < idx ? "100%" : i === idx ? `${progress * 100}%` : "0%" }]}
            />
          </View>
        ))}
      </View>

      {/* Header */}
      <View style={[styles.header, { top: insets.top + 28 }]} pointerEvents="box-none">
        <Avatar name={show.author.name} hue={show.author.hue} size={36} src={show.author.avatarUrl} />
        <View style={styles.who} pointerEvents="none">
          <Text style={styles.name} numberOfLines={1}>
            {show.author.name}
          </Text>
          <Text style={styles.when} numberOfLines={1}>
            {board ? `${board.title} · ${idx + 1} of ${total}` : timeAgo(show.created_at)}
          </Text>
        </View>
        {board && (
          // The web's grid button: every item of the board, on a page of its own.
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`See all of ${board.title}`}
            hitSlop={8}
            onPress={() => router.push(`/showcase/${board.id}/grid`)}
            style={[styles.icon, styles.gridButton]}
          >
            <LayoutGrid size={18} color="#fff" />
          </Pressable>
        )}
        {hasMenu && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={own ? "Show options" : "Report or block"}
            hitSlop={8}
            onPress={() => setMenuOpen(true)}
            style={styles.icon}
          >
            <MoreHorizontal size={22} color="#fff" />
          </Pressable>
        )}
        <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={8} onPress={onClose} style={styles.icon}>
          <X size={22} color="#fff" />
        </Pressable>
      </View>

      {(show.caption || undrawn) && (
        <View pointerEvents="none" style={[styles.foot, { paddingBottom: insets.bottom + 20 }]}>
          {show.caption ? <Text style={styles.caption}>{show.caption}</Text> : null}
          {undrawn ? (
            <Text style={styles.note}>{"This Show has stickers the app can't show yet. Open it on the web to see everything."}</Text>
          ) : null}
        </View>
      )}

      {viewerId === show.user_id && (
        <ResultsSheet showId={show.id} layers={show.layers} focus={results} onClose={() => setResults(null)} />
      )}

      {hasMenu && own && <ShowMenu open={menuOpen} onClose={() => setMenuOpen(false)} show={show} onDeleted={onClose} />}
      {hasMenu && !own && (
        <SafetyMenu
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          target={target}
          viewerId={viewerId}
          onBlocked={onBlocked}
        />
      )}
    </View>
  );
}

type PressRef = { current: { x: number; y: number; t: number } | null };
type LayoutRef = { current: { width: number; prev: () => void; next: () => void; close: () => void } };

/**
 * The surface's gesture, made once. Its callbacks read the refs when a
 * finger moves, never during render; core's storyGesture decides the move.
 */
function useStoryPan(press: PressRef, layout: LayoutRef, setHeld: (held: boolean) => void) {
  const [pan] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => {
        press.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY, t: Date.now() };
        setHeld(true);
      },
      onPanResponderRelease: (e) => {
        const from = press.current;
        press.current = null;
        setHeld(false);
        if (!from) return;
        const move = storyGesture({
          dx: e.nativeEvent.pageX - from.x,
          dy: e.nativeEvent.pageY - from.y,
          ms: Date.now() - from.t,
          x: e.nativeEvent.pageX,
          width: layout.current.width,
        });
        if (move === "next") layout.current.next();
        else if (move === "prev") layout.current.prev();
        else if (move === "close") layout.current.close();
      },
      onPanResponderTerminate: () => {
        press.current = null;
        setHeld(false);
      },
    }),
  );
  return pan;
}

/** A clip, from its trim start, held when the Show is held. */
function ShowClip({
  show,
  paused,
  onLength,
}: {
  show: ReelShow;
  paused: boolean;
  onLength: (secs: number) => void;
}) {
  const player = useVideoPlayer(show.media_url, (p) => {
    p.loop = false;
    p.muted = false;
    if (show.trim_start) p.currentTime = show.trim_start;
  });
  useEffect(() => {
    const sub = player.addListener("sourceLoad", ({ duration }) => {
      if (duration > 0) onLength(duration);
    });
    return () => sub.remove();
  }, [player, onLength]);
  useEffect(() => {
    if (paused) player.pause();
    else player.play();
  }, [paused, player]);
  // The end of the window: the clock moves on, but a clip that ran past it
  // would show the part its author cut.
  useEffect(() => {
    if (show.trim_end == null) return;
    const timer = setInterval(() => {
      if (player.currentTime >= (show.trim_end ?? Infinity)) {
        player.pause();
        seek(player, show.trim_end ?? 0);
      }
    }, 200);
    return () => clearInterval(timer);
  }, [player, show.trim_end]);
  return (
    <>
      {show.poster_url ? (
        <Image source={{ uri: show.poster_url }} style={StyleSheet.absoluteFill} contentFit="cover" />
      ) : null}
      <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} />
    </>
  );
}

const styles = StyleSheet.create({
  /** The web's h-8 w-8 rounded-[11px] bg-black/30 square. */
  gridButton: { width: 32, height: 32, borderRadius: 11, backgroundColor: "rgba(0,0,0,0.3)" },
  full: { flex: 1, backgroundColor: "#000" },
  bars: { position: "absolute", left: 0, right: 0, flexDirection: "row", gap: 4, paddingHorizontal: 12 },
  bar: { flex: 1, height: 3, borderRadius: 2, overflow: "hidden", backgroundColor: "rgba(255,255,255,0.25)" },
  barFill: { height: "100%", borderRadius: 2, backgroundColor: "#fff" },
  header: {
    position: "absolute",
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 12,
  },
  who: { flex: 1, minWidth: 0 },
  name: { color: "#fff", fontSize: type.sm, fontFamily: family.bold },
  when: { color: "rgba(255,255,255,0.55)", fontSize: type.xs, fontFamily: family.normal },
  icon: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  foot: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 16,
    paddingTop: 40,
    gap: 8,
    backgroundColor: "rgba(0,0,0,0.35)",
  },
  caption: { color: "#fff", fontSize: type.sm, fontFamily: family.medium },
  note: { color: "rgba(255,255,255,0.6)", fontSize: type.xs, fontFamily: family.normal },
  gapText: { marginTop: 10, marginBottom: 6, textAlign: "center", paddingHorizontal: 24 },
  cta: {
    marginTop: 16,
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: radius.pill,
    backgroundColor: palette.accent,
  },
  ctaText: { color: palette.accentInk, fontSize: type.base, fontFamily: family.semibold },
});
