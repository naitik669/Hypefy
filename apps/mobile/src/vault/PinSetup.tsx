import { useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Lock, X } from "lucide-react-native";
import { supabase } from "@/supabase";
import { family, palette, type } from "@/theme";
import { setPin } from "./api";
import { chooseStep } from "./pin";
import { PinPad } from "./PinPad";

/**
 * Choose the chat PIN: once, then again to be sure. The web's ChatPinSetup.
 * It only sets the PIN; whether that is allowed is the database's decision
 * (one that already exists needs the chats unlocked or a fresh "Confirm
 * it's you", 0115).
 */
export function PinSetup({
  reason,
  onDone,
  onClose,
}: {
  reason: "first" | "change" | "reset";
  /** The PIN is set. Handed back so the caller can unlock with it. */
  onDone: (pin: string) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [first, setFirst] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function entered(pin: string): Promise<boolean> {
    const step = chooseStep(first, pin);
    setError(step.error);
    if (step.send === null) {
      setFirst(step.first);
      return false;
    }
    const problem = await setPin(supabase as never, step.send);
    if (problem) {
      setFirst(null);
      setError(problem);
      return false;
    }
    onDone(step.send);
    return true;
  }

  const title =
    first !== null ? "Enter it again" : reason === "first" ? "Choose a PIN for locked chats" : "Choose a new PIN";

  return (
    <Modal visible animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <View style={doorStyles.screen}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Cancel"
          onPress={onClose}
          style={[doorStyles.corner, { left: 12, top: Math.max(12, insets.top) }]}
        >
          <X size={22} color={palette.muted} />
        </Pressable>
        <DoorHead
          title={title}
          sub={
            first !== null
              ? "Once more, so a slip doesn't lock you out."
              : "Four digits. It opens your locked chats, and is separate from the app lock."
          }
        />
        <PinPad onSubmit={entered} error={error} />
      </View>
    </Modal>
  );
}

/** The lime padlock on its tile, over what this door is. */
export function DoorHead({ title, sub }: { title: string; sub: string }) {
  return (
    <>
      <View style={doorStyles.tile}>
        <Lock size={24} color={palette.accent} />
      </View>
      <View style={doorStyles.words}>
        <Text accessibilityRole="header" style={doorStyles.title}>
          {title}
        </Text>
        <Text style={doorStyles.sub}>{sub}</Text>
      </View>
    </>
  );
}

export const doorStyles = StyleSheet.create({
  screen: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 24,
    paddingHorizontal: 32,
    backgroundColor: palette.background,
  },
  corner: { position: "absolute", width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  tile: {
    width: 56,
    height: 56,
    borderRadius: 16,
    backgroundColor: palette.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  words: { alignItems: "center", maxWidth: 270 },
  title: { color: palette.foreground, fontFamily: family.bold, fontSize: 18, lineHeight: 28, textAlign: "center" },
  sub: { marginTop: 4, color: palette.muted, fontFamily: family.normal, fontSize: type.sm, lineHeight: 20, textAlign: "center" },
});
