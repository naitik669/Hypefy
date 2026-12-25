import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Image, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { postThumbUrl } from "@hypefy/core/post-thumbs";
import { supabase } from "@/supabase";
import { signedIn } from "@/auth/who";
import { useGone } from "@/own/held";
import { FeedCard } from "@/feed/FeedCard";
import { isRenderable } from "@/feed/post-view";
import type { FeedPost } from "@/feed/load";
import { AUTHOR_RUN, loadPostPage, pingView, thumbCover, type PostPage, type Thumb } from "@/post/page";
import { SettingsHeader } from "@/settings/Header";
import { base, palette, family } from "@/theme";

/**
 * One post: the web's /p/[postId], top to bottom. The "Post" header with
 * back, the post's own feed card, then either the rest of the author's
 * posts as cards (opened from their profile grid, `from=profile`) with
 * "See all of @name's posts" when the run is full, or the "More from
 * @name" and "More like this" thumbnail grids (opened any other way).
 *
 * Where this differs from the web, and why:
 *  - **No ?comment= or ?slide=.** The phone's card has no comments sheet to
 *    open on a comment, nor a way to start the gallery at a photo; the
 *    comments open as their own screen from the card, as in the feed.
 *  - **No Join banner**: the phone is signed in to get here at all.
 *  - **A post that is gone** says so on the page; the web answers 404.
 */

type Loaded = { kind: "page"; page: PostPage; viewerId: string } | { kind: "gone" } | { kind: "failed"; message: string };

export default function PostScreen() {
  const insets = useSafeAreaInsets();
  const { id, from } = useLocalSearchParams<{ id: string; from?: string }>();
  const fromProfile = from === "profile";
  const [state, setState] = useState<Loaded | null>(null);
  const [dropped, setDropped] = useState<Set<string>>(new Set());

  const read = useCallback(async (): Promise<Loaded> => {
    try {
      const user = signedIn(await supabase.auth.getUser());
      if (!user) return { kind: "failed", message: "You are signed out." };
      const page = await loadPostPage(supabase as never, user.id, id, fromProfile);
      return page ? { kind: "page", page, viewerId: user.id } : { kind: "gone" };
    } catch (e) {
      return { kind: "failed", message: e instanceof Error ? e.message : "Could not load this post." };
    }
  }, [id, fromProfile]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const got = await read();
      if (!cancelled) setState(got);
    })();
    return () => {
      cancelled = true;
    };
  }, [read]);

  // The web's ViewPing: one view per open, never in the way of the page.
  useEffect(() => {
    pingView(supabase as never, id).catch((e: unknown) => console.warn("[post] view not counted", e));
  }, [id]);

  return (
    <View style={base.screen}>
      <SettingsHeader title="Post" />
      {state === null ? (
        <View style={[base.screen, base.centre]}>
          <ActivityIndicator color={palette.accent} />
        </View>
      ) : state.kind === "gone" ? (
        <View style={[base.screen, base.centre]}>
          <Text style={base.title}>This post isn&apos;t here</Text>
          <Text style={[base.body, styles.gap]}>It was deleted, or you can&apos;t see it.</Text>
        </View>
      ) : state.kind === "failed" ? (
        <View style={[base.screen, base.centre]}>
          <Text style={base.title}>Could not load this post</Text>
          <Text style={[base.body, styles.gap]}>{state.message}</Text>
        </View>
      ) : (
        <Page
          page={state.page}
          viewerId={state.viewerId}
          fromProfile={fromProfile}
          dropped={dropped}
          onBlocked={(userId) => setDropped((prev) => new Set(prev).add(userId))}
          bottom={insets.bottom}
        />
      )}
    </View>
  );
}

function Page({
  page,
  viewerId,
  fromProfile,
  dropped,
  onBlocked,
  bottom,
}: {
  page: PostPage;
  viewerId: string;
  fromProfile: boolean;
  dropped: Set<string>;
  onBlocked: (userId: string) => void;
  bottom: number;
}) {
  const isGone = useGone();
  const cards: FeedPost[] = [page.post, ...page.authorFeed].filter(
    (p) => isRenderable(p) && !dropped.has(p.user_id) && !isGone("post", p.id),
  );
  const username = page.post.profiles?.username ?? null;
  return (
    <FlatList
      data={cards}
      keyExtractor={(p) => p.id}
      renderItem={({ item }) => (
        <FeedCard
          post={item}
          hyped={page.hyped.has(item.id)}
          saved={page.saved.has(item.id)}
          rehyped={page.rehyped.has(item.id)}
          following={page.following}
          viewerId={viewerId}
          onBlocked={onBlocked}
        />
      )}
      contentContainerStyle={{ paddingBottom: bottom + 24 }}
      ListFooterComponent={
        <>
          {/* The run is capped, so there is a way onward from the bottom of it. */}
          {fromProfile && page.authorFeed.length === AUTHOR_RUN && username && (
            <View style={styles.onward}>
              <Pressable
                accessibilityRole="link"
                onPress={() => router.push({ pathname: "/u/[username]", params: { username } })}
                style={({ pressed }) => [styles.onwardButton, pressed && styles.onwardPressed]}
              >
                <Text style={styles.onwardText}>See all of @{username}&apos;s posts</Text>
              </Pressable>
            </View>
          )}
          {page.moreFrom.length > 0 && (
            <ThumbSection title={username ? `More from @${username}` : "More from this person"} items={page.moreFrom} />
          )}
          {page.moreLike.length > 0 && <ThumbSection title="More like this" items={page.moreLike} />}
        </>
      }
    />
  );
}

/** The web's ThumbSection: mt-2, border-t border/60, pt-3; a 3-across grid, gap-1.5 inside px-1.5. */
function ThumbSection({ title, items }: { title: string; items: Thumb[] }) {
  const { width } = useWindowDimensions();
  const tile = (width - 6 * 2 - 6 * 2) / 3;
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle} accessibilityRole="header">
        {title}
      </Text>
      <View style={styles.grid}>
        {items.map((p) => {
          const c = thumbCover(p);
          return (
            <Pressable
              key={p.id}
              accessibilityRole="link"
              accessibilityLabel={p.caption ?? "Post"}
              onPress={() => router.push({ pathname: "/post/[id]", params: { id: p.id } })}
              style={[styles.tile, { width: tile, height: tile }]}
            >
              {c ? (
                <Image source={{ uri: postThumbUrl(c) }} style={styles.tileImage} resizeMode="cover" />
              ) : (
                <View style={styles.tileWords}>
                  <Text style={styles.tileText} numberOfLines={3}>
                    {p.caption ?? ""}
                  </Text>
                </View>
              )}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { marginTop: 8, textAlign: "center", paddingHorizontal: 24 },
  // px-4 py-6, centred; h-11 rounded-pill border bg-surface px-5, text-sm bold.
  onward: { paddingHorizontal: 16, paddingVertical: 24, alignItems: "center" },
  onwardButton: {
    height: 44,
    justifyContent: "center",
    borderRadius: 999,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingHorizontal: 20,
  },
  onwardPressed: { backgroundColor: palette.elevated },
  onwardText: { color: palette.foreground, fontFamily: family.bold, fontSize: 14 },
  section: { marginTop: 8, borderTopWidth: 1, borderTopColor: "rgba(42, 42, 42, 0.6)", paddingTop: 12 },
  sectionTitle: {
    paddingHorizontal: 16,
    paddingBottom: 8,
    color: palette.foreground,
    fontFamily: family.bold,
    fontSize: 14,
    letterSpacing: -0.35,
  },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 6, paddingHorizontal: 6, paddingBottom: 8 },
  tile: { borderRadius: 12, overflow: "hidden", backgroundColor: palette.surface },
  tileImage: { width: "100%", height: "100%" },
  // flex items-end p-2; line-clamp-3 text-[10px] text-muted.
  tileWords: { flex: 1, justifyContent: "flex-end", padding: 8 },
  tileText: { color: palette.muted, fontFamily: family.normal, fontSize: 10 },
});
