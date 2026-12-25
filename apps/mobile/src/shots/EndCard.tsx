import { useEffect, useState } from "react";
import { ActivityIndicator, Animated, Easing, Image, Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { Check, Compass, Plus, RefreshCw, RotateCcw, Video } from "lucide-react-native";
import { sampled } from "@/ui/keyframes";
import { Paint } from "@/ui/Paint";
import { family, palette, type } from "@/theme";

/**
 * Where the reel runs out: the web's ShotsEndCard, as a slide of its own.
 * "caught-up" sits between the new Shots and the ones watched before, "end"
 * after the last one.
 *
 * Forced by the platform:
 *  - the top band is taller by the status bar, which the browser keeps out
 *    of the page and a phone app draws under;
 *  - the web also looks for new Shots when you pull up on the end card. An
 *    Android list does not move past its end, so here it is the button.
 */

export type NewCheck = "idle" | "checking" | "none";

const makeShot = () => router.push({ pathname: "/create", params: { mode: "shot" } });

export function EndCard({
  variant,
  thin,
  total,
  check,
  height,
  topInset,
  newCount,
  watchedCount,
  abovePoster,
  belowPoster,
  onAgain,
  onCheck,
  onContinue,
}: {
  variant: "caught-up" | "end";
  thin: boolean;
  total: number;
  check: NewCheck;
  height: number;
  topInset: number;
  newCount: number;
  watchedCount: number;
  abovePoster: string | null;
  belowPoster: string | null;
  onAgain: () => void;
  onCheck: () => void;
  onContinue: () => void;
}) {
  const caught = variant === "caught-up";
  const bare = !caught && total < 5;
  const words = caught
    ? `${newCount === 0 ? "No new Shots since you last looked." : newCount === 1 ? "That new Shot watched." : `All ${newCount} new Shots watched.`}${
        watchedCount > 0 ? ` Below ${watchedCount === 1 ? "is 1 Shot" : `are ${watchedCount} Shots`} from before.` : ""
      }`
    : `All ${total} on Hypefy.${thin ? " The reel is short — add one of yours." : " Start it over below, or check for new ones."}`;

  return (
    <View style={[styles.card, { height }]}>
      <View style={[styles.band, styles.above, { height: 150 + topInset }]}>
        {abovePoster ? (
          <Image source={{ uri: abovePoster }} style={StyleSheet.absoluteFill} resizeMode="cover" alt="" />
        ) : (
          <Paint css="linear-gradient(0deg, rgba(255,255,255,0.04), rgba(255,255,255,0.14))" />
        )}
        <Paint css="linear-gradient(0deg, rgba(0,0,0,1) 0%, rgba(0,0,0,0.35) 50%, rgba(0,0,0,0) 100%)" />
        <Text style={[styles.label, { top: 12 + topInset }]}>
          {caught ? (newCount === 0 ? "NOTHING NEW" : "LAST NEW SHOT") : "THE LAST SHOT"}
        </Text>
      </View>

      <View style={styles.middle}>
        <View style={styles.rule}>
          <View style={styles.line} />
          <View style={styles.tick}>
            <Check size={18} strokeWidth={3.2} color={palette.accentInk} />
          </View>
          <View style={styles.line} />
        </View>
        <Text accessibilityRole="header" style={styles.title}>
          {caught ? "You’re all caught up" : total === 1 ? "That’s the only Shot" : "That’s every Shot"}
        </Text>
        <Text style={styles.words}>{words}</Text>
        <View style={styles.actions}>
          <Pressable
            accessibilityRole="link"
            onPress={makeShot}
            style={({ pressed }) => [styles.pill, bare ? styles.pillLit : styles.pillDim, pressed && styles.pressed]}
          >
            <Plus size={16} strokeWidth={2.6} color={bare ? palette.accentInk : "#ffffff"} />
            <Text style={[styles.pillText, bare && { color: palette.accentInk }]}>Make a Shot</Text>
          </Pressable>
          {!caught && (
            <Pressable accessibilityRole="link" onPress={() => router.push("/discover")} style={styles.pill}>
              <Compass size={16} color="rgba(255,255,255,0.7)" />
              <Text style={[styles.pillText, { color: "rgba(255,255,255,0.7)" }]}>Find people</Text>
            </Pressable>
          )}
        </View>
        {!caught && (
          <Pressable accessibilityRole="button" disabled={check === "checking"} onPress={onCheck} style={styles.check}>
            {check === "checking" ? (
              <ActivityIndicator size={13} color="rgba(255,255,255,0.55)" />
            ) : (
              <RefreshCw size={13} color="rgba(255,255,255,0.55)" />
            )}
            <Text style={styles.checkText}>
              {check === "none" ? "Nothing new yet" : check === "checking" ? "Checking" : "Check for new Shots"}
            </Text>
          </Pressable>
        )}
      </View>

      {/* The Shot that comes next, so a tap on it is the swipe onto it. */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={caught ? "Keep watching Shots you have seen before" : "Watch the reel again from the top"}
        onPress={caught ? onContinue : onAgain}
        style={[styles.band, styles.below]}
      >
        {belowPoster ? (
          <Image source={{ uri: belowPoster }} style={StyleSheet.absoluteFill} resizeMode="cover" alt="" />
        ) : (
          <Paint css="linear-gradient(180deg, rgba(255,255,255,0.14), rgba(255,255,255,0.04))" />
        )}
        <Paint css="linear-gradient(180deg, rgba(0,0,0,1) 0%, rgba(0,0,0,0.35) 50%, rgba(0,0,0,0) 100%)" />
        <View style={styles.next}>
          {!caught && <RotateCcw size={13} strokeWidth={2.4} color="rgba(255,255,255,0.75)" />}
          <Text style={styles.nextText}>{caught ? "Swipe up · watched before" : "Watch again · from the top"}</Text>
        </View>
      </Pressable>
    </View>
  );
}

/** The web's EmptyState as its Shots page fills it in. */
export function EmptyReel() {
  return (
    <View style={styles.empty}>
      <View style={styles.chip}>
        <Video size={28} color={palette.muted} />
      </View>
      <Text accessibilityRole="header" style={styles.emptyTitle}>
        The reel is empty
      </Text>
      <Text style={styles.emptyText}>Short videos, big energy. Fire the first Shot.</Text>
      <Pressable accessibilityRole="link" onPress={makeShot} style={({ pressed }) => [styles.cta, pressed && styles.ctaPressed]}>
        <Text style={styles.ctaText}>Add Shot</Text>
      </Pressable>
    </View>
  );
}

/** watched-pill in globals.css: in, held, and gone by 3.4 seconds. */
export const PILL = { ms: 3400, opacity: [[0, 0], [0.08, 1], [0.72, 1], [1, 0]], y: [[0, -6], [0.08, 0], [0.72, 0], [1, -6]] } as const;
const EASE = Easing.bezier(0.25, 0.1, 0.25, 1);

/** "You have seen this one", on the first Shot past the caught-up card. Drawn only while that Shot is on screen. */
export function WatchedPill({ top }: { top: number }) {
  const [at] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const run = Animated.timing(at, { toValue: 1, duration: PILL.ms, easing: Easing.linear, useNativeDriver: true });
    run.start();
    return () => run.stop();
  }, [at]);
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.pillRow,
        { top, opacity: at.interpolate(sampled(PILL.opacity, EASE)), transform: [{ translateY: at.interpolate(sampled(PILL.y, EASE)) }] },
      ]}
    >
      <View style={styles.watched}>
        <View style={styles.watchedTick}>
          <Check size={12} strokeWidth={3.4} color={palette.accentInk} />
        </View>
        <Text style={styles.watchedText}>Watched before</Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: { width: "100%", backgroundColor: "#000000" },
  // mx-3.5 h-[150px]
  band: { marginHorizontal: 14, overflow: "hidden" },
  above: { borderBottomLeftRadius: 18, borderBottomRightRadius: 18 },
  below: { height: 150, marginBottom: 10, borderTopLeftRadius: 18, borderTopRightRadius: 18 },
  // left-3.5 top-3 text-[11px] font-extrabold tracking-wider text-white/70
  label: { position: "absolute", left: 14, color: "rgba(255,255,255,0.7)", fontFamily: family.extrabold, fontSize: 11, letterSpacing: 0.55 },
  middle: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 36 },
  rule: { width: "100%", flexDirection: "row", alignItems: "center", gap: 12 },
  line: { flex: 1, height: 1, backgroundColor: "rgba(255,255,255,0.2)" },
  tick: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: palette.accent },
  title: { marginTop: 18, textAlign: "center", color: "#ffffff", fontFamily: family.extrabold, fontSize: 24, lineHeight: 32, letterSpacing: -0.6 },
  words: { marginTop: 8, maxWidth: 260, textAlign: "center", color: "rgba(255,255,255,0.6)", fontFamily: family.normal, fontSize: type.sm, lineHeight: 23 },
  actions: { marginTop: 20, flexDirection: "row", alignItems: "center", gap: 8 },
  pill: { height: 44, flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 999, paddingHorizontal: 18 },
  pillDim: { backgroundColor: "rgba(255,255,255,0.1)" },
  pillLit: { backgroundColor: palette.accent },
  pillText: { color: "#ffffff", fontFamily: family.bold, fontSize: type.sm },
  pressed: { transform: [{ scale: 0.99 }] },
  check: { marginTop: 12, height: 36, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12 },
  checkText: { color: "rgba(255,255,255,0.55)", fontFamily: family.bold, fontSize: 12 },
  next: { position: "absolute", left: 0, right: 0, bottom: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  nextText: { color: "rgba(255,255,255,0.75)", fontFamily: family.bold, fontSize: 12 },

  // gap-3 px-8 py-24
  empty: { alignItems: "center", justifyContent: "center", gap: 12, paddingHorizontal: 32, paddingVertical: 96 },
  chip: { width: 64, height: 64, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: palette.surface },
  emptyTitle: { color: palette.foreground, fontFamily: family.bold, fontSize: 18, lineHeight: 28 },
  emptyText: { maxWidth: 320, textAlign: "center", color: palette.muted, fontFamily: family.normal, fontSize: type.sm },
  cta: { marginTop: 8, borderRadius: 999, backgroundColor: palette.accent, paddingHorizontal: 20, paddingVertical: 10 },
  ctaPressed: { transform: [{ scale: 0.95 }] },
  ctaText: { color: palette.accentInk, fontFamily: family.bold, fontSize: type.sm },

  pillRow: { position: "absolute", left: 0, right: 0, zIndex: 20, alignItems: "center" },
  // h-9 gap-2 border-accent/35 bg-black/80 pl-2.5 pr-3.5
  watched: {
    height: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: `${palette.accent}59`,
    backgroundColor: "rgba(0,0,0,0.8)",
    paddingLeft: 10,
    paddingRight: 14,
  },
  watchedTick: { width: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: palette.accent },
  watchedText: { color: "#ffffff", fontFamily: family.bold, fontSize: 12 },
});
