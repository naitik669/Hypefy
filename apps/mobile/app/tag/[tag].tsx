import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { Check, Hash, Play, Plus } from "lucide-react-native";
import { TAG_PAGE_SIZE, type TagPost, type TagShot } from "@hypefy/core/tag-lookup";
import { soundCountLine } from "@hypefy/core/sound-lookup";
import { postThumbUrl } from "@hypefy/core/post-thumbs";
import { supabase } from "@/supabase";
import { followNotice, loadTagPage, toggleTagFollow, type TagView } from "@/tags/page";
import { SettingsHeader } from "@/settings/Header";
import { EmptyNote, NoticeStrip } from "@/settings/controls";
import { useNotice } from "@/settings/notice";
import { base, palette, family } from "@/theme";

/**
 * One hashtag: the web's /tag/[tag]. The "Tag" header, the 64 # tile with
 * the tag and its counts ("3 Shots · 12 posts"), Follow tag, then Shots,
 * Top and Recent (or Posts) as three-across grids, and "Showing the newest
 * 60 of each" when there are more.
 *
 * Forced by the platform, and so different here:
 *  - **No Share button.** The web shares /tag/<tag>, which sits behind the
 *    invite wall, and the phone never hands out a link that does
 *    (tests/relays-open).
 *  - **The follow answer is a strip at the foot**, not a toast.
 */

type Loaded = { kind: "page"; view: TagView } | { kind: "gone" } | { kind: "failed"; message: string };

export default function TagScreen() {
  const insets = useSafeAreaInsets();
  const { tag: raw } = useLocalSearchParams<{ tag: string }>();
  const [state, setState] = useState<Loaded | null>(null);
  const [following, setFollowing] = useState(false);
  const [pending, setPending] = useState(false);
  const [notice, say] = useNotice();

  const read = useCallback(async (): Promise<Loaded> => {
    try {
      const res = await supabase.auth.getUser();
      if (res.error) throw new Error(`auth: ${res.error.message}`);
      const user = res.data.user;
      if (!user) return { kind: "failed", message: "You are signed out." };
      const view = await loadTagPage(supabase as never, user.id, raw);
      return view ? { kind: "page", view } : { kind: "gone" };
    } catch (e) {
      return { kind: "failed", message: e instanceof Error ? e.message : "Could not load this tag." };
    }
  }, [raw]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const got = await read();
      if (cancelled) return;
      setState(got);
      if (got.kind === "page") setFollowing(got.view.following);
    })();
    return () => {
      cancelled = true;
    };
  }, [read]);

  const toggle = async (tag: string) => {
    if (pending) return;
    setPending(true);
    const was = following;
    setFollowing(!was);
    const now = await toggleTagFollow(supabase as never, tag);
    setPending(false);
    if (now === null) {
      setFollowing(was);
      say("Couldn't update that. Try again.", "error");
      return;
    }
    setFollowing(now);
    say(followNotice(tag, now), "success");
  };

  if (state === null) {
    return (
      <View style={base.screen}>
        <SettingsHeader title="Tag" />
        <View style={[base.screen, base.centre]}>
          <ActivityIndicator color={palette.accent} />
        </View>
      </View>
    );
  }
  if (state.kind !== "page") {
    return (
      <View style={base.screen}>
        <SettingsHeader title="Tag" />
        {state.kind === "gone" ? (
          <EmptyNote icon={Hash} title="That isn't a tag" text="A tag is letters, numbers and underscores." />
        ) : (
          <View style={[base.screen, base.centre]}>
            <Text style={base.title}>Could not load this tag</Text>
            <Text style={[base.body, styles.gap]}>{state.message}</Text>
          </View>
        )}
      </View>
    );
  }

  const { tag, shots, top, recent, shotCount, postCount } = state.view.page;
  const empty = shots.length === 0 && top.length === 0 && recent.length === 0;
  const counts = soundCountLine(shotCount, postCount);

  return (
    <View style={base.screen}>
      <SettingsHeader title="Tag" />
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 96 }}>
        <View style={styles.head}>
          <View style={styles.headRow}>
            <View style={styles.hashTile}>
              <Hash size={28} strokeWidth={2.4} color={palette.accent} />
            </View>
            <View style={styles.headWords}>
              <Text style={styles.title} numberOfLines={1} accessibilityRole="header">
                #{tag}
              </Text>
              <Text style={styles.counts}>{counts || "Nothing here yet"}</Text>
            </View>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: following }}
            onPress={() => void toggle(tag)}
            style={({ pressed }) => [styles.follow, following ? styles.followOn : styles.followOff, pressed && styles.pressed]}
          >
            {following ? (
              <Check size={16} strokeWidth={2.6} color={palette.foreground} />
            ) : (
              <Plus size={17} strokeWidth={2.6} color={palette.accentInk} />
            )}
            <Text style={[styles.followText, following ? styles.followTextOn : styles.followTextOff]}>
              {following ? "Following" : "Follow tag"}
            </Text>
          </Pressable>
        </View>

        <View style={styles.sections}>
          {empty && (
            <View>
              <EmptyNote icon={Hash} title={`Nothing under #${tag} yet`} text="Follow it and the first post to use it lands in your feed. Or be the first." />
              <Pressable accessibilityRole="link" onPress={() => router.push("/create/post")} style={styles.cta}>
                <Text style={styles.ctaText}>Write a post</Text>
              </Pressable>
            </View>
          )}
          {shots.length > 0 && (
            <View>
              <Heading>Shots</Heading>
              <Grid items={shots} render={(s) => <ShotTile key={s.id} shot={s} />} />
            </View>
          )}
          {top.length > 0 && (
            <View>
              <Heading>Top</Heading>
              <Grid items={top} render={(p) => <PostTile key={p.id} post={p} />} />
            </View>
          )}
          {recent.length > 0 && (
            <View>
              <Heading>{top.length > 0 ? "Recent" : "Posts"}</Heading>
              <Grid items={recent} render={(p) => <PostTile key={p.id} post={p} />} />
            </View>
          )}
          {(shotCount > TAG_PAGE_SIZE || postCount > TAG_PAGE_SIZE) && (
            <Text style={styles.capped}>Showing the newest {TAG_PAGE_SIZE} of each.</Text>
          )}
        </View>
      </ScrollView>
      <NoticeStrip text={notice} bottom={insets.bottom + 16} />
    </View>
  );
}

/** mb-2 px-4 text-xs bold uppercase tracking-widest text-faint. */
function Heading({ children }: { children: string }) {
  return <Text style={styles.heading}>{children.toUpperCase()}</Text>;
}

/** grid-cols-3 gap-1.5 px-1.5, rows of three so a short last row keeps the column width. */
function Grid<T>({ items, render }: { items: T[]; render: (item: T) => React.ReactNode }) {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += 3) rows.push(items.slice(i, i + 3));
  return (
    <View style={styles.grid}>
      {rows.map((row, i) => (
        <View key={i} style={styles.gridRow}>
          {row.map(render)}
          {Array.from({ length: 3 - row.length }).map((_, j) => (
            <View key={`f${j}`} style={styles.filler} />
          ))}
        </View>
      ))}
    </View>
  );
}

/** The web's ShotResultsGrid cell: 9:16, rounded-xl, Play top right, the caption on a scrim. */
function ShotTile({ shot }: { shot: TagShot }) {
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={shot.caption ? `Shot: ${shot.caption}` : "Shot"}
      onPress={() => router.push({ pathname: "/shots", params: { start: shot.id } })}
      style={styles.shotTile}
    >
      {shot.poster_url ? <Image source={{ uri: shot.poster_url }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
      <View style={styles.play}>
        <Play size={14} color="#ffffff" fill="#ffffff" />
      </View>
      {shot.caption ? (
        <>
          <Svg style={styles.scrim} width="100%" height="100%" preserveAspectRatio="none" pointerEvents="none">
            <Defs>
              <LinearGradient id={`tag-shot-${shot.id}`} x1="0" y1="1" x2="0" y2="0">
                <Stop offset="0" stopColor="#000000" stopOpacity={0.75} />
                <Stop offset="1" stopColor="#000000" stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill={`url(#tag-shot-${shot.id})`} />
          </Svg>
          <Text style={styles.shotCaption} numberOfLines={2}>
            {shot.caption}
          </Text>
        </>
      ) : null}
    </Pressable>
  );
}

/** The web's PostTileGrid cell: square, rounded-xl, the first photo or the words. */
function PostTile({ post }: { post: TagPost }) {
  const image = post.image_urls?.[0] ?? post.image_url;
  const words = post.caption ?? post.body ?? "";
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={words ? `Post: ${words}` : "Post"}
      onPress={() => router.push({ pathname: "/post/[id]", params: { id: post.id } })}
      style={styles.postTile}
    >
      {image ? (
        <Image source={{ uri: postThumbUrl(image) }} style={StyleSheet.absoluteFill} contentFit="cover" />
      ) : (
        <View style={styles.words}>
          <Text style={styles.wordsText} numberOfLines={5}>
            {words}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  gap: { marginTop: 8, textAlign: "center", paddingHorizontal: 24 },
  // flex-col gap-4 px-4 pt-4; the row gap-4; h-16 w-16 rounded-2xl bg-surface.
  head: { gap: 16, paddingHorizontal: 16, paddingTop: 16 },
  headRow: { flexDirection: "row", alignItems: "center", gap: 16 },
  hashTile: { width: 64, height: 64, borderRadius: 16, backgroundColor: palette.surface, alignItems: "center", justifyContent: "center" },
  headWords: { flex: 1, minWidth: 0 },
  title: { color: palette.foreground, fontFamily: family.extrabold, fontSize: 20, letterSpacing: -0.5 },
  counts: { marginTop: 4, color: palette.faint, fontFamily: family.semibold, fontSize: 12 },
  // h-11 flex-1 rounded-2xl gap-2 text-sm extrabold; on: border text-foreground, off: bg-accent text-accent-ink.
  follow: { height: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 16 },
  followOn: { borderWidth: 1, borderColor: palette.border },
  followOff: { backgroundColor: palette.accent },
  pressed: { transform: [{ scale: 0.99 }] },
  followText: { fontFamily: family.extrabold, fontSize: 14 },
  followTextOn: { color: palette.foreground },
  followTextOff: { color: palette.accentInk },
  // flex-col gap-6 pt-6
  sections: { gap: 24, paddingTop: 24 },
  heading: { marginBottom: 8, paddingHorizontal: 16, color: palette.faint, fontFamily: family.bold, fontSize: 12, letterSpacing: 1.2 },
  cta: { alignSelf: "center", marginTop: -16, height: 40, justifyContent: "center", borderRadius: 999, backgroundColor: palette.accent, paddingHorizontal: 20 },
  ctaText: { color: palette.accentInk, fontFamily: family.bold, fontSize: 14 },
  grid: { gap: 6, paddingHorizontal: 6 },
  gridRow: { flexDirection: "row", gap: 6 },
  filler: { flex: 1 },
  shotTile: { flex: 1, aspectRatio: 9 / 16, borderRadius: 12, overflow: "hidden", backgroundColor: palette.surface },
  play: { position: "absolute", right: 6, top: 6 },
  scrim: { position: "absolute", left: 0, right: 0, bottom: 0, height: 44 },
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
  postTile: { flex: 1, aspectRatio: 1, borderRadius: 12, overflow: "hidden", backgroundColor: palette.surface },
  // flex items-center p-2 text-[11px] leading-snug text-muted, five lines.
  words: { flex: 1, justifyContent: "center", padding: 8 },
  wordsText: { color: palette.muted, fontFamily: family.normal, fontSize: 11, lineHeight: 15 },
  capped: { paddingHorizontal: 32, textAlign: "center", color: palette.faint, fontFamily: family.normal, fontSize: 12 },
});
