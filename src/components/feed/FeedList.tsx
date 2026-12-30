"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { PlusCircle } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useFeedComments } from "@/components/feed/useFeedComments";
import { FeedCard, type FeedPost } from "@/components/feed/FeedCard";
import { Reveal } from "@/components/ui/Reveal";
import { PeopleToFollow } from "@/components/feed/PeopleToFollow";
import { AddHypersPrompt } from "@/components/feed/AddHypersPrompt";
import { EmptyState } from "@/components/ui/EmptyState";
import { CaughtUp } from "@/components/feed/CaughtUp";
import { useFeedTab, type FeedTab } from "@/components/layout/FeedTabDropdown";
import { loadSeen, saveSeen } from "@/lib/feed-seen";
import { rankBatch } from "@/lib/feed-rank";
import { spliceFeed, type PlacedShot, type ShotCard } from "@/lib/feed-mix";
import { ShotFeedCard } from "@/components/feed/ShotFeedCard";
import { AdFeedCard } from "@/components/feed/AdFeedCard";
import { noteAdShown } from "@/lib/ads";
import { useAdFill, useAdSlots } from "@/components/feed/useAdSlots";
import { useHypeProof } from "@/components/hype/useHypeProof";
import { HypeIcon } from "@/components/ui/HypeIcon";
import { hereNow, rememberAt, resumeHere } from "@/lib/came-back";
import {
  anchorOf,
  firstVisible,
  keepFeed,
  readAnchor,
  scrollFor,
  takeFeed,
  withOwn,
} from "@/lib/feed-snapshot";

const PAGE_SIZE = 20;

/**
 * The most cards kept mounted at once.
 *
 * The list only ever grew. `content-visibility` (below) skips layout
 * and paint for off-screen cards, which is real work and stays — but
 * it does not skip React reconciliation, and it does not stop each
 * card mounting its own IntersectionObservers and a `visibilitychange`
 * listener. Eight pages in, that was ~200 cards, ~400 observers and
 * ~200 listeners, every one of them firing each time the app went to
 * the background.
 *
 * Five pages of history is far more than anyone scrolls back through
 * in one sitting, and trimming from the head keeps the direction of
 * travel cheap.
 */
const MAX_MOUNTED = 100;
const POST_SELECT =
  "*, profiles!posts_user_id_fkey(id, display_name, username, avatar_hue, avatar_url, profile_tags, is_verified, is_premium, name_font, name_glow, avatar_decoration)";


function normalize(data: unknown[] | null): FeedPost[] {
  return (data ?? []).map((p: any) => ({
    ...p,
    profiles: Array.isArray(p.profiles) ? p.profiles[0] ?? null : p.profiles,
  })) as FeedPost[];
}

/** Every tab except For You is just "posts from this id list", newest first. */
type IdsTab = Exclude<FeedTab, "foryou">;
type IdsListState = {
  posts: FeedPost[];
  done: boolean;
  init: boolean;
  /** The first page failed. Distinguishes "nothing to show" from "nothing
   *  loaded": without it a failed first fetch left init false, which rendered
   *  neither posts, nor an empty state, nor a spinner — a blank tab with no
   *  way back short of a reload. */
  failed: boolean;
};
const EMPTY_IDS_STATE: IdsListState = { posts: [], done: false, init: false, failed: false };

/** Everything Back needs to put the feed back as it was. */
type FeedSnapshot = {
  posts: FeedPost[];
  shots: PlacedShot<ShotCard>[];
  fyDone: boolean;
  idsState: Record<IdsTab, IdsListState>;
};

/** Below the header: a card hidden under it is not the one being read. */
const HEADER_EDGE = 64;

/**
 * Home feed. The active tab (For You / Following / Hypers) comes
 * from the `?feed=` URL param via useFeedTab — the dropdown under the Hypefy
 * wordmark in TopBar writes that param, this component reads it, and the two
 * stay in sync without any shared client state or prop drilling.
 *
 * - **For You**: the server renders the first scored page; scrolling appends
 *   the chronological tail (posts older than everything currently shown).
 * - **Following / Hypers**: each lazily loads its first page the
 *   first time it's opened — posts from the relevant id list (plus your own),
 *   newest first, paginated by created_at. Every tab keeps its own loaded
 *   posts, so switching back and forth doesn't re-fetch.
 */
export function FeedList({
  initialPosts,
  initialShots = [],
  currentUserId,
  followingIds = [],
  hyperIds = [],
  mutualHyperIds = [],
  requestedIds = [],
  blockedIds = [],
  hiddenPostIds = [],
  showByUser = {},
  adCountry = null,
  adPersonalised = false,
}: {
  initialPosts: FeedPost[];
  /** Shots already scored and slotted by the server (For You only). */
  initialShots?: PlacedShot<ShotCard>[];
  currentUserId: string;
  followingIds?: string[];
  hyperIds?: string[];
  mutualHyperIds?: string[];
  /** Requests sent to private accounts and not yet answered. */
  requestedIds?: string[];
  blockedIds?: string[];
  /** Posts this person chose not to see again ("Not interested"). */
  hiddenPostIds?: string[];
  /** Authors with a live Show, and the one to open: see home/page.tsx. */
  showByUser?: Record<string, string>;
  /** The reader's country, resolved on the server. Null means unknown. */
  adCountry?: string | null;
  /** Confirmed 18+. Computed server-side from date_of_birth; null is a no. */
  adPersonalised?: boolean;
}) {
  const supabase = createClient();
  const tab = useFeedTab();
  // Authors the viewer has blocked — pagination batches skip them too.
  const blockedSet = new Set(blockedIds);
  const hiddenPosts = new Set(hiddenPostIds);
  // Authors the viewer follows. The tail ranker needs this to award the
  // social bonus, exactly as the server does for the first page — and the
  // Follow button on each card reads it too, so following somebody is one
  // set already in hand rather than a query per card.
  const followingSet = new Set(followingIds);
  // Hyper status resolved once per page (avoids a close_friends query per card).
  const hyperSet = new Set(hyperIds);
  const mutualHyperSet = new Set(mutualHyperIds);
  const requestedSet = new Set(requestedIds);

  /*
   * Reached by Back: start from the feed as it was left, not the server's
   * first page, and put the card you were on back in place (see
   * lib/feed-snapshot). Null on any other arrival.
   */
  const [resume] = useState(() => {
    const anchor = readAnchor(resumeHere());
    const snap = anchor ? takeFeed<FeedSnapshot>(currentUserId) : null;
    return anchor && snap ? { anchor, snap } : null;
  });

  // For You — seeded by the server.
  const [posts, setPosts] = useState<FeedPost[]>(() => (resume ? withOwn(resume.snap.posts) : initialPosts));
  const [shots, setShots] = useState<PlacedShot<ShotCard>[]>(() => (resume ? resume.snap.shots : initialShots));
  const [fyDone, setFyDone] = useState(() => (resume ? resume.snap.fyDone : initialPosts.length < PAGE_SIZE));

  // Following / Hypers — each lazily loaded client-side.
  const [idsState, setIdsState] = useState<Record<IdsTab, IdsListState>>(() =>
    resume
      ? {
          following: { ...resume.snap.idsState.following, posts: withOwn(resume.snap.idsState.following.posts) },
          hypers: { ...resume.snap.idsState.hypers, posts: withOwn(resume.snap.idsState.hypers.posts) },
        }
      : { following: EMPTY_IDS_STATE, hypers: EMPTY_IDS_STATE },
  );

  // Kept current, so whatever is loaded when you leave is what Back finds.
  useEffect(() => {
    keepFeed<FeedSnapshot>(currentUserId, { posts, shots, fyDone, idsState });
  }, [currentUserId, posts, shots, fyDone, idsState]);
  const idsByTab: Record<IdsTab, string[]> = {
    following: followingIds,
    hypers: hyperIds,
  };

  const [loading, setLoading] = useState(false);
  const loadingRef = useRef(false);
  const seenRef = useRef<Set<string>>(new Set());
  const sentinelRef = useRef<HTMLDivElement>(null);

  // Refs mirror state so the observer callback always reads fresh values.
  const postsRef = useRef(posts); postsRef.current = posts;
  const idsStateRef = useRef(idsState); idsStateRef.current = idsState;
  const tabRef = useRef(tab); tabRef.current = tab;

  // Re-sync the For You slice whenever the server sends a fresh ranked page.
  // `initialPosts` is a new array reference on mount AND whenever router.refresh()
  // re-runs the server query (pull-to-refresh, Back to top) — home/page.tsx reads
  // no searchParams, so switching feed tabs never re-invokes the server component
  // and can't spuriously trigger this. Without this effect, `posts` was seeded
  // once via useState(initialPosts) and never updated again: a refresh re-ran the
  // server query but the visible list stayed frozen on the first load.
  // The page this mounted with. On a Back it is the server's fresh first
  // page, and the feed being resumed already covers it: replacing the
  // resumed feed with it is exactly the jump to the top this avoids. A
  // later refresh (pull to refresh) is a different array and still lands.
  const mountedWith = useRef(initialPosts);
  useEffect(() => {
    if (resume && initialPosts === mountedWith.current) return;
    setPosts(initialPosts);
    // Shots need the identical treatment for the identical reason. Without
    // this line they would be seeded once and then freeze, while the posts
    // around them refreshed — the same bug the comment above describes, and
    // more confusing here because the stale cards would be video.
    setShots(initialShots);
    setFyDone(initialPosts.length < PAGE_SIZE);
    // Mark the ranked page as seen so the chronological tail won't resurface it.
    seenRef.current = loadSeen();
    initialPosts.forEach((p) => seenRef.current.add(p.id));
    saveSeen(seenRef.current);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPosts]);

  /** Attach the current user's hype/save state to a freshly fetched batch. */
  async function withUserState(fresh: FeedPost[]): Promise<FeedPost[]> {
    if (fresh.length === 0) return fresh;
    const ids = fresh.map((p) => p.id);
    const [hypesRes, savedRes] = await Promise.all([
      supabase.from("hypes").select("target_id").eq("user_id", currentUserId).eq("target_type", "post").in("target_id", ids),
      supabase.from("saved_posts").select("post_id").eq("user_id", currentUserId).in("post_id", ids),
    ]);
    const hyped = new Set((hypesRes.data ?? []).map((h: any) => h.target_id));
    const saved = new Set((savedRes.data ?? []).map((s: any) => s.post_id));
    return fresh.map((p: any) => ({ ...p, initialHyped: hyped.has(p.id), initialSaved: saved.has(p.id) }));
  }

  async function loadMoreForYou() {
    const current = postsRef.current;
    const oldest = current.reduce(
      (min, p) => (p.created_at < min ? p.created_at : min),
      current[0]?.created_at ?? new Date().toISOString(),
    );
    const { data, error } = await supabase
      .from("posts").select(POST_SELECT)
      .lt("created_at", oldest)
      .order("created_at", { ascending: false })
      .limit(PAGE_SIZE);

    // A failed page is not the end of the feed.
    //
    // `error` was not destructured here, so on failure `data` was null, the
    // length check below read 0 < PAGE_SIZE, and fyDone latched true — the
    // feed showed "You're all caught up" permanently, until a full reload.
    // The reader's interpretation of that is "this app has nothing", which is
    // a much worse thing to believe than "that didn't load".
    if (error) return;

    // Only the two filters that are correctness rather than preference:
    // don't show the same post twice, and don't show blocked authors.
    //
    // The seen ring is deliberately NOT filtered here any more. It used to be,
    // and it made the tail return nothing: the re-sync effect above adds all
    // 30 ranked ids to the ring before the reader has scrolled at all, so the
    // whole first page was already "seen" and every one of these rows was
    // dropped — after the limit had been spent on them. Seen posts are already
    // pushed down by feedScore's -25; filtering them again is double jeopardy,
    // and on a corpus this size it empties the feed.
    const fresh = normalize(data).filter(
      (p) => !current.some((x) => x.id === p.id) && !blockedSet.has(p.user_id) && !hiddenPosts.has(p.id),
    );
    if ((data?.length ?? 0) < PAGE_SIZE) setFyDone(true);

    if (fresh.length) {
      // Rank the tail. Without this the feed changed character at post 30 —
      // ranked above, raw reverse-chronological below.
      //
      // Scored against the ring as it stands BEFORE this batch joins it.
      // Adding them first would mark every one of them seen and apply the
      // same -25 to all, which is no ordering at all.
      const ranked = rankBatch(fresh, {
        currentUserId,
        following: followingSet,
        seen: new Set(seenRef.current),
      });
      const withState = await withUserState(ranked);
      setPosts((prev) => {
        const next = [...prev, ...withState];
        return next.length > MAX_MOUNTED ? next.slice(next.length - MAX_MOUNTED) : next;
      });
    }

    fresh.forEach((p) => seenRef.current.add(p.id));
    saveSeen(seenRef.current);
  }

  async function loadMoreIdsTab(t: IdsTab) {
    // Scoped strictly to those people — showing your own posts there just
    // crowds out the "nothing here yet" prompts.
    const scopeIds = idsByTab[t];

    if (scopeIds.length === 0) {
      setIdsState((prev) => ({ ...prev, [t]: { posts: [], done: true, init: true, failed: false } }));
      return;
    }

    const current = idsStateRef.current[t].posts;
    let query = supabase
      .from("posts").select(POST_SELECT)
      .in("user_id", scopeIds)
      .order("created_at", { ascending: false })
      .limit(PAGE_SIZE);
    if (current.length) {
      query = supabase
        .from("posts").select(POST_SELECT)
        .in("user_id", scopeIds)
        .lt("created_at", current[current.length - 1].created_at)
        .order("created_at", { ascending: false })
        .limit(PAGE_SIZE);
    }
    const { data, error } = await query;
    // Same reasoning as the For You tail: a failed page must not latch `done`
    // and turn a network blip into a permanent end-of-feed. A failed FIRST
    // page is recorded, though, so the tab can say so and offer a retry.
    if (error) {
      if (current.length === 0) {
        setIdsState((prev) => ({ ...prev, [t]: { ...prev[t], failed: true } }));
      }
      return;
    }
    const fresh = normalize(data).filter((p) => !current.some((x) => x.id === p.id) && !blockedSet.has(p.user_id) && !hiddenPosts.has(p.id));
    const nowDone = (data?.length ?? 0) < PAGE_SIZE;
    const withState = fresh.length ? await withUserState(fresh) : fresh;
    setIdsState((prev) => ({
      ...prev,
      [t]: { posts: [...prev[t].posts, ...withState], done: nowDone || prev[t].done, init: true, failed: false },
    }));
  }

  async function loadMore() {
    if (loadingRef.current) return;
    const t = tabRef.current;
    if (t === "foryou" ? fyDone : idsStateRef.current[t].done) return;
    loadingRef.current = true;
    setLoading(true);
    try {
      if (t === "foryou") await loadMoreForYou();
      else await loadMoreIdsTab(t);
    } finally {
      setLoading(false);
      loadingRef.current = false;
    }
  }

  // Lazy-load the first page of an ids-tab the first time it's opened.
  useEffect(() => {
    const st = idsStateRef.current;
    if (tab !== "foryou" && !st[tab].init && !st[tab].failed && !loadingRef.current) loadMore();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  // Infinite-scroll sentinel — re-armed when the tab or its done-state changes.
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => { if (entries[0].isIntersecting) loadMore(); },
      { rootMargin: "600px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, fyDone, idsState.following.done, idsState.hypers.done]);

  // Scroll to top whenever the tab actually changes (not on the initial mount).
  const prevTabRef = useRef(tab);
  useEffect(() => {
    if (prevTabRef.current !== tab) {
      window.scrollTo({ top: 0 });
      prevTabRef.current = tab;
    }
  }, [tab]);

  /*
   * Where you are, written down as you scroll: the first card below the
   * header and how far down the window its top sits. The address is taken
   * at mount, because by the time this page is leaving the address is
   * already the next page's.
   */
  const [href] = useState(() => hereNow());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const note = () => {
      // Leaving: the router scrolls the window to the top for the next page
      // before this one is gone, and that is not where you were.
      if (hereNow() !== href) return;
      const cards = [...document.querySelectorAll<HTMLElement>("[data-feed-anchor]")].map((el) => {
        const r = el.getBoundingClientRect();
        return { key: el.dataset.feedAnchor ?? "", top: r.top, bottom: r.bottom };
      });
      const at = firstVisible(cards, HEADER_EDGE);
      // At the very top, forget: Back to the top of the feed is the top.
      rememberAt(href, at && window.scrollY > 0 ? anchorOf(at.key, at.top) : null);
    };
    const onScroll = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(note, 120);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (timer) clearTimeout(timer);
    };
  }, [href]);

  /*
   * And on the way back, put that card where it was. Applied again for a
   * short while, because the browser's own scroll restoration and the
   * page's entrance can each move the window after the first paint; stops
   * the moment the person touches or scrolls the page themselves.
   */
  useLayoutEffect(() => {
    if (!resume) return;
    const { key, top } = resume.anchor;
    let stopped = false;
    const place = () => {
      if (stopped) return;
      const el = document.querySelector<HTMLElement>(`[data-feed-anchor="${CSS.escape(key)}"]`);
      if (!el) return;
      const y = scrollFor(el.getBoundingClientRect().top, window.scrollY, top);
      if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y);
    };
    const stop = () => {
      stopped = true;
    };
    place();
    const frames = [requestAnimationFrame(place)];
    const timers = [60, 200, 450].map((ms) => setTimeout(place, ms));
    const ended = setTimeout(stop, 700);
    window.addEventListener("touchstart", stop, { passive: true });
    window.addEventListener("wheel", stop, { passive: true });
    window.addEventListener("keydown", stop);
    return () => {
      stop();
      frames.forEach(cancelAnimationFrame);
      timers.forEach(clearTimeout);
      clearTimeout(ended);
      window.removeEventListener("touchstart", stop);
      window.removeEventListener("wheel", stop);
      window.removeEventListener("keydown", stop);
    };
    // Once, for the mount that resumed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activePosts = tab === "foryou" ? posts : idsState[tab].posts;
  const activeDone = tab === "foryou" ? fyDone : idsState[tab].done;

  // Who of your people hyped each card, asked once for the whole page rather
  // than once per card — ten cards a screen would otherwise be ten round
  // trips, and another twenty every time the feed grows. Cards with no answer
  // draw exactly as they did before.
  const postProof = useHypeProof("post", activePosts.map((p) => p.id));
  // And what one person said about each card (his note 7), asked the same
  // way: two queries for the page, not two for every card.
  const topComments = useFeedComments(
    activePosts.map((p) => p.id),
    followingIds,
    currentUserId,
  );
  const shotProof = useHypeProof("shot", shots.map((s) => s.id));

  // Ads, on every tab. Each tab is its own lane, so Following keeps its
  // placements while you look at For You and switching back loses nothing.
  // Only For You has shots to keep clear of. A pull-to-refresh changes
  // initialPosts, which starts every lane over — a new page view.
  const fill = useAdFill(adCountry);
  const ads = useAdSlots({
    fill,
    count: activePosts.length,
    reserved: tab === "foryou" ? shots.map((shot) => shot.slot) : [],
    lane: tab,
    resetKey: initialPosts,
  });
  const idsEmpty = tab !== "foryou" && idsState[tab].init && idsState[tab].posts.length === 0;
  // Zero Hypers picked takes priority over post content — otherwise a user's
  // own posts (always included in the scope query) would mask the empty state.
  const noHypersPicked = tab === "hypers" && hyperIds.length === 0;
  const idsFailed = tab !== "foryou" && idsState[tab].failed && idsState[tab].posts.length === 0;

  /** Retry the first page of the tab whose first page failed. */
  function retryTab() {
    const t = tabRef.current;
    if (t === "foryou") return;
    setIdsState((prev) => ({ ...prev, [t]: { ...prev[t], failed: false } }));
    void loadMore();
  }

  return (
    <div className="flex flex-col">
      {noHypersPicked ? (
        <AddHypersPrompt currentUserId={currentUserId} />
      ) : idsFailed ? (
        <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
          <p className="text-sm text-muted">That didn&apos;t load.</p>
          <button
            type="button"
            onClick={retryTab}
            className="rounded-full border border-border bg-background px-4 py-2 text-sm text-foreground transition hover:bg-white/5 active:scale-95"
          >
            Try again
          </button>
        </div>
      ) : idsEmpty ? (
        tab === "following" ? (
          <PeopleToFollow
            currentUserId={currentUserId}
            followingIds={followingIds}
            heading="Nothing here yet"
            sub="Follow people and their posts land right here."
          />
        ) : (
          <EmptyHypersTab />
        )
      ) : (
        // Shots are spliced in at RENDER only, and only on For You. `posts`
        // stays a plain FeedPost[] so every post-keyed path in this file —
        // withUserState's .in() lookups, the seen ring, the `oldest` cursor,
        // initialHyped/initialSaved — keeps working on post ids alone.
        spliceFeed(activePosts, tab === "foryou" ? shots : [], ads).map((item, i) =>
          item.kind === "ad" ? (
            // No content-visibility here, unlike its neighbours. It skips
            // layout for off-screen subtrees, and an AdSense creative is an
            // iframe that measures and resizes itself after load — the two
            // race exactly at the viewport boundary, which is the worst
            // possible moment for a shift. There are at most two of these on
            // a page, so the virtualisation was never worth anything.
            <Reveal key={item.ad.id} delay={Math.min(i, 4) * 55}>
              <AdFeedCard
                ad={item.ad}
                fill={fill}
                personalised={adPersonalised}
                onSeen={noteAdShown}
              />
            </Reveal>
          ) : item.kind === "shot" ? (
            <Reveal
              key={`shot-${item.shot.id}`}
              anchor={`shot-${item.shot.id}`}
              delay={Math.min(i, 4) * 55}
              // Taller than a post card, so it needs its own placeholder size —
              // reusing 480px makes the scroll anchor jump as it resolves.
              className="[content-visibility:auto] [contain-intrinsic-size:auto_560px]"
            >
              <ShotFeedCard
                shot={item.shot}
                currentUserId={currentUserId}
                showId={showByUser[item.shot.user_id]}
                proof={shotProof.get(item.shot.id)}
              />
            </Reveal>
          ) : (
            <Reveal
              key={`${tab}-${item.post.id}`}
              anchor={`post-${item.post.id}`}
              delay={Math.min(i, 4) * 55}
              // content-visibility virtualizes: off-screen cards skip layout+paint
              className="[content-visibility:auto] [contain-intrinsic-size:auto_480px]"
            >
              <FeedCard
                post={item.post}
                currentUserId={currentUserId}
                initialIsHyper={hyperSet.has(item.post.user_id)}
                initialIsMutualHyper={mutualHyperSet.has(item.post.user_id)}
                initialFollowing={followingSet.has(item.post.user_id)}
                initialRequested={requestedSet.has(item.post.user_id)}
                showId={showByUser[item.post.user_id]}
                proof={postProof.get(item.post.id)}
                topComment={topComments.get(item.post.id)}
                // The first card above the fold carries the page LCP.
                priority={i === 0}
              />
            </Reveal>
          )
        )
      )}

      {/* Sentinel + loading shimmer */}
      {!activeDone && !idsEmpty && !idsFailed && !noHypersPicked && (
        <div ref={sentinelRef} className="px-4 py-6">
          {loading && (
            <div className="flex items-center gap-3">
              <div className="skeleton h-10 w-10 shrink-0 rounded-[30%]" />
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <div className="skeleton h-3 w-1/3 rounded" />
                <div className="skeleton h-2.5 w-1/5 rounded" />
              </div>
            </div>
          )}
        </div>
      )}

      {!noHypersPicked && tab !== "foryou" && activeDone && activePosts.length > 10 && (
        <CaughtUp count={activePosts.length} />
      )}

      {/* End of the For You road — once the posts run out, close the feed
          with the caught-up moment + people to follow, never a dead screen. */}
      {tab === "foryou" && fyDone && (
        <div className={posts.length > 0 ? "border-t border-border/60" : ""}>
          {posts.length === 0 ? (
            <EmptyState
              icon={PlusCircle}
              title="Your feed is warming up"
              text="Follow people or drop a post, someone has to start the hype."
              ctaLabel="Create Post"
              ctaHref="/create/post"
              variant="compact"
            />
          ) : (
            <CaughtUp count={posts.length} />
          )}
          <PeopleToFollow currentUserId={currentUserId} followingIds={followingIds} />
        </div>
      )}
    </div>
  );
}

function EmptyHypersTab() {
  return (
    <div className="animate-rise flex flex-col items-center justify-center gap-3 px-8 py-24 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-surface text-muted">
        <HypeIcon size={28} />
      </div>
      <h2 className="text-lg font-bold">No Hype buddies yet</h2>
      <p className="max-w-xs text-sm text-muted">
        Visit someone&apos;s profile and tap the ⋯ menu to add them as a Hyper.
      </p>
    </div>
  );
}
