import { Pressable, StyleSheet, Text, View } from "react-native";
import { SheetModal, useSheet } from "@/motion/SheetModal";
import { family, palette, type } from "@/theme";

/**
 * Asked before work is left behind: the web's PostLeaveSheet
 * (src/components/create/CreateExtras.tsx), keep editing or leave.
 */
export function LeaveSheet({
  open,
  title,
  body,
  bottomInset,
  onStay,
  onLeave,
}: {
  open: boolean;
  title: string;
  body: string;
  bottomInset: number;
  onStay: () => void;
  onLeave: () => void;
}) {
  const sheet = useSheet(open, onStay);
  return (
    <SheetModal sheet={sheet} dim={0.7}>
      <View {...sheet.panel} accessibilityViewIsModal accessibilityLabel={title} style={[styles.sheet, { paddingBottom: Math.max(20, bottomInset) }]}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.body}>{body}</Text>
        <View style={styles.buttons}>
          <Pressable accessibilityRole="button" onPress={onStay} style={styles.stayButton}>
            <Text style={styles.stayText}>Keep editing</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={onLeave} style={styles.leaveButton}>
            <Text style={styles.leaveText}>Leave</Text>
          </Pressable>
        </View>
      </View>
    </SheetModal>
  );
}

const styles = StyleSheet.create({
  // rounded-t-3xl, elevated, px-5 pt-5, no border.
  sheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    backgroundColor: palette.elevated,
    paddingHorizontal: 20,
    paddingTop: 20,
  },
  title: { textAlign: "center", color: palette.foreground, fontFamily: family.extrabold, fontSize: type.base },
  body: { marginTop: 4, alignSelf: "center", maxWidth: 260, textAlign: "center", color: palette.muted, fontFamily: family.normal, fontSize: type.xs },
  buttons: { marginTop: 16, gap: 8 },
  stayButton: { height: 48, borderRadius: 16, backgroundColor: palette.accent, alignItems: "center", justifyContent: "center" },
  stayText: { color: palette.accentInk, fontFamily: family.extrabold, fontSize: type.sm },
  leaveButton: { height: 48, borderRadius: 16, backgroundColor: "rgba(255, 69, 69, 0.15)", alignItems: "center", justifyContent: "center" },
  leaveText: { color: palette.danger, fontFamily: family.bold, fontSize: type.sm },
});
