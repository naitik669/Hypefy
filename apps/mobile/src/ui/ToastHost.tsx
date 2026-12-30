import { useEffect } from "react";
import { AppState, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { navSpace } from "@hypefy/tokens";
import { flushHeld } from "@/own/held";
import { clearToast, useToastNow } from "@/ui/toast";
import { Avatar } from "@/avatar";
import { family, palette } from "@/theme";

/**
 * Draws ui/toast's one toast over every screen, once, in the root layout.
 * Always above the tab bar's height, so it sits in one place whether or not
 * the screen under it has the bar.
 *
 * Leaving the app runs a delete still inside its Undo window, as the web
 * does on pagehide: Android stops timers in the background, so one left
 * waiting would never go if the app were then swiped away.
 */
export function ToastHost() {
  const insets = useSafeAreaInsets();
  const now = useToastNow();
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background") flushHeld();
    });
    return () => sub.remove();
  }, []);
  if (!now) return null;
  const { action } = now;
  // With something to press, it is the web's card: the face it is about, the
  // message, a second line, and the offer as a filled pill. A plain notice
  // stays the pill it always was.
  if (!action) {
    return (
      <View
        pointerEvents="box-none"
        accessibilityLiveRegion="polite"
        style={[styles.toast, { bottom: navSpace(insets.bottom) + 16 }]}
      >
        <Text style={styles.text} numberOfLines={2}>
          {now.text}
        </Text>
      </View>
    );
  }
  return (
    <View
      pointerEvents="box-none"
      accessibilityLiveRegion="polite"
      style={[styles.card, { bottom: navSpace(insets.bottom) + 16 }]}
    >
      {action.face && (
        <Avatar name={action.face.name} hue={action.face.hue ?? 280} src={action.face.src} size={36} radius={10} />
      )}
      <View style={styles.words}>
        <Text style={styles.cardText} numberOfLines={1}>
          {now.text}
        </Text>
        {!!action.detail && (
          <Text style={styles.detail} numberOfLines={1}>
            {action.detail}
          </Text>
        )}
      </View>
      <Pressable
        accessibilityRole="button"
        hitSlop={8}
        onPress={() => {
          clearToast(now.id);
          action.run();
        }}
        style={styles.pill}
      >
        <Text style={styles.pillText}>{action.label}</Text>
      </Pressable>
    </View>
  );
}

// The Shots tab's Undo strip, the same pill.
const styles = StyleSheet.create({
  toast: {
    position: "absolute",
    alignSelf: "center",
    maxWidth: "90%",
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 999,
    backgroundColor: palette.elevated,
    borderWidth: 1,
    borderColor: palette.border,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  text: { flexShrink: 1, color: palette.foreground, fontFamily: family.semibold, fontSize: 12 },

  // The web's action toast: rounded-[18px] bg-elevated/[0.97] p-2 ring-1 ring-border.
  card: {
    position: "absolute",
    alignSelf: "center",
    width: "94%",
    maxWidth: 460,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 18,
    backgroundColor: palette.elevated,
    borderWidth: 1,
    borderColor: palette.border,
    padding: 8,
  },
  words: { flex: 1, minWidth: 0 },
  cardText: { color: palette.foreground, fontFamily: family.bold, fontSize: 14 },
  detail: { marginTop: 2, color: palette.muted, fontFamily: family.normal, fontSize: 12 },
  pill: { borderRadius: 999, backgroundColor: palette.accent, paddingHorizontal: 16, paddingVertical: 8 },
  pillText: { color: palette.accentInk, fontFamily: family.extrabold, fontSize: 14 },
});
