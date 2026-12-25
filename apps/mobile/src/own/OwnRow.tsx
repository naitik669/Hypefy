import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import type { LucideIcon } from "lucide-react-native";
import { family, palette, type } from "@/theme";

/** One row of an owner's menu: the web's MenuItem, on the phone's Sheet. */
export function OwnRow({
  icon: Icon,
  label,
  sub,
  danger = false,
  pending = false,
  disabled = false,
  onPress,
}: {
  icon: LucideIcon;
  label: string;
  sub?: string;
  danger?: boolean;
  pending?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const color = danger ? palette.danger : palette.foreground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ busy: pending, disabled: disabled || pending }}
      disabled={disabled || pending}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed, disabled && styles.off]}
    >
      {pending ? <ActivityIndicator size="small" color={palette.accent} style={styles.icon} /> : <Icon size={20} color={color} style={styles.icon} />}
      <View style={styles.words}>
        <Text style={[styles.label, { color }]}>{label}</Text>
        {sub ? <Text style={styles.sub}>{sub}</Text> : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 10, paddingHorizontal: 4, borderRadius: 12 },
  pressed: { backgroundColor: "rgba(255, 255, 255, 0.05)" },
  off: { opacity: 0.5 },
  icon: { width: 20 },
  words: { flex: 1 },
  label: { fontFamily: family.semibold, fontSize: type.sm },
  sub: { marginTop: 1, color: palette.muted, fontFamily: family.normal, fontSize: type.xs },
});
