import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Image } from "expo-image";
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import { ChevronLeft, ChevronRight, Compass, Play, Search } from "lucide-react-native";
import { PEOPLE_WORDS } from "@/people/hidden";
import { navSpace } from "@hypefy/tokens";
import { shotShows } from "@hypefy/core/shot-settings";
import { formatCount } from "@hypefy/core/format";
import { reshuffle, type Mixed } from "@hypefy/core/discover-mix";
import { supabase } from "@/supabase";
import { signedIn } from "@/auth/who";
import { peekHold } from "@/feed/peek-hold";
import { loadDiscover, type DiscoverData, type DiscoverProfile, type DiscoverShot, type RankedPost } from "@/discover/load";
import { BROWSE, STEP, TOPIC_ICONS, imageOf, pinColumns, pinTiles, textOf, textPinColours, tileRatio } from "@/discover/pins";
import { setFollow } from "@/profile/load";
import { PHOSPHOR_PATHS, PHOSPHOR_VIEW_BOX, type PhosphorIconName, type PhosphorWeight } from "@/phosphor-paths";
import { Avatar } from "@/avatar";
import { CommentIcon, HypeIcon, VerifiedStar } from "@/glyphs";
import { usePullToRefresh } from "@/ui/PullToRefresh";
import { failedLoad, stillTheirs } from "@/ui/refresh-failure";
import { toast } from "@/ui/toast";
import { Appear } from "@/motion/Appear";
import { base, family, palette, radius, type } from "@/theme";

/**
 * Discover: the web's (src/app/(app)/discover/page.tsx and
 * src/components/discover/DiscoverView.tsx, PinFeed.tsx, DiscoverFilter.tsx).
 *
 * Its own header with a back arrow, because Discover is somewhere you go
 * (the compass on Home), not a tab; then search beside the filter; then
 * what the filter says: For You (the three-column pin board, Shots mixed
 * through it), Blowing Up, Shots, People, Tags, or a topic.
 *
 * **Not here yet, each a gap and not a design choice:**
 *  - **The endless feed.** The web reads on past its 150-post pool; the
 *    phone shows the pool, 24 more at a time as you near the bottom, and stops.
 *  - **"Hyped by your people"** over the Shots view: it needs the hypes of
 *    the people you follow, which the phone does not read yet.
 */

export default function Discover() {
  const insets = useSafeAreaInsets();
  const [data, setData] = useState<DiscoverData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [cat, setCat] = useState<string>("For You");
  const [filterOpen, setFilterOpen] = useState(false);
  /** The reshuffle seed, bumped by a pull, as the web's refreshCount. */
  const [refreshCount, setRefreshCount] = useState(0);
  const [shown, setShown] = useState(STEP);
  /** Whose Discover is on screen, or null when none is: what a failed refresh may keep. */
  const shownFor = useRef<string | null>(null);

  const fetchAll = useCallback(async (): Promise<
    { kind: "ok"; data: DiscoverData; viewerId: string } | { kind: "failed"; message: string; askedFor: string | null } | { kind: "signed-out" }
  > => {
    let askedFor: string | null = null;
    try {
      const user = signedIn(await supabase.auth.getUser());
      if (!user) return { kind: "signed-out" };
      askedFor = user.id;
      return { kind: "ok", data: await loadDiscover(supabase as never, user.id), viewerId: user.id };
    } catch (e) {
      return { kind: "failed", message: e instanceof Error ? e.message : "Could not load Discover.", askedFor };
    }
  }, []);

  const apply = useCallback((result: Awaited<ReturnType<typeof fetchAll>>) => {
    if (result.kind === "signed-out") {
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
        // Another account's: gone, not left behind the message.
        shownFor.current = null;
        setData(null);
      }
      setError(failure.message);
      return;
    }
    setError(null);
    shownFor.current = result.viewerId;
    setViewerId(result.viewerId);
    setData(result.data);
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

  const reload = useCallback(async () => {
    const result = await fetchAll();
    apply(result);
    // Nothing came, so the board stays as it was, not reshuffled or cut short.
    if (result.kind !== "ok") return;
    setRefreshCount((n) => n + 1);
    setShown(STEP);
  }, [fetchAll, apply]);
  // The web's pull to refresh, not Android's spinner (ui/PullToRefresh).
  const pull = usePullToRefresh(reload);

  const feed = useMemo(() => (data ? reshuffle(data.posts, refreshCount) : []), [data, refreshCount]);

  /** Near the bottom: the next 24, as the web's sentinel does. */
  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
    if (contentOffset.y + layoutMeasurement.height > contentSize.height - 1400) setShown((n) => n + STEP);
  }, []);

  const header = <Header topInset={insets.top} />;

  if (error) {
    return (
      <View style={base.screen}>
        {header}
        <View style={[base.screen, base.centre]}>
          <Text style={base.title}>Could not load Discover</Text>
          <Text style={[base.body, styles.gap]}>{error}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Try again" style={styles.retry} onPress={() => void reload()}>
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  if (!data) {
    return (
      <View style={base.screen}>
        {header}
        <View style={[base.screen, base.centre]}>
          <ActivityIndicator color={palette.accent} />
        </View>
      </View>
    );
  }

  const everythingEmpty = data.posts.length === 0 && data.trendingShots.length === 0 && data.people.length === 0;
  const topic = data.rails.find((r) => r.label === cat);

  return (
    <View style={base.screen}>
      {header}
      <View style={styles.pullBox} {...pull.panHandlers}>
      {pull.indicator}
      <ScrollView
        stickyHeaderIndices={everythingEmpty ? undefined : [0]}
        onScroll={(e) => {
          pull.track(e);
          if (cat === "For You") onScroll(e);
        }}
        scrollEventThrottle={16}
        overScrollMode="never"
        contentContainerStyle={{ paddingBottom: navSpace(insets.bottom) + 24 }}
      >
        {everythingEmpty ? (
          <Empty title="Nothing to discover yet" text="Discover fills up as people post. Be the reason it does." cta="Create a post" onCta={() => router.push("/create/post")} />
        ) : (
          [
            <View key="bar" style={styles.searchRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Search people, posts and tags"
                onPress={() => router.push("/search")}
                style={({ pressed }) => [styles.searchPill, pressed && styles.searchPressed]}
              >
                <Search size={18} color={palette.muted} />
                <Text style={styles.searchHint}>Search people, posts, #tags</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={cat !== "For You" ? `Filter: ${cat}` : "Filter"}
                accessibilityState={{ expanded: filterOpen }}
                onPress={() => setFilterOpen(true)}
                style={[styles.filterButton, filterOpen && styles.filterButtonOpen]}
              >
                <Glyph name="SlidersHorizontal" weight="regular" size={19} color={filterOpen ? palette.foreground : palette.muted} />
                {cat !== "For You" && <View style={styles.filterDot} />}
              </Pressable>
            </View>,

            <View key={cat} style={styles.body}>
              {cat === "For You" && (
                <View style={styles.pt2}>
                  <PinBoard posts={feed.slice(0, Math.max(shown, 0))} shots={data.feedShots} />
                </View>
              )}

              {cat === "Blowing Up" && (
                <Section title="Blowing up 🔥">
                  <PinBoard posts={data.trendingPosts} shots={[]} />
                </Section>
              )}

              {topic && (
                <Section title={topic.label}>
                  <PinBoard posts={topic.posts} shots={[]} />
                </Section>
              )}

              {cat === "Shots" &&
                (data.trendingShots.length > 0 ? (
                  <Section title="Shots">
                    <ShotGrid shots={data.trendingShots} viewerId={viewerId} />
                  </Section>
                ) : (
                  <Empty title="No Shots fired yet" text="Be the first one on the reel." />
                ))}

              {cat === "People" && <PeopleGridLink />}
              {cat === "People" &&
                (data.people.length > 0 || data.newPeople.length > 0 ? (
                  <>
                    {data.people.length > 0 && (
                      <Section eyebrow="Follow" title="Creators">
                        {data.people.map((p) => (
                          <CreatorRow key={p.id} person={p} viewerId={viewerId} />
                        ))}
                      </Section>
                    )}
                    {data.newPeople.length > 0 && (
                      <Section eyebrow="Say hi first" title="New this week">
                        {data.newPeople.map((p) => (
                          <CreatorRow key={p.id} person={p} viewerId={viewerId} />
                        ))}
                      </Section>
                    )}
                  </>
                ) : (
                  <Empty title="No suggestions yet" text="As you follow people and post, your circle fills up here." />
                ))}

              {cat === "Tags" &&
                (data.tags.length > 0 ? (
                  <View style={styles.pt2}>
                    {data.tags.map((t) => (
                      <Pressable
                        key={t.tag}
                        accessibilityRole="link"
                        onPress={() => router.push({ pathname: "/tag/[tag]", params: { tag: t.tag } })}
                        style={styles.tagRow}
                      >
                        <View style={styles.tagMark}>
                          <Text style={styles.tagHash}>#</Text>
                        </View>
                        <View style={styles.flex}>
                          <Text style={styles.tagName} numberOfLines={1}>
                            #{t.tag}
                          </Text>
                          <Text style={styles.tagCount} numberOfLines={1}>
                            {t.count} {t.count === 1 ? "post" : "posts"}
                          </Text>
                        </View>
                      </Pressable>
                    ))}
                  </View>
                ) : (
                  <Empty title="No tags trending" text="Throw #tags on your posts and start a wave." />
                ))}
            </View>,
          ]
        )}
      </ScrollView>
      </View>

      <FilterMenu
        open={filterOpen}
        top={insets.top + 56 + 10 + 44 + 8}
        value={cat}
        topics={data.rails.map((r) => r.label)}
        onClose={() => setFilterOpen(false)}
        onPick={(next) => {
          setCat(next);
          setFilterOpen(false);
        }}
      />
    </View>
  );
}

/** The web's PageHeader with showBack: 56px under the notch, a 17px extrabold title. */
function Header({ topInset }: { topInset: number }) {
  return (
    <View style={[styles.header, { paddingTop: topInset, height: 56 + topInset }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Back"
        onPress={() => (router.canGoBack() ? router.back() : router.replace("/home"))}
        style={styles.back}
      >
        <ChevronLeft size={24} color={palette.foreground} />
      </Pressable>
      <Text accessibilityRole="header" style={styles.title} numberOfLines={1}>
        Discover
      </Text>
    </View>
  );
}

function Glyph({ name, weight, size, color }: { name: PhosphorIconName; weight: PhosphorWeight; size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox={PHOSPHOR_VIEW_BOX}>
      {PHOSPHOR_PATHS[name][weight].map((d) => (
        <Path key={d} d={d} fill={color} />
      ))}
    </Svg>
  );
}

/** The web's Section: an optional 10px eyebrow, then a 17px extrabold title. */
function Section({ eyebrow, title, children }: { eyebrow?: string; title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      {eyebrow ? <Text style={styles.eyebrow}>{eyebrow.toUpperCase()}</Text> : null}
      <Text style={[styles.sectionTitle, eyebrow ? styles.sectionTitleUnder : styles.sectionTitleAlone]}>{title}</Text>
      {children}
    </View>
  );
}

/** Three columns, 4px gutters, 10px corners: the web's PinFeed grid. */
function PinBoard({ posts, shots }: { posts: RankedPost[]; shots: DiscoverShot[] }) {
  const { width } = useWindowDimensions();
  const colWidth = (width - 8 - 8) / 3;
  const columns = useMemo(() => pinColumns(pinTiles(posts, shots)), [posts, shots]);
  return (
    <View style={styles.board}>
      {columns.map((col, c) => (
        <View key={c} style={styles.boardColumn}>
          {col.map((t) => (
            <PinTile key={`${t.kind}:${t.item.id}`} tile={t} width={colWidth} />
          ))}
        </View>
      ))}
    </View>
  );
}

/** Holding a Shot lifts it out and plays it (web GridPeek). */
const holdShot = (s: DiscoverShot) =>
  peekHold({
    kind: "shot",
    id: s.id,
    image: s.poster_url,
    video: s.media_url,
    ratio: 9 / 16,
    caption: s.caption,
    ownerId: s.user_id,
    hypeCount: s.hype_count,
    commentCount: s.comment_count,
  });

function PinTile({ tile, width }: { tile: Mixed<RankedPost, DiscoverShot>; width: number }) {
  if (tile.kind === "shot") {
    const shot = tile.item;
    return (
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={shot.caption ? `Shot: ${shot.caption}` : "Shot"}
        onPress={() => router.push({ pathname: "/shots", params: { start: shot.id } })}
        {...holdShot(shot)}
        style={[styles.shotPin, { height: (width * 16) / 9 }]}
      >
        {shot.poster_url ? <Image source={{ uri: shot.poster_url }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
        <View style={styles.playMark}>
          <Play size={11} color="#ffffff" fill="#ffffff" />
        </View>
      </Pressable>
    );
  }
  const pin = tile.item;
  const img = imageOf(pin);
  const text = textOf(pin);
  const name = pin.profiles?.display_name ?? pin.profiles?.username ?? "Someone";
  // The web's PinFeed links /p/<id>: the post's own page (18 Dec 2026; it opened the comments before there was one).
  const open = () => router.push({ pathname: "/post/[id]", params: { id: pin.id } });
  if (img) {
    const held = peekHold({
      kind: "post",
      id: pin.id,
      image: img,
      ratio: pin.aspect_ratio,
      caption: text,
      ownerId: pin.user_id,
      hypeCount: pin.hype_count,
      commentCount: pin.comment_count,
    });
    return (
      <Pressable accessibilityRole="link" accessibilityLabel={text || `Post by ${name}`} onPress={open} {...held} style={[styles.pin, { height: width / tileRatio(pin) }]}>
        <Image source={{ uri: img }} style={StyleSheet.absoluteFill} contentFit="cover" />
      </Pressable>
    );
  }
  const [from, to] = textPinColours(pin.profiles?.avatar_hue ?? 280);
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={text || `Post by ${name}`} onPress={open} style={[styles.pin, styles.textPin, { height: (width * 5) / 4 }]}>
      {/* The web's linear-gradient(150deg, …): top left to bottom right. */}
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={`pin-${pin.id}`} x1="0.25" y1="0" x2="0.75" y2="1">
            <Stop offset="0" stopColor={from} />
            <Stop offset="1" stopColor={to} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#pin-${pin.id})`} />
      </Svg>
      <Text style={styles.textPinWords} numberOfLines={5}>
        {text}
      </Text>
    </Pressable>
  );
}

/** The Shots view: three across, 9:16, the "Shot" badge and the counts. */
function ShotGrid({ shots, viewerId }: { shots: DiscoverShot[]; viewerId: string | null }) {
  const { width } = useWindowDimensions();
  const w = (width - 8 - 8) / 3;
  return (
    <View style={styles.shotGrid}>
      {shots.map((s) => (
        <Pressable
          key={s.id}
          accessibilityRole="link"
          accessibilityLabel={s.caption ? `Shot: ${s.caption}` : "Shot"}
          onPress={() => router.push({ pathname: "/shots", params: { start: s.id } })}
          {...holdShot(s)}
          style={[styles.shotPin, { width: w, height: (w * 16) / 9 }]}
        >
          {s.poster_url ? <Image source={{ uri: s.poster_url }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
          <View style={styles.shotBadge}>
            <Play size={9} color="#ffffff" fill="#ffffff" />
            <Text style={styles.shotBadgeText}>Shot</Text>
          </View>
          <Svg style={styles.statsFade} width="100%" height="100%" preserveAspectRatio="none" pointerEvents="none">
            <Defs>
              <LinearGradient id={`fade-${s.id}`} x1="0" y1="1" x2="0" y2="0">
                <Stop offset="0" stopColor="#000000" stopOpacity={0.7} />
                <Stop offset="1" stopColor="#000000" stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill={`url(#fade-${s.id})`} />
          </Svg>
          <View style={styles.stats} pointerEvents="none">
            {shotShows(s, viewerId).hypes && (
              <View style={styles.stat}>
                <HypeIcon size={12} color={palette.accent} fill={palette.accent} />
                <Text style={styles.statText}>{formatCount(s.hype_count ?? 0)}</Text>
              </View>
            )}
            <View style={styles.stat}>
              <CommentIcon size={12} color="#ffffff" />
              <Text style={styles.statText}>{formatCount(s.comment_count ?? 0)}</Text>
            </View>
          </View>
        </Pressable>
      ))}
    </View>
  );
}

/** The web's UserSuggestionCard: a 44 photo, the name and handle, Follow. */
function CreatorRow({ person, viewerId }: { person: DiscoverProfile; viewerId: string | null }) {
  const [following, setFollowing] = useState(false);
  const [pending, setPending] = useState(false);
  const name = person.display_name ?? person.username ?? "User";
  const open = () => person.username && router.push({ pathname: "/u/[username]", params: { username: person.username } });

  async function toggle() {
    if (pending || !viewerId) return;
    const prev = following;
    setPending(true);
    setFollowing(!prev);
    const result = await setFollow(supabase as never, prev ? "unfollow_user" : "follow_user", person.id);
    if ("error" in result) setFollowing(prev);
    setPending(false);
  }

  return (
    <View style={styles.creator}>
      <Pressable accessibilityRole="link" accessibilityLabel={`${name}'s profile`} onPress={open}>
        <Avatar name={name} hue={person.avatar_hue ?? 280} size={44} src={person.avatar_url} />
      </Pressable>
      <Pressable accessibilityRole="link" onPress={open} style={styles.flex}>
        <View style={styles.creatorName}>
          <Text style={styles.creatorText} numberOfLines={1}>
            {name}
          </Text>
          {person.is_verified && <VerifiedStar size={20} />}
        </View>
        <Text style={styles.creatorHandle} numberOfLines={1}>
          {person.username ? `@${person.username}` : ""}
        </Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        disabled={pending}
        onPress={() => void toggle()}
        style={[styles.follow, following ? styles.followOn : styles.followOff, pending && styles.dim]}
      >
        <Text style={[styles.followText, following ? styles.followTextOn : styles.followTextOff]}>{following ? "Following" : "Follow"}</Text>
      </Pressable>
    </View>
  );
}

/**
 * The web's DiscoverFilter list: a 236px card under the filter button, the
 * Browse group, a rule, then Topics; a radio on each row. Anywhere outside
 * it closes it.
 */
function FilterMenu({
  open,
  top,
  value,
  topics,
  onClose,
  onPick,
}: {
  open: boolean;
  top: number;
  value: string;
  topics: string[];
  onClose: () => void;
  onPick: (next: string) => void;
}) {
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable accessibilityLabel="Close the filter" style={StyleSheet.absoluteFill} onPress={onClose} />
      <Appear as="menu" style={[styles.menu, { top, transformOrigin: "top right" }]}>
        <View accessibilityRole="menu">
        <ScrollView style={styles.menuScroll} contentContainerStyle={styles.menuInner}>
          <Text style={styles.groupTitle}>Browse</Text>
          {BROWSE.map((b) => (
            <FilterRow key={b.id} label={b.id} icon={b.icon} on={value === b.id} onPress={() => onPick(b.id)} />
          ))}
          {topics.length > 0 && (
            <>
              <View style={styles.rule} />
              <Text style={styles.groupTitle}>Topics</Text>
              {topics.map((t) => (
                <FilterRow key={t} label={t} icon={TOPIC_ICONS[t] ?? "Hash"} on={value === t} onPress={() => onPick(t)} />
              ))}
            </>
          )}
        </ScrollView>
        </View>
      </Appear>
    </Modal>
  );
}

function FilterRow({ label, icon, on, onPress }: { label: string; icon: PhosphorIconName; on: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="menuitem" accessibilityState={{ checked: on }} onPress={onPress} style={[styles.row, on && styles.rowOn]}>
      <Glyph name={icon} weight={on ? "fill" : "regular"} size={18} color={on ? palette.foreground : palette.muted} />
      <Text style={[styles.rowLabel, on ? styles.rowLabelOn : styles.rowLabelOff]} numberOfLines={1}>
        {label}
      </Text>
      <View style={[styles.radio, { borderColor: on ? palette.accent : "rgba(255, 255, 255, 0.22)" }]}>
        {on && <View style={styles.radioDot} />}
      </View>
    </Pressable>
  );
}

/** The web's EmptyState, as Discover uses it. */
function Empty({ title, text, cta, onCta }: { title: string; text: string; cta?: string; onCta?: () => void }) {
  return (
    <View style={styles.empty}>
      <Compass size={40} color={palette.faint} />
      <Text style={base.title}>{title}</Text>
      <Text style={[base.body, styles.emptyText]}>{text}</Text>
      {cta && onCta ? (
        <Pressable accessibilityRole="button" onPress={onCta} style={styles.retry}>
          <Text style={styles.retryText}>{cta}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** The way into the People grid, at the top of the People chip (the web's PeopleGridLink). */
function PeopleGridLink() {
  return (
    <Pressable accessibilityRole="link" onPress={() => router.push("/people")} style={({ pressed }) => [styles.peopleLink, pressed && styles.peopleLinkPressed]}>
      <View style={styles.peopleLinkText}>
        <Text style={styles.peopleLinkTitle}>{PEOPLE_WORDS.title}</Text>
        <Text style={styles.peopleLinkSub}>{PEOPLE_WORDS.linkSub}</Text>
      </View>
      <ChevronRight size={18} color={palette.muted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  peopleLink: {
    marginHorizontal: 16,
    marginTop: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.09)",
    backgroundColor: palette.surface,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  peopleLinkPressed: { backgroundColor: palette.elevated },
  peopleLinkText: { flex: 1, minWidth: 0 },
  peopleLinkTitle: { color: palette.foreground, fontSize: 15, fontFamily: family.extrabold, letterSpacing: -0.2 },
  peopleLinkSub: { marginTop: 2, color: palette.muted, fontSize: 12, fontFamily: family.normal },
  pullBox: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, backgroundColor: "rgba(10, 10, 10, 0.96)", borderBottomWidth: 1, borderBottomColor: "rgba(42, 42, 42, 0.6)" },
  back: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  title: { flex: 1, paddingHorizontal: 4, color: palette.foreground, fontFamily: family.extrabold, fontSize: 17, letterSpacing: -0.425 },

  searchRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: "rgba(10, 10, 10, 0.96)" },
  searchPill: { flex: 1, height: 44, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, borderRadius: 16, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface },
  searchPressed: { opacity: 0.7 },
  searchHint: { color: palette.faint, fontFamily: family.normal, fontSize: type.sm },
  filterButton: { width: 44, height: 44, borderRadius: 16, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface, alignItems: "center", justifyContent: "center" },
  filterButtonOpen: { borderColor: "rgba(255, 255, 255, 0.25)" },
  filterDot: { position: "absolute", right: 5, top: 5, width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: palette.surface, backgroundColor: palette.accent },

  body: { paddingBottom: 24 },
  pt2: { paddingTop: 8 },
  section: { paddingTop: 20 },
  eyebrow: { paddingHorizontal: 16, color: palette.faint, fontFamily: family.bold, fontSize: 10, letterSpacing: 1 },
  sectionTitle: { paddingHorizontal: 16, paddingBottom: 10, color: palette.foreground, fontFamily: family.extrabold, fontSize: 17, letterSpacing: -0.425 },
  sectionTitleUnder: { paddingTop: 2 },
  sectionTitleAlone: { paddingTop: 4 },

  board: { flexDirection: "row", alignItems: "flex-start", gap: 4, paddingHorizontal: 4 },
  boardColumn: { flex: 1, minWidth: 0, gap: 4 },
  pin: { width: "100%", borderRadius: 10, overflow: "hidden", backgroundColor: palette.surface },
  textPin: { alignItems: "center", justifyContent: "center", padding: 12 },
  textPinWords: { color: "#ffffff", fontFamily: family.bold, fontSize: 13, lineHeight: 18, textAlign: "center" },
  shotPin: { width: "100%", borderRadius: 10, overflow: "hidden", backgroundColor: "#000000" },
  playMark: { position: "absolute", right: 6, top: 6, width: 24, height: 24, borderRadius: 12, backgroundColor: "rgba(0, 0, 0, 0.5)", alignItems: "center", justifyContent: "center" },

  shotGrid: { flexDirection: "row", flexWrap: "wrap", gap: 4, paddingHorizontal: 4 },
  shotBadge: { position: "absolute", right: 8, top: 8, flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, backgroundColor: "rgba(0, 0, 0, 0.5)", paddingHorizontal: 8, paddingVertical: 2 },
  shotBadgeText: { color: "#ffffff", fontFamily: family.bold, fontSize: 10 },
  statsFade: { position: "absolute", left: 0, right: 0, bottom: 0, height: 44 },
  stats: { position: "absolute", left: 0, right: 0, bottom: 0, flexDirection: "row", alignItems: "center", gap: 12, padding: 10, paddingTop: 24 },
  stat: { flexDirection: "row", alignItems: "center", gap: 4 },
  statText: { color: "#ffffff", fontFamily: family.semibold, fontSize: type.xs },

  creator: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  creatorName: { flexDirection: "row", alignItems: "center", gap: 4 },
  creatorText: { flexShrink: 1, color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm },
  creatorHandle: { color: palette.muted, fontFamily: family.normal, fontSize: type.xs },
  follow: { borderRadius: 12, paddingHorizontal: 16, paddingVertical: 6 },
  followOff: { backgroundColor: palette.accent },
  followOn: { borderWidth: 1, borderColor: palette.border },
  followText: { fontFamily: family.bold, fontSize: type.xs },
  followTextOff: { color: palette.accentInk },
  followTextOn: { color: palette.foreground },

  tagRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  tagMark: { width: 44, height: 44, borderRadius: 22, backgroundColor: palette.surface, alignItems: "center", justifyContent: "center" },
  tagHash: { color: palette.hashtag, fontFamily: family.bold, fontSize: 18 },
  tagName: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm },
  tagCount: { color: palette.muted, fontFamily: family.normal, fontSize: type.xs },

  menu: { position: "absolute", right: 16, width: 236, borderRadius: 20, borderWidth: 1, borderColor: palette.border, backgroundColor: "rgba(30, 30, 30, 0.95)", overflow: "hidden", shadowColor: "#000000", shadowOpacity: 0.55, shadowRadius: 24, shadowOffset: { width: 0, height: 16 }, elevation: 16 },
  menuScroll: { maxHeight: 480 },
  menuInner: { paddingHorizontal: 6, paddingVertical: 6 },
  groupTitle: { paddingHorizontal: 10, paddingBottom: 4, paddingTop: 10, color: palette.faint, fontFamily: family.semibold, fontSize: 11, letterSpacing: 0.275 },
  rule: { marginHorizontal: 10, marginVertical: 6, height: 1, backgroundColor: "rgba(42, 42, 42, 0.7)" },
  row: { height: 40, flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 12, paddingHorizontal: 10 },
  rowOn: { backgroundColor: "rgba(255, 255, 255, 0.06)" },
  rowLabel: { flex: 1, fontSize: 14 },
  rowLabelOn: { color: palette.foreground, fontFamily: family.medium },
  rowLabelOff: { color: "rgba(255, 255, 255, 0.8)", fontFamily: family.normal },
  radio: { width: 16, height: 16, borderRadius: 8, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: palette.accent },

  empty: { alignItems: "center", gap: 8, paddingHorizontal: 24, paddingVertical: 48 },
  emptyText: { textAlign: "center" },
  flex: { flex: 1, minWidth: 0 },
  dim: { opacity: 0.6 },
  gap: { marginTop: 10 },
  retry: { marginTop: 16, backgroundColor: palette.accent, borderRadius: radius.pill, paddingHorizontal: 22, minHeight: 44, minWidth: 120, alignItems: "center", justifyContent: "center" },
  retryText: { color: palette.accentInk, fontFamily: family.bold, fontSize: type.sm },
});
