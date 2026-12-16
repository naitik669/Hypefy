import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import type { User } from "@supabase/supabase-js";
import { tolerate } from "@hypefy/core/query";
import { startIndex } from "@hypefy/core/showcase-board";
import { supabase } from "@/supabase";
import { base, family, palette, radius, type } from "@/theme";
import { loadBoard, type PlayedBoard } from "@/showcase/boards";
import { OneShow } from "../../shows/[showId]";

/**
 * Playing a Showcase board: the web's /showcase/[showcaseId], through the
 * same Show screen as a Show (OneShow), as the web reuses its ShowViewer.
 * Starts at the item the grid page sent you to (`?at=`, core startIndex),
 * or the first, and leaves after the last.
 *
 * A missing board and one you may not see are the same answer, as on the
 * web, where RLS makes them one.
 *
 * Not ported yet: the strip of every item that a hold opens on the web.
 */
export default function ShowcaseScreen() {
  const { showcaseId, at } = useLocalSearchParams<{ showcaseId: string; at?: string }>();
  const [board, setBoard] = useState<PlayedBoard | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    let dropped = false;
    void (async () => {
      try {
        const [who, found] = await Promise.all([supabase.auth.getUser(), loadBoard(supabase as never, String(showcaseId))]);
        if (dropped) return;
        setViewerId(tolerate<{ user: User | null }>(who, "who is signed in")?.user?.id ?? null);
        // An empty board has nothing to play: it opens as its grid, which
        // says so, as the web's player redirects.
        if (found && found.items.length === 0) {
          router.replace(`/showcase/${found.id}/grid`);
          return;
        }
        setBoard(found);
        if (found) setIdx(startIndex(at, found.items.length));
      } catch (e) {
        if (!dropped) setError(e instanceof Error ? e.message : "That didn't load.");
      }
    })();
    return () => {
      dropped = true;
    };
  }, [showcaseId, at]);

  const close = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace("/home");
  }, []);

  if (error || board === null) {
    const title = error ? "That didn't load" : "This board isn't here";
    const body = error ?? "It was deleted, or it's private.";
    return (
      <View style={[base.screen, base.centre]}>
        <Text style={base.title}>{title}</Text>
        <Text style={[base.body, styles.gapText]}>{body}</Text>
        <Pressable accessibilityRole="button" style={styles.cta} onPress={close}>
          <Text style={styles.ctaText}>Go back</Text>
        </Pressable>
      </View>
    );
  }
  if (board === undefined) {
    return (
      <View style={[styles.full, base.centre]}>
        <ActivityIndicator color={palette.accent} />
      </View>
    );
  }

  const show = board.items[idx];
  return (
    <OneShow
      key={show.id}
      show={show}
      idx={idx}
      total={board.items.length}
      viewerId={viewerId}
      onNext={() => (idx < board.items.length - 1 ? setIdx(idx + 1) : close())}
      onPrev={() => idx > 0 && setIdx(idx - 1)}
      onClose={close}
      onBlocked={close}
      board={{ id: board.id, title: board.title, reactable: board.reactable[idx] ?? false }}
    />
  );
}

const styles = StyleSheet.create({
  full: { flex: 1, backgroundColor: "#000" },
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
