import { useCallback, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { VAULT_HINT, firstHide } from "@hypefy/core/chat-lock";
import { Sheet } from "../library/Sheet";
import { deviceFiles } from "../spotlight/files";
import { family, palette, type } from "../theme";

/**
 * How to get back into the Vault, told when the first chat goes into it (web
 * VaultHint). `hidden` is called once the list has loaded again, by when the
 * sheet the chat was hidden from has closed: two open together on Android
 * drop touches (library/Sheet).
 */
export function useVaultHint() {
  const [open, setOpen] = useState(false);
  const hidden = useCallback(async () => {
    if (await firstHide(deviceFiles)) setOpen(true);
  }, []);
  const close = () => setOpen(false);
  const hint = (
    <Sheet
      open={open}
      onClose={close}
      title={VAULT_HINT.title}
      footer={
        <Pressable accessibilityRole="button" onPress={close} style={styles.done}>
          <Text style={styles.doneText}>{VAULT_HINT.done}</Text>
        </Pressable>
      }
    >
      <Text style={styles.text}>{VAULT_HINT.intro}</Text>
      {VAULT_HINT.ways.map((way, i) => (
        <View key={way} style={styles.way}>
          <View style={styles.number}>
            <Text style={styles.numberText}>{i + 1}</Text>
          </View>
          <Text style={styles.wayText}>{way}</Text>
        </View>
      ))}
      <Text style={[styles.text, styles.again]}>{VAULT_HINT.again}</Text>
    </Sheet>
  );
  return { hint, hidden };
}

const styles = StyleSheet.create({
  text: { color: palette.muted, fontFamily: family.normal, fontSize: type.sm, lineHeight: 20 },
  way: { marginTop: 12, flexDirection: "row", alignItems: "center", gap: 12 },
  number: { width: 28, height: 28, borderRadius: 14, backgroundColor: palette.border, alignItems: "center", justifyContent: "center" },
  numberText: { color: palette.foreground, fontFamily: family.bold, fontSize: type.xs },
  wayText: { flex: 1, color: palette.foreground, fontFamily: family.normal, fontSize: type.sm, lineHeight: 20 },
  again: { marginTop: 16 },
  done: { height: 48, borderRadius: 16, backgroundColor: palette.accent, alignItems: "center", justifyContent: "center" },
  doneText: { color: palette.accentInk, fontFamily: family.extrabold, fontSize: type.sm },
});
