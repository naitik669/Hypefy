import { useState } from "react";
import { Pressable, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { X } from "lucide-react-native";
import {
  NIGHT_COVER,
  NIGHT_COVERS,
  NIGHT_LINE,
  nightLabel,
  nightPhase,
  type NightPhase,
} from "@hypefy/core/since-last-night";
import { Avatar } from "@/avatar";
import { watchedOnThisPhone, type RingBubble } from "@/shows/ring";
import { palette } from "@/theme";

/**
 * "Since last night" on the phone: the web's SinceLastNight (his note 6).
 *
 * The same four states, worked out by the same function in core. What it
 * draws is a line pinned over the top of the feed while you are folded,
 * with the newest covers, the count, See and a close.
 *
 * Forced by the platform: the website takes the Shows row out of the page
 * and puts the line in its place, correcting the scroll so that what you
 * are reading does not move. A FlatList cannot have content removed from
 * above the viewport without jumping, so here the row stays in the list's
 * header — it has already scrolled off by then — and the line is drawn over
 * the list instead. Nothing moves either way; what differs is how.
 */
export function useNight(bubbles: RingBubble[]): {
  phase: NightPhase;
  fresh: RingBubble[];
  onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => void;
  close: () => void;
} {
  const [phase, setPhase] = useState<NightPhase>("open");
  const [closed, setClosed] = useState(false);
  const [at, setAt] = useState(0);
  const fresh = bubbles.filter((b) => !b.seen && !watchedOnThisPhone(b.latestId));

  function onScroll(e: NativeSyntheticEvent<NativeScrollEvent>) {
    const y = e.nativeEvent.contentOffset.y;
    const next = nightPhase({ y, down: y > at }, { closed, newCount: fresh.length });
    setAt(y);
    if (next !== phase) setPhase(next);
  }

  return { phase, fresh, onScroll, close: () => setClosed(true) };
}

/**
 * The line itself, over the top of the list.
 *
 * No inset of its own: Home keeps the navigator's header, so the list it
 * covers already begins below the status bar (tests/mobile-navigation).
 */
export function NightLine({
  fresh,
  onSee,
  onClose,
}: {
  fresh: RingBubble[];
  onSee: () => void;
  onClose: () => void;
}) {
  return (
    <View style={[styles.line, { height: NIGHT_LINE }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${nightLabel(fresh.length)}. Open them`}
        onPress={onSee}
        style={styles.press}
      >
        <View style={styles.covers}>
          {fresh.slice(0, NIGHT_COVERS).map((show, i) => (
            <View key={show.id} style={[styles.cover, i > 0 && styles.tucked]}>
              <Avatar name={show.name} hue={show.hue} src={show.avatar_url} size={NIGHT_COVER.height} radius={0} />
            </View>
          ))}
        </View>
        <Text numberOfLines={1} style={styles.words}>
          {nightLabel(fresh.length)}
        </Text>
        <View style={styles.see}>
          <Text style={styles.seeWords}>See</Text>
        </View>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={10} onPress={onClose}>
        <X size={16} strokeWidth={2.5} color={palette.faint} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  line: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 30,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    backgroundColor: palette.background,
  },
  press: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12 },
  covers: { flexDirection: "row" },
  cover: {
    width: NIGHT_COVER.width,
    height: NIGHT_COVER.height,
    overflow: "hidden",
    borderRadius: 10,
    borderWidth: 2,
    borderColor: palette.background,
  },
  tucked: { marginLeft: -8 },
  words: { flex: 1, color: palette.foreground, fontSize: 13, fontWeight: "600" },
  see: { borderRadius: 999, backgroundColor: palette.surface, paddingHorizontal: 12, paddingVertical: 4 },
  seeWords: { color: palette.foreground, fontSize: 12, fontWeight: "700" },
});
