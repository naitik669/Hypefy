import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import * as Haptics from "expo-haptics";
import { ChevronLeft } from "lucide-react-native";
import { supabase } from "@/supabase";
import { useStepUp } from "@/settings/StepUp";
import { family, palette, type } from "@/theme";
import { pinPlaces } from "./api";
import { PinPad } from "./PinPad";
import { DoorHead, PinSetup, doorStyles } from "./PinSetup";
import { enter } from "./session";

/** How long the green lamp is left on before the list replaces the box (web CASE_OPEN_MS). */
export const CASE_OPEN_MS = 320;
/** How long the red lamp stays on after a wrong PIN (web CASE_REFUSE_MS). */
export const CASE_REFUSE_MS = 900;

/**
 * The door, in place of a locked chat or a locked list: the web's VaultGate.
 * "case" is the Vault's own, a strongbox that answers with a buzz and a
 * lamp; locked chats keep the plain pad. A right PIN records the unlock on
 * the server, and `onOpen` has the screen load what was behind it.
 *
 * Different from the web: "Confirm it's you" stands in place of the pad
 * rather than over it (settings/StepUp.tsx says why it is not a dialog).
 */
export function VaultGate({
  title,
  sub = "Enter your PIN",
  look = "plain",
  onOpen,
}: {
  title: string;
  sub?: string;
  look?: "plain" | "case";
  onOpen: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { ask, stepUp } = useStepUp();
  const [error, setError] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);
  const [lamp, setLamp] = useState<"off" | "red" | "green">("off");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Undefined while asking: a pad that guessed four would send an older six digit PIN early. */
  const [length, setLength] = useState<number | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void pinPlaces(supabase as never).then(
      (n) => live && setLength(n),
      () => live && setLength(null),
    );
    return () => {
      live = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  function light(next: "red" | "green", ms: number, then: () => void) {
    setLamp(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(then, ms);
  }

  async function tryPin(pin: string): Promise<boolean> {
    setError(null);
    const got = await enter(pin);
    if (!got.ok) {
      setError(got.error);
      if (got.wrong && look === "case") {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        light("red", CASE_REFUSE_MS, () => setLamp("off"));
      }
      return false;
    }
    if (look === "case") {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      light("green", CASE_OPEN_MS, onOpen);
    } else onOpen();
    return true;
  }

  /** Forgot it: prove who you are, then choose a new one. Chats stay as they are. */
  async function forgot() {
    setError(null);
    if (await ask()) setResetting(true);
  }

  const pad = (
    <PinPad
      onSubmit={tryPin}
      error={error}
      look={look}
      hint={look === "case" ? sub : undefined}
      length={length ?? null}
      disabled={length === undefined || lamp === "green"}
    />
  );

  return (
    <View style={styles.root}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[doorStyles.screen, styles.grow, { paddingTop: insets.top + 56, paddingBottom: insets.bottom + 24 }]}
      >
        {stepUp ? (
          <View style={styles.wide}>{stepUp}</View>
        ) : (
          <>
            {look === "case" ? (
              <View style={styles.box}>
                {RIVETS.map((at, i) => (
                  <View key={i} style={[styles.rivet, at]} />
                ))}
                <View style={styles.top}>
                  <Text accessibilityRole="header" style={styles.plate}>
                    {title.toUpperCase()}
                  </Text>
                  <View style={[styles.lamp, lamp === "red" && styles.lampRed, lamp === "green" && styles.lampGreen]} />
                </View>
                <View style={styles.front}>{pad}</View>
                <View style={styles.handle} />
              </View>
            ) : (
              <>
                <DoorHead title={title} sub={sub} />
                {pad}
              </>
            )}
            <Pressable accessibilityRole="button" hitSlop={12} onPress={() => void forgot()}>
              <Text style={styles.forgot}>Forgot PIN?</Text>
            </Pressable>
          </>
        )}
      </ScrollView>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Back"
        onPress={() => (router.canGoBack() ? router.back() : router.replace("/messages"))}
        style={[doorStyles.corner, { left: 8, top: Math.max(8, insets.top) }]}
      >
        <ChevronLeft size={24} color={palette.foreground} />
      </Pressable>
      {resetting && (
        <PinSetup
          reason="reset"
          onClose={() => setResetting(false)}
          onDone={(pin) => {
            setResetting(false);
            void tryPin(pin);
          }}
        />
      )}
    </View>
  );
}

const RIVETS = [
  { left: 11, top: 11 },
  { right: 11, top: 11 },
  { left: 11, bottom: 11 },
  { right: 11, bottom: 11 },
];

// The strongbox's greys and sizes are vault.module.css's.
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.background },
  grow: { flex: 0, flexGrow: 1 },
  wide: { width: "100%" },
  box: {
    width: "100%",
    maxWidth: 292,
    paddingTop: 26,
    paddingHorizontal: 22,
    paddingBottom: 22,
    borderRadius: 26,
    borderWidth: 2.5,
    borderColor: "#333",
    backgroundColor: "#262626",
    alignItems: "center",
  },
  rivet: { position: "absolute", width: 9, height: 9, borderRadius: 4.5, backgroundColor: "#444" },
  top: { flexDirection: "row", alignItems: "center", gap: 10 },
  plate: { color: "#555", fontFamily: family.extrabold, fontSize: 11, letterSpacing: 3.52 },
  lamp: { width: 9, height: 9, borderRadius: 4.5, borderWidth: 2, borderColor: "#333", backgroundColor: "#1c1c1c" },
  lampRed: { backgroundColor: palette.danger, borderColor: palette.danger, boxShadow: `0 0 10px 1px ${palette.danger}` },
  lampGreen: { backgroundColor: palette.accent, borderColor: palette.accent, boxShadow: `0 0 10px 1px ${palette.accent}` },
  front: { marginTop: 16, width: "100%" },
  handle: {
    marginTop: 18,
    width: 84,
    height: 14,
    borderRadius: 7,
    borderWidth: 2.5,
    borderColor: "#333",
    backgroundColor: "#1c1c1c",
  },
  forgot: { color: palette.muted, fontFamily: family.semibold, fontSize: type.xs },
});
