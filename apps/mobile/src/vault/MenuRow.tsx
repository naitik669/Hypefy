import { Pressable, StyleSheet, Text } from "react-native";
import { family, palette, type } from "@/theme";

/** One line of a sheet's menu: gap-3 px-3 py-3 text-sm, an 18px glyph. */
export function MenuRow({
  icon,
  label,
  onPress,
  disabled = false,
  danger = false,
}: {
  icon: React.ReactNode;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed, disabled && styles.off]}
    >
      {icon}
      <Text style={[styles.label, danger && styles.danger]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 12 },
  pressed: { backgroundColor: "rgba(255,255,255,0.05)" },
  off: { opacity: 0.4 },
  label: { color: palette.foreground, fontFamily: family.normal, fontSize: type.sm },
  danger: { color: "#f87171" },
});
