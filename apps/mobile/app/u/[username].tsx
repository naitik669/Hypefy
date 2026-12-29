import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { ArrowLeft, Grid3x3, Lock, MoreHorizontal, Play, Repeat2, Zap } from "lucide-react-native";
import { formatCount } from "@hypefy/core/format";
import { EMPTY_BANNER, pronounLabel } from "@hypefy/core/profile";
import {
  followAction,
  followLabel,
  optimisticFollow,
  settleFollow,
  type FollowState,
} from "@hypefy/core/follow";
import { supabase } from "@/supabase";
import { signedIn } from "@/auth/who";
import { loadProfile, setFollow, type ProfileView } from "@/profile/load";
import { loadEntryShow } from "@/profile/card";
import { peekHold } from "@/feed/peek-hold";
import { firstMedia, loadUserPosts, type GridPost } from "@/profile/posts";
import { useGone } from "@/own/held";
import { startChat } from "@/messages/new-chat";
import {
  PROFILE_TABS,
  loadUserRehypes,
  loadUserShots,
  profileEmpty,
  type ProfileShot,
  type ProfileTab,
  type RehypeItem,
} from "@/profile/grids";
import { bannerPhoto } from "@/profile/banner";
import { Image as Photo } from "expo-image";
import { Avatar } from "@/avatar";
import { AvatarFrame } from "@/cosmetics/AvatarFrame";
import { DisplayName } from "@/cosmetics/DisplayName";
import { GetVerified } from "@/billing/entries";
import { VerifiedStar } from "@/glyphs";
import { Gradient } from "@/onboarding/motion";
import { ShowcaseRail } from "@/showcase/ShowcaseRail";
import { SafetyMenu } from "@/safety/SafetyMenu";
import { failedLoad, stillTheirs } from "@/ui/refresh-failure";
import { toast } from "@/ui/toast";
import { base, palette, type, family, radius } from "@/theme";
import { postThumbUrl } from "@hypefy/core/post-thumbs";

/**
 * Someone's profile — the first screen reached from a PERSON rather than
 * from a tab or a post.
 *
 * Which means the first navigation that carries a username, and the first
 * screen that can be somebody else's. Both show up in what it has to
 * handle: a profile that does not exist, a private one the viewer cannot
 * see into, and the viewer's own.
 *
 * `/u/[username]`, the same path the website uses, so a link shared from
 * the site and a tap in the feed land in the same place.
 *
 * What is shared rather than reimplemented: `isLocked` (a pending request
 * does not unlock anything), the follow state machine, `hueFromId`,
 * `pronounLabel`, and the grey a banner has with no photo.
 */
export default function ProfileScreen() {
  const { username } = useLocalSearchParams<{ username: string }>();
  // Keyed, so opening someone else starts from nothing: a failed load can
  // only ever keep the same person's profile.
  return <ProfileBody key={username} username={username} />;
}

/**
 * The profile itself, shared by this route and the Profile tab, which shows
 * your own with `inTab` (no back control: a tab is not somewhere you came
 * from) and `ownActions` in the seat Follow takes on someone else's — Edit
 * profile and Settings, as the web's /profile puts them there.
 */
export function ProfileBody({
  username,
  inTab = false,
  ownActions,
}: {
  username: string;
  inTab?: boolean;
  ownActions?: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const [view, setView] = useState<ProfileView | null>(null);
  const [posts, setPosts] = useState<GridPost[]>([]);
  const isGone = useGone();
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [state, setState] = useState<FollowState>("none");
  const [pending, setPending] = useState(false);
  const [followError, setFollowError] = useState<string | null>(null);
  const [viewerId, setViewerId] = useState<string | null>(null);
  /** The profile on screen and who it was read for (your follow, what is locked), or null. */
  const shown = useRef<{ viewerId: string | null } | null>(null);
  /** The live Show a tap on the photo opens (the web's entryShowId), or null. */
  const [entryShow, setEntryShow] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [messaging, setMessaging] = useState(false);
  const [messageError, setMessageError] = useState<string | null>(null);
  const [tab, setTab] = useState<ProfileTab>("Posts");
  const [shots, setShots] = useState<ProfileShot[] | null>(null);
  const [rehypes, setRehypes] = useState<RehypeItem[] | null>(null);
  const [tabError, setTabError] = useState<string | null>(null);

  const fetchAll = useCallback(async () => {
    let askedFor: string | null = null;
    try {
      // Throws when it could not be asked. Taken for "nobody", it drew your own
      // profile as a stranger's.
      const viewerId = signedIn(await supabase.auth.getUser())?.id ?? null;
      askedFor = viewerId;
      const found = await loadProfile(supabase as never, username, viewerId);
      if (!found) return { kind: "missing" as const };
      /*
       * The grid is only asked for when it can be shown. A locked account
       * would return nothing anyway — RLS refuses it — and asking makes
       * "private" and "empty" indistinguishable in the one place where
       * the difference is the whole point.
       */
      const grid = found.locked
        ? []
        : await loadUserPosts(supabase as never, found.profile.id);
      // Not fatal: a profile whose live Show could not be looked up still
      // opens, and its photo opens the card instead.
      const entryShow = await loadEntryShow(supabase as never, found.profile.id, found.locked).catch(() => null);
      return { kind: "ok" as const, view: found, posts: grid, viewerId, entryShow };
    } catch (e) {
      return {
        kind: "failed" as const,
        message: e instanceof Error ? e.message : "Could not load this profile.",
        askedFor,
      };
    }
  }, [username]);

  const apply = useCallback((result: Awaited<ReturnType<typeof fetchAll>>) => {
    if (result.kind === "missing") {
      setMissing(true);
      return;
    }
    if (result.kind === "failed") {
      const mine = stillTheirs(shown.current?.viewerId ?? null, result.askedFor);
      const failure = failedLoad({ hasData: shown.current !== null && mine, message: result.message });
      if (failure.show === "toast") {
        toast(failure.text, "error");
        return;
      }
      if (!mine) {
        // Read for another account: gone, not left behind the message.
        shown.current = null;
        setView(null);
      }
      setError(failure.message);
      return;
    }
    setError(null);
    shown.current = { viewerId: result.viewerId };
    setMissing(false);
    setView(result.view);
    setPosts(result.posts);
    setViewerId(result.viewerId);
    setEntryShow(result.entryShow);
    setState(result.view.state);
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

  // In the tab, coming back from Edit profile shows what was saved: the
  // tab stays mounted, so without this it would keep the old profile.
  const focusedOnce = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (!inTab) return;
      if (!focusedOnce.current) {
        focusedOnce.current = true;
        return;
      }
      void fetchAll().then(apply);
    }, [inTab, fetchAll, apply]),
  );

  const toggleFollow = useCallback(() => {
    if (pending || !view) return;
    const before = state;
    setPending(true);
    setFollowError(null);
    // Optimistic, and corrected from the RPC — a follow of a private
    // account comes back as "requested".
    setState(optimisticFollow(before));

    void (async () => {
      const result = await setFollow(
        supabase as never,
        followAction(before),
        view.profile.id,
      );
      if ("error" in result) {
        /*
         * Put back, and said. The web's note is the reason: a follow that
         * silently reverts is the one failure that quietly produces an
         * empty feed later.
         */
        setState(before);
        setFollowError(result.error);
      } else if (followAction(before) === "follow_user") {
        setState(settleFollow(result.raw));
      }
      setPending(false);
    })();
  }, [pending, view, state]);

  /*
   * Shots and Rehypes are read the first time their tab is opened, as the
   * web's grids mount only when chosen. A refusal is said in the tab.
   */
  const profileId = view?.profile.id ?? null;
  const locked = view?.locked ?? true;
  useEffect(() => {
    if (!profileId || locked) return;
    if (tab === "Shots" && shots === null) {
      loadUserShots(supabase as never, profileId).then(setShots, (e: unknown) =>
        setTabError(e instanceof Error ? e.message : "Could not load Shots."),
      );
    }
    if (tab === "Rehypes" && rehypes === null) {
      loadUserRehypes(supabase as never, profileId).then(setRehypes, (e: unknown) =>
        setTabError(e instanceof Error ? e.message : "Could not load rehypes."),
      );
    }
  }, [tab, profileId, locked, shots, rehypes]);

  /** MessageButton: get_or_create_dm, then the chat; a refusal shows in the button, as on the web. */
  const message = useCallback(async () => {
    if (messaging || !view) return;
    setMessaging(true);
    setMessageError(null);
    const result = await startChat(supabase as never, [view.profile.id], "");
    setMessaging(false);
    if (result.ok) {
      router.push({ pathname: "/messages/[id]", params: { id: result.id } });
      return;
    }
    setMessageError(result.message);
  }, [messaging, view]);

  if (missing) {
    return (
      <Shell insets={insets} back={!inTab} title="Profile">
        <View style={base.centre}>
          <Text style={base.title}>No such profile</Text>
          <Text style={[base.body, styles.gap]}>
            @{username} either does not exist or has not finished setting up.
          </Text>
        </View>
      </Shell>
    );
  }

  if (error) {
    return (
      <Shell insets={insets} back={!inTab} title="Profile">
        <View style={base.centre}>
          <Text style={base.title}>Could not load this profile</Text>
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
      </Shell>
    );
  }

  if (!view) {
    return (
      <Shell insets={insets} back={!inTab} title="Profile">
        <View style={base.centre}>
          <ActivityIndicator color={palette.accent} />
        </View>
      </Shell>
    );
  }

  const p = view.profile;
  const name = p.display_name || p.username || "Someone";
  const pronouns = pronounLabel(p.pronouns);
  const banner = bannerPhoto(p.banner_url, p.is_premium);
  const tags = p.profile_tags ?? [];
  const tiles: TileData[] =
    tab === "Posts"
      ? posts.filter((p) => !isGone("post", p.id)).map((post) => ({ key: post.id, kind: "post", post }))
      : tab === "Shots"
        ? (shots ?? []).map((shot) => ({ key: shot.id, kind: "shot", shot }))
        : (rehypes ?? []).map((item) => ({ key: `${item.kind}-${item.id}`, kind: "rehype", item }));
  // GRID: px-1.5 each side and two gap-1.5 between three columns.
  const tileWidth = (windowWidth - 6 * 2 - 6 * 2) / 3;
  const tabLoading = (tab === "Shots" && shots === null) || (tab === "Rehypes" && rehypes === null);
  const emptyCopy = profileEmpty(tab, view.isOwn, name, p.id);

  return (
    <Shell
      insets={insets}
      back={!inTab}
      bar={!inTab}
      title={p.username ? `@${p.username}` : "Profile"}
    >
      {!view.isOwn && viewerId && (
        <SafetyMenu
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          target={{ type: "profile", id: p.id, authorId: p.id, username: p.username }}
          viewerId={viewerId}
          // As on the web: once blocked, their profile is no place to be.
          onBlocked={() => router.replace("/home")}
        />
      )}
      <FlatList
        data={view.locked ? [] : tiles}
        keyExtractor={(t) => t.key}
        numColumns={3}
        columnWrapperStyle={styles.gridRow}
        renderItem={({ item }) => <Tile tile={item} name={name} width={tileWidth} />}
        ListHeaderComponent={
          <View>
            {/* The web's ProfileHeader. Banner: mx-2 mt-2, aspect 3/1,
                rounded-card (16) — a photo when there is one, else
                plain dark grey (EMPTY_BANNER, in styles.banner). On your
                own tab there is no bar above it, as on the web, so it starts
                below the status bar. expo-image, not Image, because a GIF
                banner has to animate and Android's Image does not. */}
            <View
              style={[
                styles.banner,
                { marginTop: inTab ? insets.top + 8 : 8 },
              ]}
            >
              {banner && (
                <Photo
                  source={{ uri: banner }}
                  style={StyleSheet.absoluteFill}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                  accessibilityElementsHidden
                />
              )}
            </View>

            <View style={styles.body}>
              {/* Avatar + stats: flex items-end gap-4. */}
              <View style={styles.topRow}>
                {/* 84, rounded-[26px], ring-4 ring-background drawn OUTSIDE
                    the photo (so the box is 92 and sits 4 out on every
                    side), -mt-11 up into the banner, with its shadow. */}
                {/* The web's ProfileAvatar: a tap watches their live Show if
                    they have one, otherwise opens the profile card; holding
                    always opens the card. */}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={entryShow ? `Watch ${name}'s Show` : `Open ${name}'s profile card`}
                  onPress={() => {
                    if (entryShow) router.push({ pathname: "/shows/[showId]", params: { showId: entryShow } });
                    else if (p.username) router.push({ pathname: "/card/[username]", params: { username: p.username } });
                  }}
                  onLongPress={() => {
                    if (p.username) router.push({ pathname: "/card/[username]", params: { username: p.username } });
                  }}
                  delayLongPress={LONG_PRESS_MS}
                  style={({ pressed }) => [styles.avatarSlot, pressed && styles.avatarPressed]}
                >
                  <AvatarFrame wearer={p} size={AVATAR}>
                    <View style={styles.avatarRing}>
                      <Avatar name={name} hue={view.hue} size={AVATAR} src={p.avatar_url} radius={26} />
                    </View>
                  </AvatarFrame>
                </Pressable>
                <View style={styles.stats}>
                  <Stat n={view.stats.posts} label="Posts" />
                  <Stat n={view.stats.followers} label="Followers" list={p.username ? { username: p.username, list: "followers" } : undefined} />
                  <Stat n={view.stats.following} label="Following" list={p.username ? { username: p.username, list: "following" } : undefined} />
                </View>
              </View>

              {/* Identity: mt-3, the name at text-base bold leading-tight. */}
              <View style={styles.nameRow}>
                <DisplayName name={name} profile={p} size={type.base} style={styles.name} />
                {p.is_verified && <VerifiedStar size={16} />}
                {view.isOwn && !p.is_verified && <GetVerified />}
              </View>
              {(p.username || pronouns) && (
                <Text style={styles.handle}>
                  {p.username ? `@${p.username}` : ""}
                  {p.username && pronouns ? <Text style={styles.dot}>{"  ·  "}</Text> : null}
                  {pronouns ?? ""}
                </Text>
              )}
              {p.bio ? <Text style={styles.bio}>{p.bio}</Text> : null}

              {tags.length > 0 && (
                <View style={styles.tags}>
                  {tags.map((t) => (
                    <View key={t} style={styles.tag}>
                      <Text style={styles.tagText}>{t}</Text>
                    </View>
                  ))}
                </View>
              )}

              {view.isOwn && ownActions ? <View style={styles.actions}>{ownActions}</View> : null}

              {!view.isOwn && viewerId && (
                <>
                  <View style={styles.actions}>
                    {/* FollowButton's default: h-10 flex-1 rounded-xl text-sm
                        bold; a raised chip (border white/14, bg-elevated)
                        until you follow, then hollow and grey. */}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={followLabel(state)}
                      accessibilityState={{ selected: state !== "none", busy: pending }}
                      disabled={pending}
                      onPress={toggleFollow}
                      style={({ pressed }) => [
                        styles.follow,
                        state !== "none" && styles.followOn,
                        pending && styles.followBusy,
                        pressed && styles.pressed,
                      ]}
                    >
                      <Text style={[styles.followText, state !== "none" && styles.followTextOn]}>
                        {followLabel(state)}
                      </Text>
                    </Pressable>
                    {/* MessageButton: opens (or makes) the DM. */}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Message"
                      disabled={messaging}
                      onPress={() => void message()}
                      style={({ pressed }) => [styles.message, messaging && styles.followBusy, pressed && styles.pressed]}
                    >
                      {messaging ? (
                        <ActivityIndicator size="small" color={palette.foreground} />
                      ) : (
                        <Text style={styles.messageText}>{messageError ?? "Message"}</Text>
                      )}
                    </Pressable>
                    {/* The web's third square opens its "Add to…" sheet; here
                        it opens report and block, which the web keeps in the
                        same sheet. Hype buddies from here is still web-only. */}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="More options"
                      onPress={() => setMenuOpen(true)}
                      style={({ pressed }) => [styles.more, pressed && styles.pressed]}
                    >
                      <MoreHorizontal size={18} color={palette.foreground} />
                    </Pressable>
                  </View>
                  {followError && <Text style={styles.followErrorText}>{followError}</Text>}
                </>
              )}

              {view.locked && (
                <View style={styles.locked}>
                  <View style={styles.lockedBadge}>
                    <Lock size={24} color={palette.muted} />
                  </View>
                  <Text style={styles.lockedTitle}>This account is private</Text>
                  <Text style={styles.lockedBody}>
                    {state === "requested"
                      ? "Your request is waiting to be accepted."
                      : `Follow ${name} to see their posts and Shots.`}
                  </Text>
                </View>
              )}

            </View>

            {/* Showcase boards, between the header and the tabs as on the
                web, and not on a private account you can't see. */}
            {!view.locked && <ShowcaseRail userId={p.id} isOwn={view.isOwn} />}

            {/* The tab row: mt-2, border-y, each tab flex-1 py-3 text-sm
                semibold with a 2px line beneath, lime under the one you
                are on. The web pins it while the grid scrolls; here it
                scrolls with the header. Studio, your own numbers, is still
                on the web only. */}
            {!view.locked && (
              <View style={styles.tabBar}>
                {PROFILE_TABS.map((t) => {
                  const on = tab === t;
                  const Icon = t === "Posts" ? Grid3x3 : t === "Shots" ? Zap : Repeat2;
                  return (
                    <Pressable
                      key={t}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: on }}
                      onPress={() => {
                        setTabError(null);
                        setTab(t);
                      }}
                      style={[styles.tabItem, on && styles.tabItemOn]}
                    >
                      <Icon size={16} color={on ? palette.foreground : palette.muted} />
                      <Text style={[styles.tabText, on && styles.tabTextOn]}>{t}</Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
            <View style={{ height: 12 }} />
          </View>
        }
        ListEmptyComponent={
          view.locked ? undefined : tabError ? (
            <View style={styles.empty}>
              <Text style={base.body}>{tabError}</Text>
            </View>
          ) : tabLoading ? (
            <View style={styles.empty}>
              <ActivityIndicator color={palette.muted} />
            </View>
          ) : (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>{emptyCopy.title}</Text>
              <Text style={styles.emptyText}>{emptyCopy.text}</Text>
              {view.isOwn && tab === "Posts" && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.push("/create/post")}
                  style={({ pressed }) => [styles.emptyCta, pressed && styles.emptyCtaPressed]}
                >
                  <Text style={styles.emptyCtaText}>Create a post</Text>
                </Pressable>
              )}
            </View>
          )
        }
        contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
      />
    </Shell>
  );
}

type TileData =
  | { key: string; kind: "post"; post: GridPost }
  | { key: string; kind: "shot"; shot: ProfileShot }
  | { key: string; kind: "rehype"; item: RehypeItem };

/**
 * One grid tile, as the web draws it. A post: square, its first photo (or
 * its words), the gallery count. A Shot: 3/4, its poster, the Play mark. A
 * rehype: square, the rehype mark top left and whose it is along the foot.
 * A post opens its page as the web's grid does: from the Posts tab with
 * `from=profile` (the rest of this profile below it), from Rehypes plainly.
 * A Shot opens the Shots tab at it. Holding any of them lifts it out.
 */
function Tile({ tile, name, width }: { tile: TileData; name: string; width: number }) {
  if (tile.kind === "post") {
    const cover = firstMedia(tile.post);
    const count = tile.post.image_urls?.length ?? 0;
    return (
      <Pressable
        accessibilityRole="link"
        onPress={() => router.push({ pathname: "/post/[id]", params: { id: tile.post.id, from: "profile" } })}
        {...peekHold({ kind: "post", id: tile.post.id, image: cover, ratio: tile.post.aspect_ratio, caption: tile.post.caption })}
        style={[styles.cell, { width }]}
      >
        <Cover uri={cover} caption={tile.post.caption} label={tile.post.caption ?? `Post by ${name}`} />
        {count > 1 && <CountBadge n={count} />}
      </Pressable>
    );
  }
  if (tile.kind === "shot") {
    return (
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={tile.shot.caption ?? `Shot by ${name}`}
        onPress={() => router.push({ pathname: "/shots", params: { start: tile.shot.id } })}
        {...peekHold({
          kind: "shot",
          id: tile.shot.id,
          image: tile.shot.poster_url,
          video: tile.shot.media_url,
          ratio: 9 / 16,
          caption: tile.shot.caption,
          ownerId: tile.shot.user_id,
        })}
        style={[styles.cell, styles.shotCell, { width }]}
      >
        <ShotStill poster={tile.shot.poster_url} />
        <PlayMark />
      </Pressable>
    );
  }
  const it = tile.item;
  const open = () =>
    it.kind === "post"
      ? router.push({ pathname: "/post/[id]", params: { id: it.id } })
      : router.push({ pathname: "/shots", params: { start: it.id } });
  const held =
    it.kind === "post"
      ? peekHold({ kind: "post", id: it.id, image: it.cover, ratio: it.ratio, caption: it.caption })
      : peekHold({ kind: "shot", id: it.id, image: it.poster, video: it.media, ratio: 9 / 16, caption: it.caption });
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={it.caption ?? (it.kind === "post" ? "Post" : "Shot")} onPress={open} {...held} style={[styles.cell, { width }]}>
      {it.kind === "post" ? (
        <Cover uri={it.cover} caption={it.caption} label={it.caption ?? "Post"} />
      ) : (
        <ShotStill poster={it.poster} />
      )}
      <View style={styles.rehypeMark}>
        <Repeat2 size={12} strokeWidth={2.6} color={palette.accent} />
      </View>
      {it.by ? (
        <View style={styles.madeBy} pointerEvents="none">
          <Gradient
            x2={0}
            y2={1}
            stops={[
              { offset: 0, color: "#000000", opacity: 0 },
              { offset: 1, color: "#000000", opacity: 0.75 },
            ]}
          />
          <Text style={styles.madeByText} numberOfLines={1}>
            @{it.by}
          </Text>
        </View>
      ) : null}
      {it.kind === "post" && it.count > 1 && <CountBadge n={it.count} />}
      {it.kind === "shot" && <PlayMark />}
    </Pressable>
  );
}

function Cover({ uri, caption, label }: { uri: string | null; caption: string | null; label: string }) {
  return uri ? (
    <Image source={{ uri: postThumbUrl(uri) }} style={styles.cellImage} resizeMode="cover" accessibilityLabel={label} />
  ) : (
    // A post with no picture shows its words, as the web's tile does
    // (bg-elevated p-2, 10px muted, four lines).
    <View style={styles.cellWords}>
      <Text style={styles.cellText} numberOfLines={4}>
        {caption}
      </Text>
    </View>
  );
}

/** ShotCover: the poster as a picture. With no poster the web asks the video for a frame; here it stays the tile's surface. */
function ShotStill({ poster }: { poster: string | null }) {
  return poster ? <Image source={{ uri: poster }} style={styles.cellImage} resizeMode="cover" /> : null;
}

function CountBadge({ n }: { n: number }) {
  return (
    <View style={styles.cellCount}>
      <Text style={styles.cellCountText}>{n}</Text>
    </View>
  );
}

/** <Play size={14} className="fill-white" /> at right-1.5 top-1.5. */
function PlayMark() {
  return (
    <View style={styles.play}>
      <Play size={14} color="#fff" fill="#fff" />
    </View>
  );
}

function Shell({
  insets,
  back,
  title,
  right,
  bar = true,
  children,
}: {
  insets: { top: number };
  /** A back control in the left seat; off in the Profile tab. */
  back: boolean;
  title: string;
  /** The bar's right seat; empty by default, to keep the title centred. */
  right?: React.ReactNode;
  /**
   * The web's profile has no bar at all: the banner is the top of the page.
   * Your own profile, in its tab, matches that. A profile you opened keeps
   * a thin bar with Back, because the web leans on the browser's back
   * button and the phone has no browser chrome to lean on.
   */
  bar?: boolean;
  children: React.ReactNode;
}) {
  if (!bar) return <View style={base.screen}>{children}</View>;
  return (
    <View style={base.screen}>
      <View style={[styles.bar, { paddingTop: insets.top + 8 }]}>
        {back ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            hitSlop={10}
            onPress={() => router.back()}
            style={styles.back}
          >
            <ArrowLeft size={22} color={palette.foreground} />
          </Pressable>
        ) : (
          <View style={styles.back} />
        )}
        <Text style={styles.barTitle} numberOfLines={1}>
          {title}
        </Text>
        {right ?? <View style={styles.back} />}
      </View>
      {children}
    </View>
  );
}

/**
 * FollowStats: flex-1 columns, the count at text-xl extrabold, the label xs
 * muted. Followers and Following open their lists, as the web's links do;
 * without a username there is nowhere to go, so they stay plain.
 */
function Stat({ n, label, list }: { n: number; label: string; list?: { username: string; list: "followers" | "following" } }) {
  const body = (
    <>
      <Text style={styles.statN}>{formatCount(n)}</Text>
      <Text style={styles.statL}>{label}</Text>
    </>
  );
  return list ? (
    <Pressable
      accessibilityRole="link"
      onPress={() => router.push({ pathname: "/follows/[username]/[list]", params: list })}
      style={({ pressed }) => [styles.stat, pressed && { opacity: 0.7 }]}
    >
      {body}
    </Pressable>
  ) : (
    <View style={styles.stat}>{body}</View>
  );
}

/** ProfileAvatar's hold before a press counts as a long press. */
const LONG_PRESS_MS = 450;

/** ProfileAvatar's size on the web. */
const AVATAR = 84;

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 8,
    paddingBottom: 8,
  },
  back: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  actions: { marginTop: 12, flexDirection: "row", gap: 8 },
  barTitle: {
    flex: 1,
    textAlign: "center",
    color: palette.foreground,
    fontFamily: family.bold,
    fontSize: type.base,
  },

  banner: { marginHorizontal: 8, aspectRatio: 3, borderRadius: 16, overflow: "hidden", backgroundColor: EMPTY_BANNER },
  body: { paddingHorizontal: 16, paddingBottom: 12 },

  topRow: { flexDirection: "row", alignItems: "flex-end", gap: 16 },
  // -mt-11 (44) up into the banner, the 4px ring taken back off the margins.
  // active:scale-[0.98]
  avatarPressed: { transform: [{ scale: 0.98 }] },
  avatarSlot: {
    marginTop: -44,
    width: AVATAR,
    height: AVATAR,
    borderRadius: 26,
    backgroundColor: palette.background,
    shadowColor: "#000",
    shadowOpacity: 0.45,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  avatarRing: {
    margin: -4,
    borderRadius: 30,
    borderWidth: 4,
    borderColor: palette.background,
    overflow: "hidden",
  },
  // flex flex-1 translate-y-2.5 pb-1.
  stats: { flex: 1, flexDirection: "row", paddingBottom: 4, transform: [{ translateY: 10 }] },
  stat: { flex: 1, alignItems: "center", gap: 2 },
  statN: { color: palette.foreground, fontFamily: family.extrabold, fontSize: type.xl, lineHeight: 22 },
  statL: { color: palette.muted, fontFamily: family.normal, fontSize: type.xs },

  nameRow: { marginTop: 12, flexDirection: "row", alignItems: "center", gap: 4 },
  name: {
    color: palette.foreground,
    fontFamily: family.bold,
    fontSize: type.base,
    flexShrink: 1,
  },
  handle: { marginTop: 2, color: palette.muted, fontFamily: family.normal, fontSize: type.sm },
  dot: { color: palette.faint },
  // mt-1.5 text-sm leading-snug.
  bio: {
    marginTop: 6,
    color: palette.foreground,
    fontFamily: family.normal,
    fontSize: type.sm,
    lineHeight: 19.25,
  },

  tags: { marginTop: 10, flexDirection: "row", flexWrap: "wrap", gap: 6 },
  // rounded-lg border border-border bg-surface px-2.5 py-1 text-xs font-medium.
  tag: {
    borderRadius: 8,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  tagText: { color: palette.foreground, fontFamily: family.medium, fontSize: type.xs },

  follow: {
    flex: 1,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
    backgroundColor: palette.elevated,
  },
  // Following is a state you are already in, so it is quieter than Follow —
  // the web's own reasoning, and its own test says so.
  followOn: {
    backgroundColor: "transparent",
    borderColor: palette.border,
  },
  followBusy: { opacity: 0.6 },
  pressed: { transform: [{ scale: 0.98 }] },
  followText: { color: palette.foreground, fontFamily: family.bold, fontSize: type.sm },
  followTextOn: { color: palette.muted },
  message: {
    flex: 1,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
  },
  messageText: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm },
  more: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
  },
  followErrorText: {
    marginTop: 8,
    color: palette.danger,
    fontFamily: family.normal,
    fontSize: type.xs,
  },

  locked: { marginTop: 40, alignItems: "center", gap: 8, paddingHorizontal: 8, paddingBottom: 24 },
  lockedBadge: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: palette.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  lockedTitle: { color: palette.foreground, fontFamily: family.bold, fontSize: type.sm },
  lockedBody: {
    color: palette.muted,
    fontFamily: family.normal,
    fontSize: type.xs,
    textAlign: "center",
  },

  gridNote: {
    marginTop: 14,
    color: palette.muted,
    fontFamily: family.normal,
    fontSize: type.tiny,
  },

  // GRID: three columns, gap-1.5 inside px-1.5, square tiles,
  // rounded-xl on bg-surface.
  gridRow: { gap: 6, paddingHorizontal: 6, marginBottom: 6 },
  // Its width is set from the window (a third of the row less the gaps),
  // not flex: 1, so a short last row keeps its tiles the size of the rest,
  // as a CSS grid does.
  cell: { aspectRatio: 1, borderRadius: 12, overflow: "hidden", backgroundColor: palette.surface },
  cellImage: { width: "100%", height: "100%" },
  cellWords: { flex: 1, padding: 8, backgroundColor: palette.elevated },
  // rounded-md bg-black/55 px-1.5 py-0.5 text-[9px] bold, top right.
  cellCount: {
    position: "absolute",
    right: 6,
    top: 6,
    borderRadius: 6,
    backgroundColor: "rgba(0,0,0,0.55)",
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  cellCountText: { color: "#fff", fontFamily: family.bold, fontSize: 9 },
  cellText: {
    color: palette.muted,
    fontFamily: family.normal,
    fontSize: type.tiny,
    lineHeight: 13.75,
  },

  empty: { paddingTop: 40, paddingHorizontal: 24, alignItems: "center" },
  emptyTitle: { color: palette.foreground, fontFamily: family.extrabold, fontSize: type.lg, textAlign: "center" },
  emptyText: {
    marginTop: 6,
    color: palette.muted,
    fontFamily: family.normal,
    fontSize: type.sm,
    textAlign: "center",
  },
  // The web's ctaClass: rounded-[14px] px-5 py-2.5 text-sm, active:scale-95; 44 tall to be easy to hit.
  emptyCta: { marginTop: 16, minHeight: 44, justifyContent: "center", borderRadius: 14, backgroundColor: palette.accent, paddingHorizontal: 20 },
  emptyCtaPressed: { transform: [{ scale: 0.95 }] },
  emptyCtaText: { color: palette.accentInk, fontFamily: family.extrabold, fontSize: type.sm },
  tabBar: {
    marginTop: 8,
    flexDirection: "row",
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: palette.border,
    backgroundColor: "rgba(10,10,10,0.96)",
  },
  tabItem: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 12,
    borderBottomWidth: 2,
    borderBottomColor: "transparent",
    marginBottom: -1,
  },
  tabItemOn: { borderBottomColor: palette.accent },
  tabText: { color: palette.muted, fontFamily: family.semibold, fontSize: type.sm },
  tabTextOn: { color: palette.foreground },
  // aspect-[3/4] rather than the post grid's square.
  shotCell: { aspectRatio: 3 / 4 },
  play: { position: "absolute", right: 6, top: 6 },
  // h-5 w-5 rounded-full bg-black/55 text-accent, top left.
  rehypeMark: {
    position: "absolute",
    left: 6,
    top: 6,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: "rgba(0,0,0,0.55)",
    alignItems: "center",
    justifyContent: "center",
  },
  // inset-x-0 bottom-0, a black/75 fade, px-1.5 pb-1 pt-4, 10px bold white.
  madeBy: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 6, paddingBottom: 4, paddingTop: 16 },
  madeByText: { color: "#fff", fontFamily: family.bold, fontSize: type.tiny },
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
