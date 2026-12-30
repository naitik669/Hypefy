import { useState } from "react";
import { Modal, Text, View, Pressable, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router, usePathname } from "expo-router";
import { Check, ChevronDown } from "lucide-react-native";
import { FEED_TABS } from "@hypefy/core/feed-tabs";
import { feedTab, useFeedTab } from "@/feed/tab";
import { layout } from "@hypefy/tokens";
import { palette, type, family } from "@/theme";
import { DestinationIcon } from "@/icons";
import { NotificationBell } from "@/notifications/Bell";

/**
 * The top bar, ported from the web's structure rather than its code.
 *
 * It exists to close a reachability gap the tabs layout created. Discover
 * is `bottomBar: false` in core, so it has a route and no way to reach it;
 * on the web the compass in this bar is one of the two ways in, and the
 * other is a swipe right from the feed. The swipe is a later job, so until
 * then this is the only way to Discover on the phone.
 *
 * Three slots with equal flanks, which is the web's arrangement and the
 * reason for it: the centre is a switcher, and it reads as crooked the
 * moment one side is wider than the other. The web keeps a fixed-width
 * empty span on the right for signed-out visitors for exactly this, and
 * the same trick holds the centre here.
 *
 * The wordmark is the feed switcher on Home, as it is on the website:
 * tapping it opens For You, Following and Hype buddies. Before 30 Dec 2026
 * the phone had no way to reach the last two at all — the worst single
 * finding of the Home audit — and the comment here said the switcher was
 * waiting on feed tabs. It is not waiting any more.
 *
 * On every other tab the wordmark is still just the wordmark: nothing to
 * switch, so no chevron and nothing to press.
 */

/** Matches the web's `w-20` flanks: wide enough for a 40pt target plus air. */
const FLANK = 80;

export function TopBar() {
  const insets = useSafeAreaInsets();
  const path = usePathname();
  const onHome = path === "/" || path === "/home";
  const tab = useFeedTab();
  const [open, setOpen] = useState(false);

  return (
    <View
      style={[
        styles.bar,
        { height: layout.topBarHeight + insets.top, paddingTop: insets.top },
      ]}
    >
      <View style={styles.flank}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Discover"
          hitSlop={8}
          style={styles.action}
          onPress={() => router.push("/discover")}
        >
          <DestinationIcon href="/discover" focused={false} color={palette.foreground} size={22} />
        </Pressable>
      </View>

      {/*
        * The web hangs the accent dot past the word (absolute left-full
        * top-0) so that the WORD, not word-plus-dot, sits on the centre line.
        * Nested inside the word's Text it would sit in the flow and push
        * "Hypefy" about 3px left, so it is a sibling here.
        */}
      {onHome ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Feed: ${FEED_TABS.find((t) => t.value === tab)?.label}. Switch it`}
          onPress={() => setOpen(true)}
          style={styles.markBox}
        >
          <Text style={styles.mark}>{tab === "foryou" ? "Hypefy" : FEED_TABS.find((t) => t.value === tab)?.label}</Text>
          {tab === "foryou" && (
            <Text style={styles.markDot} importantForAccessibility="no">
              .
            </Text>
          )}
          <ChevronDown size={16} color={palette.muted} strokeWidth={2.5} style={styles.chevron} />
        </Pressable>
      ) : (
        <View style={styles.markBox} accessibilityRole="header" accessibilityLabel="Hypefy">
          <Text style={styles.mark}>Hypefy</Text>
          <Text style={styles.markDot} importantForAccessibility="no">.</Text>
        </View>
      )}

      {/* The switcher itself: the web's small anchored menu, under the bar. */}
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" style={styles.catcher} onPress={() => setOpen(false)} />
        <View style={[styles.menu, { top: layout.topBarHeight + insets.top - 6 }]}>
          {FEED_TABS.map((option) => (
            <Pressable
              key={option.value}
              accessibilityRole="button"
              accessibilityState={{ selected: option.value === tab }}
              onPress={() => {
                setOpen(false);
                feedTab.set(option.value);
              }}
              style={({ pressed }) => [styles.option, pressed && styles.optionOn]}
            >
              <Text style={styles.optionWords}>{option.label}</Text>
              {option.value === tab && <Check size={15} color={palette.accent} strokeWidth={3} />}
            </Pressable>
          ))}
        </View>
      </Modal>

      {/*
        * The right flank, the same width as the left so the wordmark sits
        * on the centre line rather than near it.
        *
        * The bell has it, which is the website's arrangement: one control
        * on the right, and it is this one. Search held the seat while
        * /notifications did not exist; now that it does, search sits at
        * the top of Discover instead — which is where the website puts
        * it, as a field rather than an icon.
        */}
      <View style={[styles.flank, styles.flankEnd]}>
        <NotificationBell />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    // chrome-bar on a touch screen (the web blurs only where there is a
    // mouse), and border-b border-border/60: 1px of #2a2a2a at 60%.
    backgroundColor: "rgba(10,10,10,0.96)",
    borderBottomWidth: 1,
    borderBottomColor: "rgba(42,42,42,0.6)",
  },
  flank: {
    width: FLANK,
    flexDirection: "row",
    alignItems: "center",
  },
  flankEnd: { justifyContent: "flex-end" },
  chevron: { marginLeft: 4 },
  catcher: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0 },
  menu: {
    position: "absolute",
    alignSelf: "center",
    minWidth: 184,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.elevated,
    paddingVertical: 6,
  },
  option: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  optionOn: { backgroundColor: palette.surface },
  optionWords: { color: palette.foreground, fontSize: 14, fontWeight: "600" },
  action: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 20,
  },
  markBox: { position: "relative" },
  // text-xl font-extrabold tracking-tight: 20px, -0.025em.
  mark: {
    color: palette.foreground,
    fontFamily: family.extrabold,
    fontSize: type.xl,
    letterSpacing: -0.5,
  },
  markDot: { position: "absolute", left: "100%", top: 0, color: palette.accent, fontFamily: family.extrabold, fontSize: type.xl },
});
