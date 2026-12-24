import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { MessageSquareLock } from "lucide-react-native";
import { SectionLabel } from "@/settings/controls";
import type { NoticeKind } from "@/settings/notice";
import { useStepUp } from "@/settings/StepUp";
import { supabase } from "@/supabase";
import { family, palette, type } from "@/theme";
import { hasPin } from "./api";
import { PinSetup } from "./PinSetup";

/**
 * Settings → Privacy → Chat lock, the web's ChatLockSettings: the PIN, and
 * the one place the app explains how the Vault is reached, since it has no
 * button anywhere. Changing a PIN needs "Confirm it's you" first; the
 * database refuses otherwise (0115).
 */
export function ChatLockCard({ say }: { say: (text: string, kind?: NoticeKind) => void }) {
  const { ask, stepUp } = useStepUp();
  const [has, setHas] = useState<boolean | null>(null);
  const [choosing, setChoosing] = useState(false);
  useEffect(() => {
    let live = true;
    void hasPin(supabase as never).then(
      (yes) => live && setHas(yes),
      () => live && setHas(false),
    );
    return () => {
      live = false;
    };
  }, []);

  async function start() {
    if (has && !(await ask())) return;
    setChoosing(true);
  }

  return (
    <View>
      <SectionLabel gap={8}>Chat lock</SectionLabel>
      <View style={styles.card}>
        <View style={styles.top}>
          <View style={styles.icon}>
            <MessageSquareLock size={18} color={palette.accent} />
          </View>
          <View style={styles.words}>
            <Text style={styles.title}>
              {has === null ? "Chat lock" : has ? "PIN set for locked chats" : "No chat PIN yet"}
            </Text>
            <Text style={styles.text}>
              Hold a chat in Messages and choose Lock chat. Locked chats move behind a row at the top of Messages and
              open with this PIN.
            </Text>
            <Text style={[styles.text, styles.next]}>
              A locked chat can also be hidden in your Vault, which has no button: pull Messages down and keep holding,
              or type your PIN into Messages search and press Enter.
            </Text>
            <Text style={[styles.text, styles.next, { color: palette.faint }]}>
              This keeps chats out of sight on your device. It does not encrypt them.
            </Text>
          </View>
        </View>
        <Pressable
          accessibilityRole="button"
          disabled={has === null}
          onPress={() => void start()}
          style={({ pressed }) => [styles.button, pressed && styles.pressed, has === null && styles.off]}
        >
          <Text style={styles.buttonText}>{has ? "Change PIN" : "Set a PIN"}</Text>
        </Pressable>
      </View>
      {stepUp ? <View style={styles.step}>{stepUp}</View> : null}
      {choosing && (
        <PinSetup
          reason={has ? "change" : "first"}
          onClose={() => setChoosing(false)}
          onDone={() => {
            setChoosing(false);
            setHas(true);
            say(has ? "PIN changed" : "PIN set", "success");
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 16, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface, padding: 16 },
  top: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  icon: { width: 40, height: 40, borderRadius: 12, backgroundColor: palette.elevated, alignItems: "center", justifyContent: "center" },
  words: { flex: 1, minWidth: 0 },
  title: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm },
  text: { marginTop: 2, color: palette.muted, fontFamily: family.normal, fontSize: type.xs, lineHeight: 19.5 },
  next: { marginTop: 8 },
  button: {
    marginTop: 16,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.elevated,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonText: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm },
  pressed: { transform: [{ scale: 0.99 }] },
  off: { opacity: 0.5 },
  step: { marginTop: 12 },
});
