import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { Check, Download } from "lucide-react-native";
import type { ExportDb } from "@hypefy/core/account-export";
import { supabase } from "@/supabase";
import { downloadData, type AccountAuth } from "@/settings/account";
import { saveJsonFile } from "@/settings/save-file";
import { palette, type, family } from "@/theme";

/**
 * "Download your data": the web's DataExport.tsx, holding the same rows
 * (@hypefy/core/account-export). Where the file goes differs, and the reason
 * is in ./save-file.
 */
export function DataExport({ onFailed }: { onFailed: (text: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const run = async () => {
    if (busy) return;
    setBusy(true);
    const result = await downloadData(
      supabase.auth as unknown as AccountAuth,
      supabase as unknown as ExportDb,
      saveJsonFile,
      new Date(),
    );
    setBusy(false);
    if (result === "failed") onFailed("Couldn't export your data");
    if (result !== "saved") return;
    setDone(true);
    setTimeout(() => setDone(false), 2500);
  };

  return (
    <View>
      <Text style={styles.kicker}>Your data</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Download your data"
        accessibilityState={{ busy, disabled: busy }}
        disabled={busy}
        onPress={() => void run()}
        style={({ pressed }) => [styles.row, pressed && styles.pressed, busy && styles.dim]}
      >
        <View style={styles.icon}>
          {busy ? (
            <ActivityIndicator size="small" color={palette.foreground} />
          ) : done ? (
            <Check size={17} color={palette.accent} />
          ) : (
            <Download size={17} color={palette.foreground} />
          )}
        </View>
        <View style={styles.words}>
          <Text style={styles.title}>Download your data</Text>
          <Text numberOfLines={1} style={styles.sub}>
            Profile, posts, comments, follows and more, as JSON
          </Text>
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  kicker: {
    marginBottom: 8,
    paddingHorizontal: 4,
    color: palette.faint,
    fontFamily: family.bold,
    fontSize: type.xs,
    letterSpacing: 1.2,
    textTransform: "uppercase",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  pressed: { backgroundColor: palette.elevated },
  dim: { opacity: 0.6 },
  icon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.elevated,
  },
  words: { flex: 1, minWidth: 0 },
  title: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm },
  sub: { color: palette.muted, fontFamily: family.normal, fontSize: type.xs },
});
