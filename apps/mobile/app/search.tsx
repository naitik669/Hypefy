import { useCallback, useEffect, useRef, useState } from "react";
import {
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { ChevronLeft, Hash, Play, Search as SearchIcon, X } from "lucide-react-native";
import { latestOnly, SEARCH_CATEGORIES } from "@hypefy/core/search-run";
import { formatCount } from "@hypefy/core/format";
import { supabase } from "@/supabase";
import { peekHold } from "@/feed/peek-hold";
import {
  search,
  suggestions as askSuggestions,
  topicCards,
  loadSearchViewer,
  toggleTagFollow,
  NO_RESULTS,
  type SearchPost,
  type SearchResults,
  type SearchShot,
  type TopicCard,
} from "@/search/load";
import {
  buildSections,
  resultCount,
  suggestionTerm,
  SEARCH_TABS,
  type SearchRow,
  type SearchTab,
} from "@/search/rows";
import { Avatar } from "@/avatar";
import { CommentIcon, HypeIcon, VerifiedStar } from "@/glyphs";
import { base, palette, type, family } from "@/theme";

/**
 * Search — the web's /search page, top to bottom: the bar with its clear
 * button, the Top / People / Posts / Shots / Tags pills, "did you mean",
 * Tags then People then Shots then Posts, the web's failed and empty words,
 * and before anything is typed the topic cards and the Browse grid.
 *
 * Two things this screen has to get right, and both are shared rather
 * than rewritten:
 *
 *  - **Only the newest answer may speak.** `latestOnly` from
 *    @hypefy/core/search-run. Answers do not come back in the order the
 *    questions went out — "ab" can arrive after "abc" — and without it the
 *    late answer to the older question replaces the results for what is
 *    actually in the box.
 *  - **A failed search is not an empty one.** "Nothing's biting" sends
 *    someone away believing their friend is not on Hypefy; "Search didn't
 *    go through" sends them back in a minute.
 *
 * Where this differs from the web, and why (platform, not taste):
 *  - No Recent searches and no People to follow under Browse: see
 *    src/search/load.ts — recent searches need a key-value store this app
 *    does not install.
 *  - Holding a tile does not peek, and a post tile opens its comments,
 *    because the phone has no single-post screen yet.
 *  - The tag follow notice is a strip at the foot of this screen: the
 *    phone has no app-wide toast.
 *  - The web's fishing drawing is not drawn; the words and the button are.
 */

/** The web's debounce on the search box. */
const DEBOUNCE_MS = 350;

/** The web's chrome-bar and border/60. */
const CHROME = "rgba(10, 10, 10, 0.96)";
const HAIRLINE = "rgba(42, 42, 42, 0.6)";

export default function Search() {
  const insets = useSafeAreaInsets();
  // A tag opened from elsewhere (Settings → Topics you follow) arrives as
  // ?q=#tag: the phone has no /tag page, so it lands on that tag's search.
  const { q } = useLocalSearchParams<{ q?: string }>();
  const [query, setQuery] = useState(typeof q === "string" ? q : "");
  const [tab, setTab] = useState<SearchTab>(typeof q === "string" && q.startsWith("#") ? "Tags" : "Top");
  const [results, setResults] = useState<SearchResults>(NO_RESULTS);
  const [suggested, setSuggested] = useState<{ term: string; kind: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [topics, setTopics] = useState<TopicCard[] | null>(null);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [followedTags, setFollowedTags] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);

  /*
   * Refs, and the places in this app where that is right: `latestOnly`
   * hands out ids that must survive re-renders, and the blocked set is
   * read inside a search that started before it may have arrived. Nothing
   * renders from either.
   */
  const runs = useRef(latestOnly()).current;
  const blocked = useRef<Set<string>>(new Set());

  useEffect(() => {
    let live = true;
    void topicCards(supabase as never).then((t) => {
      if (live) setTopics(t);
    });
    void supabase.auth.getUser().then(async (res) => {
      const id = res.data.user?.id ?? null;
      if (!live || !id) return;
      setViewerId(id);
      const viewer = await loadSearchViewer(supabase as never, id);
      if (!live) return;
      blocked.current = viewer.blocked;
      setFollowedTags(viewer.followedTags);
    });
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 2500);
    return () => clearTimeout(timer);
  }, [notice]);

  const ask = useCallback(
    async (q: string) => {
      const run = runs.begin();
      if (!q.trim()) {
        setResults(NO_RESULTS);
        setSuggested([]);
        setBusy(false);
        setSearched(false);
        setError(null);
        return;
      }
      setBusy(true);
      try {
        const [found, maybe] = await Promise.all([
          search(supabase as never, q, blocked.current),
          askSuggestions(supabase as never, q),
        ]);
        // Something newer has been asked since. This answer is for a
        // question nobody is looking at any more.
        if (!runs.isCurrent(run)) return;
        setError(null);
        setResults(found);
        setSuggested(maybe);
        setSearched(true);
        // The web moves a #search off People, which a #search never asks.
        if (found.scope.kind === "tag") setTab((t) => (t === "People" ? "Posts" : t));
      } catch (e) {
        if (!runs.isCurrent(run)) return;
        setError(e instanceof Error ? e.message : "Search did not work.");
        setSearched(true);
      } finally {
        if (runs.isCurrent(run)) setBusy(false);
      }
    },
    [runs],
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      void ask(query);
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query, ask]);

  /** A chip, a topic card or a suggestion: the same as typing the term. */
  function searchFor(term: string) {
    setQuery(term);
    if (term.startsWith("#")) setTab("Tags");
  }

  async function flipTag(tag: string) {
    const t = tag.replace(/^#/, "").toLowerCase();
    const was = followedTags.has(t);
    const flip = (on: boolean) =>
      setFollowedTags((prev) => {
        const next = new Set(prev);
        if (on) next.add(t);
        else next.delete(t);
        return next;
      });
    flip(!was);
    const res = await toggleTagFollow(supabase as never, t);
    if ("error" in res) {
      flip(was);
      setNotice(res.error);
      return;
    }
    // Followed tags feed the ranker, so this is a feed change, not a
    // bookmark. The web says so; so does this.
    setNotice(was ? `Unfollowed #${t}` : `Following #${t} — more of it in your feed`);
  }

  const sections = buildSections(results, tab);
  const count = resultCount(results);
  const typed = query.trim().length > 0;
  const failed = !!error || results.failed;

  return (
    <View style={base.screen}>
      <View style={[styles.header, { paddingTop: insets.top, height: 56 + insets.top }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => (router.canGoBack() ? router.back() : router.replace("/home"))}
          style={styles.back}
        >
          <ChevronLeft size={24} color={palette.foreground} />
        </Pressable>
        <View style={styles.field}>
          <SearchIcon size={18} color={palette.muted} />
          <TextInput
            accessibilityLabel="Search"
            placeholder="Search people, posts, Shots, #tags"
            placeholderTextColor={palette.faint}
            value={query}
            onChangeText={setQuery}
            autoCapitalize="none"
            autoCorrect={false}
            autoFocus
            returnKeyType="search"
            style={styles.input}
          />
          {query ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              hitSlop={8}
              onPress={() => setQuery("")}
              style={styles.clear}
            >
              <X size={16} color={palette.faint} />
            </Pressable>
          ) : null}
        </View>
      </View>

      {typed ? <Pills tab={tab} onChange={setTab} /> : null}

      {busy ? (
        <Skeleton />
      ) : !typed || !searched ? (
        <Discovery topics={topics} onSearch={searchFor} />
      ) : failed ? (
        <View accessibilityRole="alert" style={styles.state}>
          {/*
            * Not "nothing matched". The search broke, and telling someone
            * their friend is not here when it simply broke is the worse of
            * the two wrong answers.
            */}
          <Text style={styles.stateTitle}>Search didn’t go through</Text>
          <Text style={styles.stateText}>Check your connection and try again.</Text>
          <Pressable accessibilityRole="button" onPress={() => void ask(query)} style={styles.ghost}>
            <Text style={styles.ghostText}>Try again</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={sections}
          keyExtractor={(row) => row.key}
          renderItem={({ item }) => (
            <Row row={item} viewerId={viewerId} followedTags={followedTags} onTag={searchFor} onFollowTag={flipTag} />
          )}
          contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={
            suggested.length > 0 && count < 3 ? (
              <Text style={styles.didYouMean}>
                Did you mean{" "}
                {suggested.map((s, i) => (
                  <Text key={s.term}>
                    {i > 0 ? <Text style={styles.faint}> · </Text> : null}
                    <Text
                      accessibilityRole="button"
                      onPress={() => searchFor(suggestionTerm(s))}
                      style={styles.suggestion}
                    >
                      {suggestionTerm(s)}
                    </Text>
                  </Text>
                ))}
                ?
              </Text>
            ) : undefined
          }
          ListEmptyComponent={
            count === 0 ? (
              <View style={styles.state}>
                <Text style={styles.stateTitle}>Nothing&apos;s biting</Text>
                <Text style={styles.stateText}>Try another name or #tag.</Text>
                <Pressable accessibilityRole="button" onPress={() => setQuery("")} style={styles.ghost}>
                  <Text style={styles.ghostText}>Clear search</Text>
                </Pressable>
              </View>
            ) : undefined
          }
        />
      )}

      {notice ? (
        <View pointerEvents="none" style={[styles.notice, { bottom: insets.bottom + 16 }]}>
          <Text style={styles.noticeText}>{notice}</Text>
        </View>
      ) : null}
    </View>
  );
}

/** The web's FilterPills: px16 pb12 gap8, the chosen one lime. */
function Pills({ tab, onChange }: { tab: SearchTab; onChange: (t: SearchTab) => void }) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      style={styles.pillsBar}
      contentContainerStyle={styles.pills}
    >
      {SEARCH_TABS.map((t) => {
        const on = t === tab;
        return (
          <Pressable
            key={t}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(t)}
            style={[styles.pill, on ? styles.pillOn : styles.pillOff]}
          >
            <Text style={[styles.pillText, on ? styles.pillTextOn : styles.pillTextOff]}>{t}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** The web's ListRowSkeleton ×5 at a 46 avatar. */
function Skeleton() {
  return (
    <View style={styles.skeleton}>
      {Array.from({ length: 5 }).map((_, i) => (
        <View key={i} style={styles.skeletonRow}>
          <View style={styles.skeletonAvatar} />
          <View style={styles.skeletonLines}>
            <View style={[styles.skeletonLine, { width: "45%" }]} />
            <View style={[styles.skeletonLine, { width: "30%" }]} />
          </View>
        </View>
      ))}
    </View>
  );
}

/** The web's SearchDiscovery, less Recent and People to follow (see the top of this file). */
function Discovery({ topics, onSearch }: { topics: TopicCard[] | null; onSearch: (term: string) => void }) {
  const { width } = useWindowDimensions();
  // Two columns, 10px apart, inside 16px margins.
  const cell = (width - 32 - 10) / 2;
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.discovery}>
      {/* Only when the app has some: four empty frames under a heading is
          worse than not asking the question. */}
      {topics && topics.length > 0 ? (
        <View>
          <Text style={styles.discoveryHeading}>TOPICS RIGHT NOW</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            snapToInterval={162 + 12}
            decelerationRate="fast"
            style={styles.topicsBleed}
            contentContainerStyle={styles.topics}
          >
            {topics.map((t) => (
              <Pressable
                key={t.tag}
                accessibilityRole="button"
                accessibilityLabel={`#${t.tag}, ${t.post_count} ${t.post_count === 1 ? "post" : "posts"}`}
                onPress={() => onSearch(`#${t.tag}`)}
                style={({ pressed }) => [styles.topic, pressed && styles.topicPressed]}
              >
                {t.cover_url ? (
                  <>
                    <Image source={{ uri: t.cover_url }} style={StyleSheet.absoluteFill} contentFit="cover" />
                    {/* from-black/85 via-black/25 to-transparent, bottom up. */}
                    <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" preserveAspectRatio="none">
                      <Defs>
                        <LinearGradient id={`topic-${t.tag}`} x1="0" y1="1" x2="0" y2="0">
                          <Stop offset="0" stopColor="#000000" stopOpacity={0.85} />
                          <Stop offset="0.5" stopColor="#000000" stopOpacity={0.25} />
                          <Stop offset="1" stopColor="#000000" stopOpacity={0} />
                        </LinearGradient>
                      </Defs>
                      <Rect x="0" y="0" width="100%" height="100%" fill={`url(#topic-${t.tag})`} />
                    </Svg>
                  </>
                ) : (
                  <View style={styles.topicBlank}>
                    <Hash size={44} strokeWidth={2.5} color={palette.faint} />
                  </View>
                )}
                <View style={styles.topicLabel}>
                  <Text style={styles.topicTag} numberOfLines={1}>
                    #{t.tag}
                  </Text>
                  <Text style={styles.topicCount}>
                    {formatCount(t.post_count)} {t.post_count === 1 ? "post" : "posts"}
                  </Text>
                </View>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : null}

      <View>
        <Text style={styles.discoveryHeading}>BROWSE</Text>
        <View style={styles.browse}>
          {SEARCH_CATEGORIES.map((c) => (
            <Pressable
              key={c}
              accessibilityRole="button"
              onPress={() => onSearch(c.toLowerCase())}
              style={({ pressed }) => [styles.browseCell, { width: cell }, pressed && styles.browsePressed]}
            >
              <Text style={styles.browseText} numberOfLines={1}>
                {c}
              </Text>
              <Hash size={15} color={palette.faint} />
            </Pressable>
          ))}
        </View>
      </View>
    </ScrollView>
  );
}

function Row({
  row,
  viewerId,
  followedTags,
  onTag,
  onFollowTag,
}: {
  row: SearchRow;
  viewerId: string | null;
  followedTags: Set<string>;
  onTag: (term: string) => void;
  onFollowTag: (tag: string) => void;
}) {
  if (row.kind === "heading") {
    const grid = row.label === "Shots" || row.label === "Posts";
    return <Text style={[styles.heading, grid && styles.headingGrid]}>{row.label.toUpperCase()}</Text>;
  }

  if (row.kind === "tag") {
    const t = row.tag;
    const on = followedTags.has(t.tag.replace(/^#/, "").toLowerCase());
    return (
      <View style={styles.listRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`#${t.tag}`}
          onPress={() => onTag(`#${t.tag}`)}
          style={styles.listRowMain}
        >
          <View style={styles.tagMark}>
            <Hash size={18} color={palette.hashtag} />
          </View>
          <View style={styles.flex}>
            <Text style={styles.name} numberOfLines={1}>
              #{t.tag}
            </Text>
            <Text style={styles.sub} numberOfLines={1}>
              {t.count} {t.count === 1 ? "post" : "posts"}
            </Text>
          </View>
        </Pressable>
        {viewerId ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => onFollowTag(t.tag)}
            style={[styles.follow, on ? styles.followOn : styles.followOff]}
          >
            <Text style={[styles.followText, on ? styles.followTextOn : styles.followTextOff]}>
              {on ? "Following" : "Follow"}
            </Text>
          </Pressable>
        ) : null}
      </View>
    );
  }

  if (row.kind === "person") {
    const p = row.person;
    const name = p.display_name || p.username || "Someone";
    const followers = typeof p.followers === "number" && p.followers > 0 ? p.followers : null;
    return (
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={`${name}'s profile`}
        disabled={!p.username}
        onPress={() =>
          p.username && router.push({ pathname: "/u/[username]", params: { username: p.username } })
        }
        style={({ pressed }) => [styles.listRow, pressed && styles.pressed]}
      >
        <Avatar name={name} hue={p.avatar_hue ?? 280} size={44} src={p.avatar_url} />
        <View style={styles.flex}>
          <View style={styles.nameLine}>
            <Text style={styles.name} numberOfLines={1}>
              {name}
            </Text>
            {p.is_verified && <VerifiedStar size={13} />}
          </View>
          {/* Handle plus followers, because the ranker weighs both and a list
              whose order you cannot account for reads as no order at all. */}
          <Text style={styles.sub} numberOfLines={1}>
            @{p.username}
            {followers !== null ? ` · ${followers} follower${followers === 1 ? "" : "s"}` : ""}
          </Text>
        </View>
      </Pressable>
    );
  }

  if (row.kind === "shots") {
    return (
      <View style={styles.shotRow}>
        {row.shots.map((s) => (
          <ShotTile key={s.id} shot={s} />
        ))}
        {fillers(row.shots.length, styles.shotTileSpace)}
      </View>
    );
  }

  return (
    <View style={styles.postRow}>
      {row.posts.map((p) => (
        <PostTile key={p.id} post={p} />
      ))}
      {fillers(row.posts.length, styles.postTileSpace)}
    </View>
  );
}

/** Empty cells so a short last row keeps the grid's column width. */
function fillers(n: number, style: object) {
  return Array.from({ length: 3 - n }).map((_, i) => <View key={`f${i}`} style={style} />);
}

/** The web's ShotResultsGrid cell: 9:16, rounded-xl, a Play mark, the caption on a scrim. */
function ShotTile({ shot }: { shot: SearchShot }) {
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={shot.caption ? `Shot: ${shot.caption}` : "Shot"}
      onPress={() => router.push({ pathname: "/shots", params: { start: shot.id } })}
      style={styles.shotTile}
    >
      {shot.poster_url ? <Image source={{ uri: shot.poster_url }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
      <View style={styles.shotPlay}>
        <Play size={14} color="#ffffff" fill="#ffffff" />
      </View>
      {shot.caption ? (
        <>
          <Fade id={`shot-${shot.id}`} from={0.75} />
          <Text style={styles.shotCaption} numberOfLines={2}>
            {shot.caption}
          </Text>
        </>
      ) : null}
    </Pressable>
  );
}

/** The web's PostResultsGrid cell: square, rounded-2xl, counts on a scrim. */
function PostTile({ post }: { post: SearchPost }) {
  const media = post.image_urls?.[0] ?? post.image_url ?? null;
  const author = post.profiles?.display_name || post.profiles?.username || "Someone";
  const words = post.caption ?? post.body ?? "";
  const hue = post.profiles?.avatar_hue ?? 280;
  const hypes = post.hype_count ?? 0;
  const comments = post.comment_count ?? 0;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={words || `Post by ${author}`}
      onPress={() =>
        router.push({ pathname: "/post/[id]", params: { id: post.id } })
      }
      {...peekHold({
        kind: "post",
        id: post.id,
        image: media,
        ratio: post.aspect_ratio,
        caption: words,
        ownerId: post.user_id,
        hypeCount: hypes,
        commentCount: comments,
      })}
      style={styles.postTile}
    >
      {media ? (
        <Image source={{ uri: media }} style={StyleSheet.absoluteFill} contentFit="cover" />
      ) : (
        // A text post has no picture, and a blank tile reads as a failed
        // image: the web shows the words on the author's hue.
        <>
          <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" preserveAspectRatio="none">
            <Defs>
              <LinearGradient id={`text-${post.id}`} x1="0.18" y1="0.11" x2="0.82" y2="0.89">
                <Stop offset="0" stopColor={`hsl(${hue}, 55%, 20%)`} />
                <Stop offset="1" stopColor={palette.surface} />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill={`url(#text-${post.id})`} />
          </Svg>
          <View style={styles.textTile}>
            <Text style={styles.textTileWords} numberOfLines={5}>
              {words}
            </Text>
          </View>
        </>
      )}
      {hypes > 0 || comments > 0 ? (
        <>
          <Fade id={`post-${post.id}`} from={0.7} />
          <View style={styles.counts}>
            {hypes > 0 ? (
              <View style={styles.count}>
                <HypeIcon size={10} color="#ffffff" fill="#ffffff" />
                <Text style={styles.countText}>{formatCount(hypes)}</Text>
              </View>
            ) : null}
            {comments > 0 ? (
              <View style={styles.count}>
                <CommentIcon size={10} color="#ffffff" />
                <Text style={styles.countText}>{formatCount(comments)}</Text>
              </View>
            ) : null}
          </View>
        </>
      ) : null}
    </Pressable>
  );
}

/** bg-gradient-to-t from-black/N to-transparent, over the foot of a tile. */
function Fade({ id, from }: { id: string; from: number }) {
  return (
    <Svg style={styles.fade} width="100%" height="100%" preserveAspectRatio="none" pointerEvents="none">
      <Defs>
        <LinearGradient id={`fade-${id}`} x1="0" y1="1" x2="0" y2="0">
          <Stop offset="0" stopColor="#000000" stopOpacity={from} />
          <Stop offset="1" stopColor="#000000" stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="100%" height="100%" fill={`url(#fade-${id})`} />
    </Svg>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 8,
    backgroundColor: CHROME,
    borderBottomWidth: 1,
    borderBottomColor: HAIRLINE,
  },
  back: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  field: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 44,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingHorizontal: 16,
    marginRight: 8,
  },
  input: {
    flex: 1,
    color: palette.foreground,
    fontFamily: family.normal,
    fontSize: type.sm,
    padding: 0,
  },
  clear: { marginRight: -4, padding: 4, borderRadius: 999 },

  pillsBar: { flexGrow: 0, paddingTop: 12 },
  pills: { gap: 8, paddingHorizontal: 16, paddingBottom: 12 },
  pill: { borderRadius: 999, paddingHorizontal: 16, paddingVertical: 6 },
  pillOn: { backgroundColor: palette.accent },
  pillOff: { backgroundColor: palette.surface },
  pillText: { fontFamily: family.semibold, fontSize: type.sm },
  pillTextOn: { color: palette.accentInk },
  pillTextOff: { color: palette.muted },

  skeleton: { paddingTop: 8 },
  skeletonRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  skeletonAvatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: palette.elevated },
  skeletonLines: { flex: 1, gap: 8 },
  skeletonLine: { height: 10, borderRadius: 5, backgroundColor: palette.elevated },

  didYouMean: { paddingHorizontal: 16, paddingTop: 12, color: palette.muted, fontFamily: family.normal, fontSize: type.sm },
  suggestion: { color: palette.accent, fontFamily: family.bold, textDecorationLine: "underline" },
  faint: { color: palette.faint },

  state: { alignItems: "center", gap: 12, paddingHorizontal: 24, paddingTop: 40, paddingBottom: 56 },
  stateTitle: { color: palette.foreground, fontFamily: family.extrabold, fontSize: type.base, textAlign: "center" },
  stateText: { color: palette.muted, fontFamily: family.normal, fontSize: type.sm, textAlign: "center" },
  ghost: {
    minHeight: 40,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: palette.border,
    paddingHorizontal: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  ghostText: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm },

  discovery: { gap: 28, paddingHorizontal: 16, paddingVertical: 16 },
  discoveryHeading: { color: palette.faint, fontFamily: family.bold, fontSize: type.xs, letterSpacing: 1.2 },
  topicsBleed: { marginHorizontal: -16, marginTop: 8 },
  topics: { gap: 12, paddingHorizontal: 16, paddingBottom: 4 },
  topic: {
    width: 162,
    height: 132,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.elevated,
    overflow: "hidden",
  },
  topicPressed: { transform: [{ scale: 0.97 }] },
  topicBlank: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
  topicLabel: { position: "absolute", left: 0, right: 0, bottom: 0, padding: 12 },
  topicTag: { color: "#ffffff", fontFamily: family.extrabold, fontSize: type.sm },
  topicCount: { color: "rgba(255, 255, 255, 0.7)", fontFamily: family.semibold, fontSize: 11 },
  browse: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 8 },
  browseCell: {
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.elevated,
    paddingHorizontal: 14,
  },
  browsePressed: { backgroundColor: palette.surface },
  browseText: { flexShrink: 1, color: palette.foreground, fontFamily: family.bold, fontSize: type.sm },

  heading: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 4,
    color: palette.faint,
    fontFamily: family.bold,
    fontSize: type.xs,
    letterSpacing: 1.2,
  },
  headingGrid: { paddingTop: 16, paddingBottom: 8 },

  listRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  listRowMain: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 12 },
  tagMark: { width: 44, height: 44, borderRadius: 22, backgroundColor: palette.surface, alignItems: "center", justifyContent: "center" },
  flex: { flex: 1, minWidth: 0 },
  nameLine: { flexDirection: "row", alignItems: "center", gap: 4 },
  name: { flexShrink: 1, color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm },
  sub: { color: palette.muted, fontFamily: family.normal, fontSize: type.xs },
  follow: { borderRadius: 12, paddingHorizontal: 14, paddingVertical: 6 },
  followOff: { backgroundColor: palette.accent },
  followOn: { borderWidth: 1, borderColor: palette.border },
  followText: { fontFamily: family.bold, fontSize: type.xs },
  followTextOff: { color: palette.accentInk },
  followTextOn: { color: palette.foreground },

  shotRow: { flexDirection: "row", gap: 6, paddingHorizontal: 6, paddingBottom: 6 },
  shotTile: { flex: 1, aspectRatio: 9 / 16, borderRadius: 12, overflow: "hidden", backgroundColor: palette.surface },
  shotTileSpace: { flex: 1 },
  shotPlay: { position: "absolute", right: 6, top: 6 },
  shotCaption: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 6,
    paddingBottom: 4,
    color: "#ffffff",
    fontFamily: family.semibold,
    fontSize: 10,
    lineHeight: 12,
  },

  postRow: { flexDirection: "row", gap: 8, paddingHorizontal: 8, paddingBottom: 8 },
  postTile: { flex: 1, aspectRatio: 1, borderRadius: 16, overflow: "hidden", backgroundColor: palette.surface },
  postTileSpace: { flex: 1 },
  textTile: { ...StyleSheet.absoluteFill, justifyContent: "center", padding: 8 },
  textTileWords: { color: "rgba(255, 255, 255, 0.9)", fontFamily: family.medium, fontSize: 11, lineHeight: 15 },
  fade: { position: "absolute", left: 0, right: 0, bottom: 0, height: 44 },
  counts: { position: "absolute", left: 0, right: 0, bottom: 0, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 8, paddingBottom: 6 },
  count: { flexDirection: "row", alignItems: "center", gap: 2 },
  countText: { color: "#ffffff", fontFamily: family.bold, fontSize: 10 },

  notice: {
    position: "absolute",
    alignSelf: "center",
    borderRadius: 999,
    backgroundColor: palette.elevated,
    borderWidth: 1,
    borderColor: palette.border,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  noticeText: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.xs },

  pressed: { opacity: 0.7 },
});
