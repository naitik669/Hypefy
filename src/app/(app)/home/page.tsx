import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { must, tolerate } from "@hypefy/core/query";
import { TopBar } from "@/components/layout/TopBar";
import { HideOnScroll } from "@/components/layout/HideOnScroll";
import { FeedTabs } from "@/components/layout/FeedTabDropdown";
import { isRestricted } from "@/lib/show-audience";
import { loadFirstState, wantsFirstThings } from "@hypefy/core/first-things";
import { FirstThings } from "@/components/home/FirstThings";
import { FeedList } from "@/components/feed/FeedList";
import { SinceLastNight } from "@/components/home/SinceLastNight";
import { PullToRefresh } from "@/components/ui/PullToRefresh";
import {
  feedScore,
  diversify,
  postTags,
  tagAffinityFor,
  refreshJitter,
  refreshSeed,
  shotFeedScore,
  rankAt,
  withRehype,
} from "@/lib/feed-rank";
import { placeShots } from "@/lib/feed-mix";
import { isAdult } from "@/lib/ads";
import { getPrivateProfile } from "@/lib/profile";
import { getBlockedIds } from "@/lib/blocked";
import { getFeedExclusions } from "@/lib/feed-quiet";
import { jsonRecord } from "@/lib/supabase/typed";
import { placeGhost } from "@/lib/ghost-place";

function normalise(raw: unknown[] | null) {
  return (raw ?? []).map((p: any) => ({
    ...p,
    profiles: Array.isArray(p.profiles) ? p.profiles[0] ?? null : p.profiles,
  }));
}

const POST_COLS =
  "*, profiles!posts_user_id_fkey(id, display_name, username, avatar_hue, avatar_url, profile_tags, is_verified, is_premium, name_font, name_glow, avatar_decoration)";

export default async function HomePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/signin");

  const nowIso = new Date().toISOString();

  // A post that someone this person follows, and is followed by, chose for
  // them (Ghost Share, 0119). Asked now so it runs alongside everything
  // below; at most one, and only its id. See src/lib/ghost-place.ts.
  const ghostClaim = supabase.rpc("claim_ghost_share", { p_kind: "post" }).then((res) => res);

  // Follow graph first: the followed-posts query depends on it.
  // Asked for now, read where the ad decision is made: it is not on the
  // profiles table for anyone to read, its owner included.
  const privateProfile = getPrivateProfile(supabase);

  // The first things to do, for an account under a week old.
  const firstRead = wantsFirstThings(user) ? loadFirstState(supabase, user.id) : null;

  const [followRes, requestRes, blockedIds, quiet] = await Promise.all([
    // Capped, like close_friends below, and for a harder reason
    // than volume: every one of these ids is spread into `.in("user_id", …)`
    // further down, which PostgREST renders as a comma-separated value in a
    // GET URL. Past a few thousand follows that URL exceeds proxy limits and
    // home returns 414 — breaking the app specifically for the people who use
    // it most. The global candidate window still surfaces anyone beyond this
    // cut; they just lose the guaranteed-inclusion slot.
    supabase
      .from("follows")
      .select("following_id")
      .eq("follower_id", user.id)
      .limit(2000),
    // Requests sent to private accounts and not yet answered, so the
    // Follow button on a feed card says "Requested" rather than offering
    // to send the same request again. A prefix scan on the table's own
    // primary key (requester_id, target_id), and nobody has thousands.
    supabase
      .from("follow_requests")
      .select("target_id")
      .eq("requester_id", user.id)
      .limit(2000),
    getBlockedIds(supabase),
    // People this person muted, and single posts and Shots they hid.
    getFeedExclusions(supabase),
  ]);

  // Who you follow decides whose posts are guaranteed a place. Reading it
  // wrong does not make the feed empty - it makes it somebody elses - so
  // this one throws rather than quietly falling back to the firehose.
  const followRows = must(followRes, "who you follow");
  const requestRows = tolerate(requestRes, "your pending follow requests");
  // On this page a muted person is left out exactly as a blocked one is:
  // their posts, Shots and Shows, here and in every batch loaded after. So
  // they join the same set. (Muting does nothing else; see lib/feed-quiet.)
  for (const id of quiet.muted) blockedIds.add(id);
  const followingIds = new Set(
    (followRows ?? []).map((r: any) => r.following_id as string)
  );
  // No `any` here, unlike its neighbours: the select is one typed column, so
  // the generated row type already says target_id is a string.
  const requestedIds = (requestRows ?? []).map((r) => r.target_id);
  const feedUserIds = [...followingIds, user.id];

  // Fire all remaining queries concurrently.
  const [
    followedPostsRes,
    rawPostsRes,
    myProfileRes,
    myShowsRes,
    activeShowsRes,
    followedRepostsRes,
    affinityRes,
    followedTagRes,
    shotRes,
  ] = await Promise.all([
    // Posts from people I follow (+ my own): guaranteed present even when
    // the global firehose has scrolled past them.
    supabase
      .from("posts")
      .select(
        "*, profiles!posts_user_id_fkey(id, display_name, username, avatar_hue, avatar_url, profile_tags, is_verified, is_premium, name_font, name_glow, avatar_decoration)"
      )
      .in("user_id", feedUserIds)
      .order("created_at", { ascending: false })
      .limit(40),
    // Global feed â€” wider candidate window so ranking has room to work as
    // the post volume grows (was 50).
    supabase
      .from("posts")
      .select(
        "*, profiles!posts_user_id_fkey(id, display_name, username, avatar_hue, avatar_url, profile_tags, is_verified, is_premium, name_font, name_glow, avatar_decoration)"
      )
      .order("created_at", { ascending: false })
      .limit(150),
    // Current user profile for "Your Show" bubble + interest signals
    supabase
      .from("profiles")
      .select(
        "display_name, username, avatar_hue, avatar_url, interests, profile_tags"
      )
      .eq("id", user.id)
      .maybeSingle(),
    // Current user's own active Shows â€” oldest first
    supabase
      .from("shows")
      .select("id")
      .eq("user_id", user.id)
      .gt("expires_at", nowIso)
      .order("created_at", { ascending: true })
      .limit(50),
    // Active Shows from PEOPLE YOU FOLLOW — newest first.
    //
    // This used to be every active Show in the app: .neq(user_id, me) and
    // nothing else. A Show is the most personal thing here — ephemeral, and
    // posted to whoever is around — and the ring was filling with strangers
    // nobody had any relationship with.
    //
    // Follows only, deliberately, rather than a wider "anyone you have
    // touched" net. The ring is the one surface where the answer to "why am I
    // seeing this?" has to be a single sentence, and "you follow them" is it.
    // Follow nobody and the ring is just your own bubble, which is honest.
    //
    // Skipped entirely when you follow nobody: an empty .in() list is not a
    // query worth sending, and PostgREST renders it awkwardly.
    followingIds.size > 0
      ? supabase
          .from("shows")
          .select(
            "id, user_id, audience, collab_id, collab:show_collabs(id, title), profiles!shows_user_id_fkey(display_name, avatar_hue, avatar_url, username)"
          )
          .gt("expires_at", nowIso)
          .in("user_id", [...followingIds])
          .order("created_at", { ascending: false })
          .limit(50)
      : Promise.resolve({ data: [] as any[], error: null }),
    // Recent rehypes by people I follow: the posts they rehyped join the feed
    followingIds.size > 0
      ? supabase
          .from("reposts")
          .select(
            "post_id, created_at, user_id, posts(*, profiles!posts_user_id_fkey(id, display_name, username, avatar_hue, avatar_url, profile_tags, is_verified, is_premium, name_font, name_glow, avatar_decoration))"
          )
          .in("user_id", [...followingIds])
          .order("created_at", { ascending: false })
          .limit(20)
      : Promise.resolve({ data: [] as any[], error: null }),
    // Interaction affinity (authors + tags I engage with) for personalization
    supabase.rpc("get_affinity", { p_lookback_days: 60 }),
    // Hashtags I follow
    supabase
      .from("hashtag_follows")
      .select("tag")
      .eq("user_id", user.id)
      .limit(200),
    // Shots, to mix into the feed. Joins the existing wave rather than adding
    // a round trip. A small window: the feed shows at most three, and which
    // three re-rolls on refresh.
    supabase
      .from("shots")
      .select(
        "id, user_id, media_url, poster_url, caption, created_at, hype_count, comment_count, save_count, share_count, repost_count, track, clip_volume, hide_hype_count, hide_share_count, allow_rehype, profiles!shots_user_id_fkey(id, display_name, username, avatar_hue, avatar_url, is_verified, is_premium, name_font, name_glow, avatar_decoration)"
      )
      .order("created_at", { ascending: false })
      .limit(30),
  ]);

  /*
   * The two post queries ARE the feed. If either is refused there is no
   * feed to show, and rendering the empty state would repeat exactly the
   * mistake that hid a broken Shots reel for twelve days — the route error
   * boundary says so instead, and offers a retry.
   */
  const followedPosts = must(followedPostsRes, "posts from people you follow");
  const rawPosts = must(rawPostsRes, "the global post window");

  /*
   * The rest shape and decorate the feed: Shows, reposts, affinity, the
   * Shots strip. A plainer feed beats no feed, so these degrade — but
   * tolerate writes the database message to the server log, so a failure
   * here is findable rather than merely survivable.
   */
  const myProfile = tolerate(myProfileRes, "your own profile");
  const myShows = tolerate(myShowsRes, "your Shows");
  const activeShows = tolerate(activeShowsRes, "Shows from people you follow");
  const followedReposts = tolerate(followedRepostsRes, "reposts from people you follow");
  const affinityData = tolerate(affinityRes, "affinity scores");
  const followedTagRows = tolerate(followedTagRes, "the tags you follow");
  const shotRows = tolerate(shotRes, "the Shots strip");

  // The people behind the Hypers feed tab — fetched lightly here (just ids)
  // since FeedList only needs them to scope its own query when that tab is
  // first opened.
  const [hyperRes, reverseHyperRes] = await Promise.all([
    supabase
      .from("close_friends")
      .select("friend_id")
      .eq("user_id", user.id)
      .limit(500),
    // People who added ME as a Hyper — the reverse direction, so FeedCard can
    // resolve the mutual-Hyper badge from props instead of a per-card query.
    // Unlike the others this grows with popularity, not with your own actions,
    // so the cap matters: a widely-added account would otherwise pull thousands
    // of rows on every home render.
    supabase
      .from("close_friends")
      .select("user_id")
      .eq("friend_id", user.id)
      .limit(1000),
  ]);

  // Who you Hype with decorates cards; it does not decide the feed.
  const hyperRows = tolerate(hyperRes, "the people you Hype with");
  const reverseHyperRows = tolerate(reverseHyperRes, "people who Hype with you");
  const hyperIds = (hyperRows ?? []).map((r: any) => r.friend_id as string);
  const reverseHyperIds = (reverseHyperRows ?? []).map(
    (r: any) => r.user_id as string
  );
  // Mutual = I added them AND they added me.
  const reverseSet = new Set(reverseHyperIds);
  const mutualHyperIds = hyperIds.filter((id) => reverseSet.has(id));

  // Which active shows I've already viewed (server-side truth for the seen ring)
  /**
   * Shows posted into a shared Show you are in.
   *
   * The query above is follows-only, deliberately: the ring is the one
   * surface where "why am I seeing this?" has to be one sentence. But
   * joining a collab is a stronger answer than following somebody, and
   * a member who does not follow a contributor would otherwise never
   * see what was posted into the thing they joined — which is the
   * whole feature.
   *
   * Read through RLS, so can_see_show's membership clause is what
   * actually decides; this only avoids asking for rows it would refuse.
   */
  const myCollabs = tolerate(
    await supabase
      .from("show_collab_members")
      .select("collab_id")
      .eq("user_id", user.id)
      .not("joined_at", "is", null)
      .limit(40),
    "the Show collabs you joined",
  );

  const collabIds = (myCollabs ?? []).map((m) => m.collab_id);

  /** One bubble's worth of Show, from either of the two queries. */
  type RingShow = {
    id: string;
    user_id: string;
    audience?: string | null;
    collab?: { id: string; title: string } | { id: string; title: string }[] | null;
    profiles?: unknown;
  };

  const collabShows: RingShow[] = collabIds.length
    ? (((
        await supabase
          .from("shows")
          .select(
            "id, user_id, audience, collab_id, collab:show_collabs(id, title), profiles!shows_user_id_fkey(display_name, avatar_hue, avatar_url, username)",
          )
          .gt("expires_at", nowIso)
          .in("collab_id", collabIds)
          .order("created_at", { ascending: false })
          .limit(50)
      ).data ?? []) as RingShow[])
    : [];

  // Merged by id: a Show from somebody you follow that was also posted
  // into a collab you are in arrives from both queries, and must be
  // one entry.
  const seenShowIds = new Set<string>();
  const allActiveShows = [
    ...((activeShows ?? []) as RingShow[]),
    ...collabShows,
  ].filter((s) => {
    if (seenShowIds.has(s.id)) return false;
    seenShowIds.add(s.id);
    return true;
  });

  const activeShowIds = allActiveShows.map((s) => s.id);
  const myViews =
    activeShowIds.length > 0
      ? tolerate(
          await supabase
            .from("show_views")
            .select("show_id")
            .eq("viewer_id", user.id)
            .in("show_id", activeShowIds),
          "which Shows you have already seen",
        )
      : ([] as any[]);
  const viewedShowIds = new Set(
    (myViews ?? []).map((v: any) => v.show_id as string)
  );

  // Merge followed + global, dedupe (followed posts can appear in both slices).
  // Blocked authors never make it into the pool.
  const byId = new Map<string, any>();
  for (const p of [...normalise(followedPosts), ...normalise(rawPosts)]) {
    if (blockedIds.has(p.user_id) || quiet.posts.has(p.id)) continue;
    if (!byId.has(p.id)) byId.set(p.id, p);
  }

  // The placed post, if it is not already among the candidates: fetched and
  // put in with the rest, so it is scored and shaped exactly as they are.
  const ghostId = ((await ghostClaim).data as string | null) ?? null;
  if (ghostId && !byId.has(ghostId)) {
    const placed = tolerate(
      await supabase.from("posts").select(POST_COLS).eq("id", ghostId).maybeSingle(),
      "the Ghost Shared post",
    );
    const [row] = normalise(placed ? [placed] : []);
    if (row && !blockedIds.has(row.user_id) && !quiet.posts.has(row.id)) byId.set(row.id, row);
  }

  // Blend in rehyped posts: use the rehype time for recency so they resurface,
  // and carry who rehyped, by id — the deck on the photo shows their face.
  for (const r of (followedReposts ?? []) as any[]) {
    const post = Array.isArray(r.posts) ? r.posts[0] : r.posts;
    if (!post) continue;
    if (blockedIds.has(post.user_id) || blockedIds.has(r.user_id) || quiet.posts.has(post.id)) continue;
    const normalised = {
      ...post,
      profiles: Array.isArray(post.profiles)
        ? post.profiles[0] ?? null
        : post.profiles,
    };
    // The post keeps its own date; the newest rehype is what it ranks by,
    // and whose rehype it is. See withRehype.
    byId.set(post.id, withRehype(byId.get(post.id) ?? normalised, r.created_at, r.user_id as string));
  }

  // My interest signals (hashtags I care about) for personalized ranking.
  const myInterests = new Set<string>(
    [
      ...(((myProfile as any)?.interests ?? []) as string[]),
      ...(((myProfile as any)?.profile_tags ?? []) as string[]),
    ].map((t) => t.replace(/^#/, "").toLowerCase())
  );

  // Interaction affinity: authors + tags I actually engage with, plus tags I follow.
  const authorAff = jsonRecord((affinityData as any)?.authors);
  const tagAff = jsonRecord((affinityData as any)?.tags);
  const followedTags = new Set<string>(
    (followedTagRows ?? []).map((r: any) => r.tag)
  );

  // What the viewer has already interacted with, across the whole candidate
  // pool rather than the final page. This used to run *after* ranking and
  // only for the top 30, purely to set the icon state — so the ranker had no
  // idea which posts the viewer had already seen and kept showing them first.
  const candidateIds = [...byId.keys()];
  const [hypesRes, savedRes, commentedRes, viewedRes] = await Promise.all(
    candidateIds.length > 0
      ? [
          supabase
            .from("hypes")
            .select("target_id")
            .eq("user_id", user.id)
            .eq("target_type", "post")
            .in("target_id", candidateIds),
          supabase
            .from("saved_posts")
            .select("post_id")
            .eq("user_id", user.id)
            .in("post_id", candidateIds),
          supabase
            .from("comments")
            .select("post_id")
            .eq("user_id", user.id)
            .in("post_id", candidateIds),
          // Impressions, from post_views. This is the signal the feed never
          // had: it could tell that you hyped something but not that you had
          // already scrolled past it twice.
          supabase
            .from("post_views")
            .select("post_id")
            .eq("viewer_id", user.id)
            .in("post_id", candidateIds),
        ]
      : [
          { data: [], error: null },
          { data: [], error: null },
          { data: [], error: null },
          { data: [], error: null },
        ]
  );

  const viewedIds = new Set((tolerate(viewedRes, "posts you have already seen") ?? []).map((v: any) => v.post_id));
  const hypedIds = new Set((tolerate(hypesRes, "posts you have hyped") ?? []).map((h: any) => h.target_id));
  const savedIds = new Set((tolerate(savedRes, "posts you have saved") ?? []).map((s: any) => s.post_id));
  const commentedIds = new Set(
    (tolerate(commentedRes, "posts you have commented on") ?? []).map((c: any) => c.post_id).filter(Boolean)
  );

  // Rank by blended score; recency breaks ties. Then diversify authors.
  const now = Date.now();
  // Drawn fresh per render, so a pull-to-refresh genuinely reshuffles posts
  // that scored close together. It used to be a three-minute wall-clock
  // bucket, which made two refreshes inside that window byte-identical.
  const seed = refreshSeed();
  const scored = [...byId.values()]
    .map((p: any) => ({
      ...p,
      _score:
        feedScore(
          // Ranked as fresh as its newest rehype, shown with its own date.
          { ...p, created_at: rankAt(p) },
          p.user_id === user.id,
          followingIds.has(p.user_id),
          myInterests.size > 0 && postTags(p).some((t) => myInterests.has(t)),
          now,
          authorAff[p.user_id] ?? 0,
          tagAffinityFor(p, tagAff, followedTags),
          hypedIds.has(p.id) || savedIds.has(p.id) || commentedIds.has(p.id),
          viewedIds.has(p.id)
        ) + refreshJitter(p.id, seed),
    }))
    .sort((a: any, b: any) =>
      b._score !== a._score
        ? b._score - a._score
        : new Date(rankAt(b)).getTime() - new Date(rankAt(a)).getTime()
    );
  const ranked = scored.slice(0, 30);
  // Found among everything scored, not only the thirty that made the cut:
  // being chosen for you does not depend on having ranked well.
  const posts = placeGhost(diversify(ranked), ghostId ? scored.find((p: any) => p.id === ghostId) : null);

  // Shots, mixed in.
  //
  // Scored on the post scale (shotFeedScore) so "which shots are worth
  // showing" is answered consistently with the posts around them — but NOT
  // merged into the same sort. With a handful of shots against a few dozen
  // posts a score merge has no stable behaviour: fresh shots sweep the top,
  // then a day later fall past the cut and vanish entirely. placeShots
  // decides how many and where; the score only decides which.
  //
  // Same refresh seed as the posts, so pulling to refresh re-rolls the
  // selection instead of showing the same three every time.
  // Which of these Shots you have already watched. shot_views has recorded
  // this since 0132 and nothing read it, so a Shot you had seen scored
  // exactly as high as one you had not and kept returning to the top.
  // Same shape as the post impressions above, one table along.
  const shotIds = ((shotRows ?? []) as { id: string }[]).map((s) => s.id);
  const watchedRows =
    shotIds.length > 0
      ? tolerate(
          await supabase
            .from("shot_views")
            .select("shot_id")
            .eq("viewer_id", user.id)
            .in("shot_id", shotIds),
          "which Shots you have already watched",
        )
      : [];
  const watchedShotIds = new Set(
    (watchedRows ?? []).map((v: { shot_id: string }) => v.shot_id)
  );

  const shotCandidates = ((shotRows ?? []) as any[])
    .map((s) => ({
      ...s,
      profiles: Array.isArray(s.profiles) ? s.profiles[0] ?? null : s.profiles,
    }))
    .filter((s) => !blockedIds.has(s.user_id) && !quiet.shots.has(s.id))
    .map((s) => ({
      ...s,
      _score:
        shotFeedScore(
          s,
          s.user_id === user.id,
          followingIds.has(s.user_id),
          now,
          authorAff[s.user_id] ?? 0,
          false,
          watchedShotIds.has(s.id)
        ) + refreshJitter(s.id, seed),
    }))
    .sort((a, b) => b._score - a._score);

  const placedShots = placeShots(posts, shotCandidates);

  // ── Ads ────────────────────────────────────────────────────────────────
  //
  // Both inputs are resolved here, on the server, and only the conclusions
  // cross to the client. The age one matters: a browser clock is adjustable,
  // and this decides whether a reader who may be fourteen gets a personalised
  // ad. A null date of birth — every OAuth account that never passed
  // /age-check — is a no, not a maybe.
  // The date of birth never reaches the browser — only the boolean does.
  const adPersonalised = isAdult((await privateProfile)?.dateOfBirth);

  // Country comes from the edge. An absent header is left null and read as
  // "consent required" downstream, so a misconfigured deploy serves nothing
  // rather than serving into the EEA.
  const adCountry = (await headers()).get("x-vercel-ip-country");

  const firstState = await firstRead;

  const currentUserForRow = myProfile
    ? {
        name: myProfile.display_name ?? myProfile.username ?? "You",
        hue: myProfile.avatar_hue ?? 280,
        avatarUrl: (myProfile as any).avatar_url ?? null,
        hasActiveShow: (myShows?.length ?? 0) > 0,
        showId: myShows?.[0]?.id as string | undefined, // entry = oldest
        latestShowId: myShows?.[myShows.length - 1]?.id as string | undefined,
      }
    : undefined;

  // Group by user: keep most-recent-activity order, but enter at their OLDEST show.
  const byUser = new Map<
    string,
    {
      id: string;
      name: string;
      hue: number;
      avatar_url: string | null;
      latestId: string;
      allIds: string[];
      /** Any of their live Shows went somewhere narrower than everybody. */
      restricted: boolean;
      /** This bubble is a shared Show rather than one person's. */
      shared: boolean;
    }
  >();
  for (const s of allActiveShows) {
    if (blockedIds.has(s.user_id)) continue;
    const p = Array.isArray(s.profiles) ? s.profiles[0] : s.profiles;
    const c = Array.isArray(s.collab) ? s.collab[0] : s.collab;
    // A shared Show is one bubble for the collab, not one per person
    // in it — that is what "under one cover" means. Keyed apart from
    // the author so somebody's own Shows and the collab they posted
    // into stay two separate things to open.
    const key = c?.id ? `collab:${c.id}` : s.user_id;
    const existing = byUser.get(key);
    if (!existing) {
      byUser.set(key, {
        id: s.id,
        name: c?.title ?? p?.display_name ?? p?.username ?? "User",
        hue: p?.avatar_hue ?? 280,
        avatar_url: p?.avatar_url ?? null,
        latestId: s.id, // newest first, so the first one seen is the latest
        allIds: [s.id],
        restricted: isRestricted(s.audience),
        shared: Boolean(c?.id),
      });
    } else {
      existing.id = s.id; // iterating newest->oldest, so this ends as the oldest
      existing.allIds.push(s.id);
      // Any one of them being narrow colours the ring: it is one ring
      // for the whole person, and the gold says "something here was
      // only for some people", not "all of it was".
      existing.restricted ||= isRestricted(s.audience);
    }
  }
  // Seen only when EVERY active show from that user has a server-side view
  // Open at the oldest Show you haven't watched yet, so a new Show isn't
  // behind ones you've already seen; all watched, start from the beginning.
  const showEntries = [...byUser.entries()].map(([userId, { allIds, ...v }]) => {
    const oldestFirst = [...allIds].reverse();
    return {
      userId,
      show: {
        ...v,
        id: oldestFirst.find((id) => !viewedShowIds.has(id)) ?? v.id,
        seen: allIds.every((id) => viewedShowIds.has(id)),
      },
    };
  });
  const shows = showEntries.map((e) => e.show);

  /**
   * Whose face in the feed opens a Show rather than a profile, and which one.
   *
   * The row above already knows who has one live; this hands the same answer
   * to the cards below it, at the same entry point — the oldest you have not
   * watched — so tapping someone's face on a post and tapping their ring in
   * the row land in the same place.
   */
  const showByUser: Record<string, string> = Object.fromEntries(
    showEntries.map((e) => [e.userId, e.show.id]),
  );
  if (currentUserForRow?.showId) showByUser[user.id] = currentUserForRow.showId;

  return (
    <>
      {/* The phone's top bar — wordmark feed switch, compass, bell. Not on
          the desktop, where the rail carries the logo, Discover and Activity;
          there the feeds are tabs at the top of the column instead. Web
          only: the Expo app never has the desktop shape. From xl, where the
          right-hand column is shown, the feed switch moves to the top of it
          (DesktopAside, "make for you, following appear on the right", 3 Dec);
          between lg and xl there is no right column, so the tabs stay here. */}
      <HideOnScroll className="lg:hidden">
        <TopBar />
      </HideOnScroll>
      {/* Centred in the column at 520px on the desktop (his pick, 3 Dec: size
          6B "compact"), with no lines round it since his pick K2 on 10 Dec,
          which replaced "add line ... at boundary of feed". Below lg it is
          the column itself, so the phone layout does not move. */}
      <div data-home-feed>
      <HideOnScroll className="hidden bg-background lg:block xl:hidden">
        <FeedTabs />
      </HideOnScroll>
      <PullToRefresh>
        {/* No line under the Shows on the desktop: space alone parts them
            from the feed (his pick K2, 10 Dec). The strip's width is in
            globals.css. */}
        <div data-home-shows>
          {/* His note 6: the Shows fold into a slim line as you read on, and
              leave the screen if you keep going (home/SinceLastNight). */}
          <SinceLastNight shows={shows} currentUser={currentUserForRow} viewerId={user.id} />
        </div>
        {firstState && <FirstThings userId={user.id} name={currentUserForRow?.name ?? "you"} initial={firstState} />}

        {/* Always the feed — FeedList renders the warm-up prompt at the END
            when there's nothing (more) to scroll, so it never opens on a
            dead "no users here" screen. */}
        <FeedList
          initialPosts={posts.map((post: any) => ({
            ...post,
            initialHyped: hypedIds.has(post.id),
            initialSaved: savedIds.has(post.id),
          }))}
          initialShots={placedShots}
          currentUserId={user.id}
          followingIds={[...followingIds]}
          requestedIds={requestedIds}
          hyperIds={hyperIds}
          mutualHyperIds={mutualHyperIds}
          blockedIds={[...blockedIds]}
          hiddenPostIds={[...quiet.posts]}
          showByUser={showByUser}
          adCountry={adCountry}
          adPersonalised={adPersonalised}
        />
      </PullToRefresh>
      </div>
    </>
  );
}
