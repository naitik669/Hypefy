import { useEffect, useMemo, useState } from "react";
import { Animated, Easing, PanResponder, StyleSheet, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import { cardTilt, cycleDeck, type DiaryEntry } from "@hypefy/core/spotlight";
import { preview } from "@/music/preview";
import { family, palette } from "@/theme";
import { FriendPageCard, type Answering } from "@/spotlight/PageCard";
import { DECK, pose } from "@/spotlight/deck-pose";

/**
 * The spotlight deck (web DiaryStack): everyone's pages as a pile of cards,
 * the top one whole and usable where it lies, the next two fanned out
 * behind. Drag it sideways and it tips the way you drag while the card
 * behind comes forward in step; let go past the line and it flies off and
 * tucks in at the back, short of it and everything springs back.
 *
 * Different from the web, and why:
 *  - **No CD behind the card.** The web tucks the song's disc behind the
 *    top corner; here the top card's song plays by itself (the same claim
 *    the web's disc makes) and its line on the card says what it is.
 *  - **No arrow keys**: a phone has no keyboard to page with.
 */
export function Deck({
  list,
  fresh,
  reacted,
  hyped,
  onReacted,
  onHyped,
  width,
  cardH,
  onOpen,
}: {
  list: DiaryEntry[];
  fresh: ReadonlySet<string>;
  reacted: Record<string, string>;
  hyped: ReadonlySet<string>;
  onReacted: (userId: string, emoji: string | null) => void;
  onHyped: (userId: string, hyped: boolean) => void;
  /** The deck's width, the screen less its margins. */
  width: number;
  cardH: number;
  /** Open a page full-screen, by whose it is. */
  onOpen?: (userId: string) => void;
}) {
  // The deck is an order of ids over `list`, begun again whenever the set
  // of pages changes.
  const ids = list.map((e) => e.userId).join("|");
  const [deck, setDeck] = useState(() => list.map((e) => e.userId));
  const [deckFor, setDeckFor] = useState(ids);
  if (deckFor !== ids) {
    setDeckFor(ids);
    setDeck(list.map((e) => e.userId));
  }
  const byId = useMemo(() => new Map(list.map((e) => [e.userId, e])), [list]);
  const topId = deck[0];
  const top = byId.get(topId);

  // The top page's song plays by itself while it is on top (web DiaryDisc
  // autoPlay: claimPreview with loop and restart).
  const topTrack = top?.track ?? null;
  useEffect(() => {
    if (!topTrack) return;
    return preview.claim(topTrack, { loop: true, restart: true });
  }, [topId, topTrack]);

  const [dx] = useState(() => new Animated.Value(0));
  // Whether a thrown card is still in the air (read only by the gesture).
  const [flying, setFlying] = useState(false);
  const count = deck.length;
  const cardW = width - DECK.inset * 2;

  const pan = useMemo(
    () =>
      PanResponder.create({
        // Sideways only, and only once it is clearly a drag: a tap on a
        // button inside the card stays a tap, an upward drag scrolls.
        onMoveShouldSetPanResponderCapture: (_e, g) =>
          count > 1 && !flying && Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy) * 1.2,
        onPanResponderMove: (_e, g) => dx.setValue(g.dx),
        onPanResponderTerminationRequest: () => false,
        onPanResponderRelease: (_e, g) => {
          const fast = Math.abs(g.dx) > 30 && Math.abs(g.vx) > 0.6;
          if (Math.abs(g.dx) > DECK.throwPx || fast) {
            setFlying(true);
            void Haptics.selectionAsync();
            const dir = g.dx < 0 ? -1 : 1;
            Animated.timing(dx, {
              toValue: dir * width * 1.25,
              duration: DECK.throwMs,
              easing: Easing.bezier(0.3, 0.6, 0.35, 1),
              useNativeDriver: true,
            }).start(() => {
              // Off-screen: the card goes to the back and the drag is dropped.
              setDeck((d) => cycleDeck(d, 1));
              dx.setValue(0);
              setFlying(false);
            });
          } else {
            Animated.spring(dx, { toValue: 0, friction: 6, tension: 80, useNativeDriver: true }).start();
          }
        },
        onPanResponderTerminate: () => {
          Animated.spring(dx, { toValue: 0, friction: 7, useNativeDriver: true }).start();
        },
      }),
    [count, dx, flying, width],
  );

  if (!top) return null;
  const position = list.findIndex((e) => e.userId === topId);
  // How far forward the cards behind have come, 0 at rest and 1 once the
  // drag has gone FULL_PX either way.
  const progress = dx.interpolate({ inputRange: [-DECK.fullPx, 0, DECK.fullPx], outputRange: [1, 0, 1], extrapolate: "clamp" });
  const drawn = deck.slice(0, Math.min(DECK.visible, count));
  const lift = pose(drawn.length - 1, 0).y + 10;

  return (
    <View accessibilityLabel="Pages from your circle">
      <View style={{ height: cardH + lift }} {...pan.panHandlers}>
        {/* Back to front, so the top card is painted last. */}
        {[...drawn].reverse().map((id) => {
          const depth = deck.indexOf(id);
          const entry = byId.get(id)!;
          const lean = cardTilt(id);
          const rest = pose(depth, lean);
          const ahead = pose(Math.max(0, depth - 1), lean);
          const transform =
            depth === 0
              ? [
                  { translateX: dx },
                  { rotate: dx.interpolate({ inputRange: [-240, 240], outputRange: [`${rest.rot - 10}deg`, `${rest.rot + 10}deg`] }) },
                ]
              : [
                  { translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [rest.x, ahead.x] }) },
                  { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [rest.y, ahead.y] }) },
                  { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [rest.scale, ahead.scale] }) },
                  { rotate: progress.interpolate({ inputRange: [0, 1], outputRange: [`${rest.rot}deg`, `${ahead.rot}deg`] }) },
                ];
          return (
            <Animated.View
              key={id}
              pointerEvents={depth === 0 ? "box-none" : "none"}
              style={[styles.card, { left: DECK.inset, right: DECK.inset, zIndex: 30 - depth, transformOrigin: "50% 60%", transform }]}
            >
              <FriendPageCard
                entry={entry}
                fresh={fresh.has(id)}
                answering={answeringFor(id, reacted, hyped, onReacted, onHyped)}
                inert={depth !== 0}
                onOpen={onOpen ? () => onOpen(id) : undefined}
                shape="spotlight"
                height={cardH}
                width={cardW}
              />
            </Animated.View>
          );
        })}
      </View>
      {count > 1 && (
        <Text style={styles.count} accessibilityLiveRegion="polite">
          <Text style={styles.countOn}>{position + 1}</Text>/{list.length}
        </Text>
      )}
    </View>
  );
}

export function answeringFor(
  id: string,
  reacted: Record<string, string>,
  hyped: ReadonlySet<string>,
  onReacted: Answering["onReacted"],
  onHyped: Answering["onHyped"],
): Answering {
  return { mine: reacted[id] ?? null, hyped: hyped.has(id), onReacted, onHyped };
}

const styles = StyleSheet.create({
  card: { position: "absolute", top: 0 },
  count: { marginTop: 12, textAlign: "center", fontFamily: family.semibold, fontSize: 12, color: palette.muted, fontVariant: ["tabular-nums"] },
  countOn: { color: palette.foreground },
});
