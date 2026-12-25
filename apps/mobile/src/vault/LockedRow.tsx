import { useCallback, useEffect, useRef, useState } from "react";
import { Animated, Easing, Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { ChevronRight, Lock } from "lucide-react-native";
import { LOCKED_ROW_LINGER_MS } from "@hypefy/core/chat-lock";
import { family, palette, type } from "../theme";

/** The row, with its margins: 8 over a 76 card (52 tile, 11 padding, 1 border) over 4. */
const ROW_HEIGHT = 88;

/**
 * When the "Locked chats" row is there (web LockedChatsRow): it shows as
 * Messages opens, goes at the first scroll or touch of the list or after a
 * few seconds of neither, and a pull brings it back.
 *
 * The clock is kept here, by the screen, so the list can hide the row. It
 * starts when the ROW arrives (LockedRow's onAppear), not when the screen
 * does: the row comes with the first chat you lock, by when the screen's own
 * seconds are long gone, and it was then drawn already hidden.
 */
export function useLockedRow() {
  const [shown, setShown] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
  };
  const show = useCallback(() => {
    stop();
    setShown(true);
    timer.current = setTimeout(() => setShown(false), LOCKED_ROW_LINGER_MS);
  }, []);
  const hide = useCallback(() => {
    stop();
    setShown(false);
  }, []);
  useEffect(() => stop, []);
  return { shown, show, hide };
}

/** The way into locked chats. It says how many and whether anything is unread, never who. */
export function LockedRow({
  shown,
  count,
  unread,
  onAppear,
  onTouch,
}: {
  shown: boolean;
  count: number;
  unread: boolean;
  /** The row has just come to exist: show it, and start its seconds. */
  onAppear: () => void;
  /** Touching the row itself is using it, not dismissing it. */
  onTouch: () => void;
}) {
  const [open] = useState(() => new Animated.Value(shown ? 1 : 0));
  useEffect(() => onAppear(), [onAppear]);
  useEffect(() => {
    const move = Animated.timing(open, {
      toValue: shown ? 1 : 0,
      duration: 300,
      easing: Easing.out(Easing.quad),
      useNativeDriver: false,
    });
    move.start();
    return () => move.stop();
  }, [shown, open]);
  return (
    <Animated.View
      accessibilityElementsHidden={!shown}
      importantForAccessibility={shown ? "auto" : "no-hide-descendants"}
      pointerEvents={shown ? "auto" : "none"}
      onTouchStart={onTouch}
      style={{ overflow: "hidden", opacity: open, height: open.interpolate({ inputRange: [0, 1], outputRange: [0, ROW_HEIGHT] }) }}
    >
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={`Locked chats, ${count} ${count === 1 ? "chat" : "chats"}${unread ? ", unread messages" : ""}`}
        onPress={() => router.push("/messages/locked")}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      >
        <View style={styles.tile}>
          <Lock size={20} color={palette.accent} />
        </View>
        <View style={styles.words}>
          <Text style={styles.title}>Locked chats</Text>
          <Text style={styles.count}>
            {count} {count === 1 ? "chat" : "chats"}
          </Text>
        </View>
        {unread && <View style={styles.dot} />}
        <ChevronRight size={16} color={palette.faint} />
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: {
    height: 76,
    marginHorizontal: 8,
    marginTop: 8,
    marginBottom: 4,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingHorizontal: 7,
  },
  pressed: { transform: [{ scale: 0.99 }] },
  tile: {
    width: 52,
    height: 52,
    borderRadius: 15.6,
    backgroundColor: palette.elevated,
    alignItems: "center",
    justifyContent: "center",
  },
  words: { flex: 1, minWidth: 0 },
  title: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm },
  count: { color: palette.muted, fontFamily: family.normal, fontSize: type.xs },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: palette.accent },
});
