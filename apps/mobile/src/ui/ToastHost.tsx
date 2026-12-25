import { useEffect } from "react";
import { AppState, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { navSpace } from "@hypefy/tokens";
import { flushHeld } from "@/own/held";
import { clearToast, useToastNow } from "@/ui/toast";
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
  return (
    <View
      pointerEvents="box-none"
      accessibilityLiveRegion="polite"
      style={[styles.toast, { bottom: navSpace(insets.bottom) + 16 }]}
    >
      <Text style={styles.text} numberOfLines={2}>
        {now.text}
      </Text>
      {action && (
        <Pressable
          accessibilityRole="button"
          hitSlop={12}
          onPress={() => {
            clearToast(now.id);
            action.run();
          }}
        >
          <Text style={styles.action}>{action.label}</Text>
        </Pressable>
      )}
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
  action: { color: palette.accent, fontFamily: family.bold, fontSize: 12 },
});
