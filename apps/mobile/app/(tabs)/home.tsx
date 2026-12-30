import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router, useFocusEffect, useScrollToTop } from "expo-router";
import { navSpace } from "@hypefy/tokens";
import type { User } from "@supabase/supabase-js";
import { tolerate } from "@hypefy/core/query";
import { supabase } from "@/supabase";
import { signedIn } from "@/auth/who";
import { onGone, useGone } from "@/own/held";
import { hypersOf, loadFeed, loadHyped, loadScoped, type FeedPost } from "@/feed/load";
import { isRenderable, loadRehyped, loadSaved } from "@/feed/post-view";
import { FeedCard } from "@/feed/FeedCard";
import { ShotFeedCard } from "@/feed/ShotFeedCard";
import { feedShots, mixFeed } from "@/feed/shots-mix";
import { AdCard } from "@/ads/AdCard";
import { useFeedComments } from "@/feed/useFeedComments";
import { NightLine, useNight } from "@/shows/SinceLastNight";
import { FEED_TAB_EMPTY, type FeedTab } from "@hypefy/core/feed-tabs";
import { useFeedTab } from "@/feed/tab";
import { useFeedAds } from "@/ads/useFeedAds";
import { placeShots } from "@hypefy/core/feed-mix";
import type { FeedContext } from "@/feed/load";
import type { Shot } from "@/shots/load";
import { loadShotViewer } from "@/shots/viewer";
import { refreshSeed } from "@hypefy/core/feed-rank";
import { FirstThings } from "@/home/FirstThings";
import { ShowsRow } from "@/shows/ShowsRow";
import { loadRing, type OwnBubble, type RingBubble } from "@/shows/ring";
import { usePullToRefresh } from "@/ui/PullToRefresh";
import { failedLoad, stillTheirs } from "@/ui/refresh-failure";
import { toast } from "@/ui/toast";
import { base, palette, type, family, radius } from "@/theme";

/**
 * Home — the first screen in the app that shows real data.
 *
 * A `FlatList`, not a mapped ScrollView: the candidate window is up to 190
 * posts and each card holds a full-width image. The rules file is explicit
 * about this and it is the one performance decision on the screen that
 * cannot be retrofitted cheaply.
 *
 * `navSpace(bottom inset)` below the last row, the same figure the web's
 * scroll containers leave and the same one Placeholder uses — so content
 * clears the tab bar by arithmetic both clients share rather than by a
 * number typed twice.
 *
 * Three states, all of them said out loud: loading, failed with the reason,
 * and empty. The empty one matters more here than it looks — this account
 * has 30 posts in the whole database, so "nothing yet" is a state real
 * users will hit on day one, and a blank screen reads as a broken feed.
 */
export default function Home() {
  const insets = useSafeAreaInsets();
  const [posts, setPosts] = useState<FeedPost[] | null>(null);
  const [hyped, setHyped] = useState<Set<string>>(new Set());
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [rehyped, setRehyped] = useState<Set<string>>(new Set());
  const [following, setFollowing] = useState<Set<string>>(new Set());
  /** Shots to mix in, best first; core placeShots decides how many and where. */
  const [shots, setShots] = useState<Shot[]>([]);
  /** Blocked and muted, as For You left them out; the scoped tabs do too. */
  const [blocked, setBlocked] = useState<Set<string>>(() => new Set());
  const [shotsHyped, setShotsHyped] = useState<Set<string>>(() => new Set());
  const [shotsSaved, setShotsSaved] = useState<Set<string>>(() => new Set());
  const [shotsRehyped, setShotsRehyped] = useState<Set<string>>(() => new Set());
  /** The Shot most in view, which is the only one that plays. */
  const [playingShot, setPlayingShot] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [ring, setRing] = useState<{ own: OwnBubble; bubbles: RingBubble[] } | null>(null);
  const [focused, setFocused] = useState(true);
  /** Whose feed is on screen, or null when none is: what a failed refresh may keep. */
  const shownFor = useRef<string | null>(null);
  /*
   * Home tapped while on Home goes to the top. The bar emits tabPress for a
   * tap on any tab, and this answers only while Home is the one in front. It
   * does not reload, as the web's bar asks for none; pulling down does that.
   */
  const list = useRef<FlatList>(null);
  /** How tall everything above the first post is. */
  const above = useRef(0);
  useScrollToTop(list);
  /** Your own that you just deleted or archived, wherever you did it. */
  const isGone = useGone();

  /*
   * A Shot plays only while Home is the screen in front: a tab keeps its
   * scene mounted, so without this the clip goes on under the Shots tab.
   */
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );

  /*
   * Which Shot plays: the one at least 60% in view (the web's PLAY_RATIO),
   * none when no Shot is. Lazy useState, not a ref, for the same reasons as
   * the Shots tab: FlatList needs a stable handler and the compiler forbids
   * reading .current in render.
   */
  type Viewable = NonNullable<React.ComponentProps<typeof FlatList>["onViewableItemsChanged"]>;
  /** What is on the list. Kept between renders, so the ads' places are too. */
  const rows = useMemo(() => (posts ?? []).filter((p) => isRenderable(p) && !isGone("post", p.id)), [posts, isGone]);
  const rowIds = useMemo(() => rows.map((p) => p.id), [rows]);
  const shotSlots = useMemo(() => placeShots(rows, shots).map((s) => s.slot), [rows, shots]);
  const { ads, onSeen } = useFeedAds(viewerId, posts, rowIds, shotSlots);
  // What one person said about each card (his note 7), read once for the page
  // rather than twice for every card. Up here with the other page-wide reads,
  // because everything below it can return early.
  const topComments = useFeedComments(rowIds, following, viewerId);
  // His note 6: the Shows fold into a line as you read on, and leave the
  // screen if you keep going (shows/SinceLastNight).
  const night = useNight(ring?.bubbles ?? []);
  /*
   * Following and Hype buddies, which the phone had no way to reach at all
   * before 30 Dec 2026 (the audit's worst finding on the app). The switcher
   * is the wordmark in the top bar, as it is on the website; which tab it
   * is on lives in feed/tab, because the bar and this screen are not each
   * other's parents.
   *
   * Newest first and no ranking, which is what the website does on these
   * two: For You decides what matters, these do not. One page, like For
   * You's — paging further is the same job on both and neither has it here.
   */
  const tab = useFeedTab();
  const [scoped, setScoped] = useState<{
    tab: Exclude<FeedTab, "foryou">;
    posts: FeedPost[] | null;
    failed: boolean;
  } | null>(null);
  const [hypers, setHypers] = useState<string[] | null>(null);
  useEffect(() => {
    if (tab === "foryou" || !viewerId) return;
    let dropped = false;
    void (async () => {
      const ids = tab === "following" ? [...following] : (hypers ?? (await hypersOf(supabase as never, viewerId)));
      if (dropped) return;
      if (tab === "hypers" && hypers === null) setHypers(ids);
      const got = await loadScoped(supabase as never, viewerId, ids, null, blocked, new Set());
      if (dropped) return;
      setScoped({ tab, posts: got?.posts ?? null, failed: got === null });
    })();
    return () => {
      dropped = true;
    };
    // `hypers` is a cache, not a trigger: reading it again would re-ask.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, viewerId, following, blocked]);
  const [onViewable] = useState<Viewable>(
    (): Viewable =>
      ({ viewableItems }) => {
        // Ads go below every post in view, so the ads are told which those are.
        onSeen(viewableItems.flatMap((v) => (v.item as { post?: FeedPost } | null)?.post?.id ?? []));
        const shot = viewableItems.find((v) => (v.item as { kind?: string } | null)?.kind === "shot");
        setPlayingShot(shot ? (shot.item as { shot: Shot }).shot.id : null);
      },
  );
  const [viewabilityConfig] = useState(() => ({ itemVisiblePercentThreshold: 60 }));

  /*
   * The Shows row, read on its own and again whenever Home comes back into
   * view: that return is how a watched bubble greys, and a new Show from
   * somebody appears. A failure leaves the row as it was; the feed under
   * it does not depend on it, and tolerate() has already logged why.
   */
  useFocusEffect(
    useCallback(() => {
      let dropped = false;
      const read = async () => {
        try {
          const me = tolerate<{ user: User | null }>(await supabase.auth.getUser(), "who is signed in")?.user;
          if (!me) return;
          const next = await loadRing(supabase as never, me.id);
          if (!dropped) setRing(next);
        } catch {
          /* the row stays as it was */
        }
      };
      void read();
      // Your own Show deleted, or taken back, while Home is in front (own/held).
      const stop = onGone(() => void read());
      return () => {
        dropped = true;
        stop();
      };
    }, []),
  );

  /**
   * Fetches, and sets no state at all.
   *
   * That separation is not tidiness: react-hooks/set-state-in-effect
   * rejected the first version, and it was right for a reason worth
   * recording. The effect called a `load` whose first line was
   * `setError(null)` — synchronous, during the effect body, which is the
   * cascading render the rule exists to stop. Moving the clear into the
   * callers is what fixes it, not silencing the rule: an event handler may
   * clear state, an effect may not.
   */
  const fetchFeed = useCallback(async (): Promise<
    { kind: "posts"; posts: FeedPost[]; hyped: Set<string>; saved: Set<string>; rehyped: Set<string>; following: Set<string>; blocked: Set<string>; shots: Shot[]; shotsHyped: Set<string>; shotsSaved: Set<string>; shotsRehyped: Set<string>; viewerId: string } | { kind: "failed"; message: string; askedFor: string | null } | { kind: "signed-out" }
  > => {
    let askedFor: string | null = null;
    try {
      const user = signedIn(await supabase.auth.getUser());
      if (!user) return { kind: "signed-out" };
      askedFor = user.id;
      const context: FeedContext = {};
      const posts = await loadFeed(supabase as never, user.id, context);
      const ids = posts.map((p) => p.id);
      /*
       * Everything below needs the posts and nothing below needs each other,
       * so it is all asked at once. The Shots are two steps, one after the
       * other: which ones, then which of those you hyped. Each still fails as
       * it did in turn: a refused hypes read fails the feed, posts' first.
       */
      const shotsRead = (async () => {
        // A fresh seed per load, so pulling to refresh re-rolls which Shots, as on the web.
        const shots = await feedShots(supabase as never, user.id, context, Date.now(), refreshSeed());
        // Which of those Shots you hyped, as loadHyped is for posts.
        // Hyped, saved and rehyped in one read: the Shot card in the feed
        // carries all three controls now (feed/ShotFeedCard).
        const marks = await loadShotViewer(supabase as never, user.id, shots.map((s) => s.id));
        return { shots, shotsHyped: marks.hyped, shotsSaved: marks.saved, shotsRehyped: marks.rehyped };
      })();
      // Awaited last; until then a failure here is waiting to be read, not unhandled.
      shotsRead.catch(() => {});
      const hypedRead = loadHyped(supabase as never, user.id, ids);
      /*
       * Which are saved, so the bookmark arrives filled. A refused read
       * shows every bookmark empty and says so in the log rather than
       * failing the whole feed: a tap still saves, and the server answers.
       */
      const savedRead = loadSaved(supabase as never, user.id, ids).catch((e: unknown) => {
        console.warn("[feed] which posts are saved did not load", e);
        return new Set<string>();
      });
      // Which you rehyped, so the mark arrives lit; a refused read leaves them
      // unlit rather than failing the feed, as saved does.
      const rehypedRead = loadRehyped(supabase as never, user.id, ids).catch((e: unknown) => {
        console.warn("[feed] which posts are rehyped did not load", e);
        return new Set<string>();
      });
      const [hyped, saved, rehyped] = await Promise.all([hypedRead, savedRead, rehypedRead]);
      const { shots, shotsHyped, shotsSaved, shotsRehyped } = await shotsRead;
      return {
        kind: "posts",
        posts,
        hyped,
        saved,
        rehyped,
        following: context.following ?? new Set<string>(),
        // Carried out so the scoped tabs leave the same people out as For
        // You does, without asking for the blocks again.
        blocked: context.blocked ?? new Set<string>(),
        shots,
        shotsHyped,
        shotsSaved,
        shotsRehyped,
        viewerId: user.id,
      };
    } catch (e) {
      return {
        kind: "failed",
        message: e instanceof Error ? e.message : "Could not load your feed.",
        askedFor,
      };
    }
  }, []);

  /** Applies a result. Called from an event or after an await, never in an effect body. */
  const apply = useCallback(
    (result: Awaited<ReturnType<typeof fetchFeed>>) => {
      if (result.kind === "signed-out") {
        // The session has gone. The entry router owns that decision, so
        // this hands it back rather than rendering an empty feed as though
        // the account simply had nothing in it.
        router.replace("/");
        return;
      }
      if (result.kind === "failed") {
        const mine = stillTheirs(shownFor.current, result.askedFor);
        const failure = failedLoad({ hasData: shownFor.current !== null && mine, message: result.message });
        if (failure.show === "toast") {
          toast(failure.text, "error");
          return;
        }
        if (!mine) {
          // Another account's feed: gone, not left behind the message.
          shownFor.current = null;
          setPosts(null);
        }
        setError(failure.message);
        return;
      }
      setError(null);
      shownFor.current = result.viewerId;
      setViewerId(result.viewerId);
      setPosts(result.posts);
      /*
       * Which of these the viewer has already hyped, so the star arrives
       * filled rather than filling in a beat later. A card decides its own
       * hype state from here on — the list hands it the starting value and
       * does not hold it, because the card is what writes.
       */
      setHyped(result.hyped);
      setSaved(result.saved);
      setRehyped(result.rehyped);
      setFollowing(result.following);
      setBlocked(result.blocked);
      setShotsHyped(result.shotsHyped);
      setShotsSaved(result.shotsSaved);
      setShotsRehyped(result.shotsRehyped);
      setShots(result.shots);
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const result = await fetchFeed();
      if (!cancelled) apply(result);
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchFeed, apply]);

  const reload = useCallback(async () => {
    apply(await fetchFeed());
  }, [fetchFeed, apply]);

  // The web's pull to refresh, not Android's spinner (ui/PullToRefresh).
  const pull = usePullToRefresh(reload);

  if (error) {
    return (
      <View style={[base.screen, base.centre]}>
        <Text style={base.title}>Could not load your feed</Text>
        {/* The message verbatim: on a first real-data screen this is the
            one thing worth knowing, and a paraphrase hides it. */}
        <Text style={[base.body, styles.gap]}>{error}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Try again"
          style={styles.button}
          onPress={() => void reload()}
        >
          <Text style={styles.buttonText}>Try again</Text>
        </Pressable>
      </View>
    );
  }

  if (posts === null) {
    return (
      <View style={[base.screen, base.centre]}>
        <ActivityIndicator color={palette.accent} />
      </View>
    );
  }

  /*
   * A block takes every post of theirs off the screen at once, as the web's
   * refresh after a block does. The next load leaves them out anyway,
   * because the feed's blocked set is read both ways.
   */
  const dropAuthor = (userId: string) => {
    setPosts((prev) => prev?.filter((p) => p.user_id !== userId) ?? prev);
    setShots((prev) => prev.filter((s) => s.user_id !== userId));
  };

  /**
   * What the list shows. Shots and ads are placed among the posts on For
   * You, as the website does; the scoped tabs are posts alone, newest
   * first, for the same reason the website keeps them that way.
   */
  const showing = tab === "foryou" ? null : scoped?.tab === tab ? scoped : null;
  const items =
    tab === "foryou"
      ? mixFeed(rows, shots, ads)
      : (showing?.posts ?? []).map((post) => ({ kind: "post" as const, post }));

  // To the top of the screen, which leaves the star in view under a photo of
  // any shape. By its measured place: scrollToIndex guessed one before the
  // list had measured its rows, and moved a tenth of the way.
  const toFirstPost = () => {
    if (items.length > 0) list.current?.scrollToOffset({ offset: above.current, animated: true });
  };

  return (
    <View style={base.screen} {...pull.panHandlers}>
      {pull.indicator}
      {night.phase === "folded" && (
        <NightLine
          fresh={night.fresh}
          onSee={() => list.current?.scrollToOffset({ offset: 0, animated: true })}
          onClose={night.close}
        />
      )}
      <FlatList
        ref={list}
        data={items}
        onScroll={(e) => {
          pull.track(e);
          night.onScroll(e);
        }}
        scrollEventThrottle={16}
        overScrollMode="never"
        keyExtractor={(i) => (i.kind === "post" ? i.post.id : i.kind === "ad" ? `ad:${i.ad.id}` : `shot:${i.shot.id}`)}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={viewabilityConfig}
        ListHeaderComponent={
          // The Shows and the warm-up card belong to For You. On Following
          // and Hype buddies they would be the same row in a place that has
          // nothing to do with them, which is what the website does too.
          tab === "foryou" ? (
            <View onLayout={(e) => void (above.current = e.nativeEvent.layout.height)}>
              <ShowsRow own={ring?.own ?? null} bubbles={ring?.bubbles ?? []} />
              <FirstThings toFirstPost={toFirstPost} />
            </View>
          ) : (
            <View />
          )
        }
        renderItem={({ item }) =>
          item.kind === "shot" ? (
            <ShotFeedCard
              shot={item.shot}
              active={focused && playingShot === item.shot.id}
              hyped={shotsHyped.has(item.shot.id)}
              saved={shotsSaved.has(item.shot.id)}
              rehyped={shotsRehyped.has(item.shot.id)}
              viewerId={viewerId}
              onBlocked={dropAuthor}
            />
          ) : item.kind === "ad" ? (
            <AdCard loaded={item.ad.loaded} />
          ) : (
            <FeedCard
              post={item.post}
              hyped={hyped.has(item.post.id)}
              saved={saved.has(item.post.id)}
              rehyped={rehyped.has(item.post.id)}
              following={following.has(item.post.user_id)}
              topComment={topComments.get(item.post.id)}
              viewerId={viewerId}
              onBlocked={dropAuthor}
            />
          )
        }
        contentContainerStyle={{ paddingBottom: navSpace(insets.bottom) }}
        ListEmptyComponent={
          // Each tab says its own thing, and a page that FAILED says that
          // rather than "nothing here", which is the lie the audit found on
          // the feed as a whole: a network blip read as an empty app.
          showing?.failed ? (
            <View style={styles.empty}>
              <Text style={base.title}>That did not load</Text>
              <Text style={[base.body, styles.gap]}>Pull down to try again.</Text>
            </View>
          ) : tab !== "foryou" && showing === null ? (
            <View style={styles.empty}>
              <ActivityIndicator color={palette.accent} />
            </View>
          ) : (
            <View style={styles.empty}>
              <Text style={base.title}>{FEED_TAB_EMPTY[tab].title}</Text>
              <Text style={[base.body, styles.gap]}>{FEED_TAB_EMPTY[tab].body}</Text>
            </View>
          )
        }
        // A fixed window: each card is a full-width square plus its chrome,
        // so rendering more than a couple ahead buys nothing.
        initialNumToRender={3}
        windowSize={5}
        removeClippedSubviews
      />
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { marginTop: 10 },
  empty: { paddingTop: 80, paddingHorizontal: 24, alignItems: "center" },
  button: {
    marginTop: 24,
    backgroundColor: palette.accent,
    borderRadius: radius.pill,
    paddingHorizontal: 22,
    minHeight: 44,
    minWidth: 120,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonText: { color: palette.accentInk, fontFamily: family.bold, fontSize: type.sm },
});
