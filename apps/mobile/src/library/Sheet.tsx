import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { X } from "lucide-react-native";
import { palette, family, type } from "@/theme";
import { SheetModal, useSheet } from "@/motion/SheetModal";

/**
 * The web's BottomSheet as the playlist screens use it: a panel from the
 * foot with a grip, a title and a close button, over a dimmed page. The
 * same panel as SafetyMenu's (src/safety/SafetyMenu.tsx). How it moves is
 * motion/SheetModal.
 *
 * Forced by the platform: one sheet at a time. Two React Native Modals open
 * together on Android drop touches on the lower one, so a caller closes one
 * sheet before opening the next (SafetyMenu's comment has the detail).
 */
export function Sheet({
  open,
  onClose,
  title,
  footer,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const sheet = useSheet(open, onClose);
  return (
    <SheetModal sheet={sheet}>
      <View {...sheet.panel} style={[styles.panel, { paddingBottom: insets.bottom + 12 }]}>
        <View {...sheet.handle}>
          <View style={styles.grip} />
          <View style={styles.head}>
            <Text style={styles.title} numberOfLines={1}>
              {title}
            </Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={8} onPress={sheet.dismiss} style={styles.x}>
              <X size={18} color={palette.muted} />
            </Pressable>
          </View>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" style={styles.body}>
          {children}
        </ScrollView>
        {footer ? <View style={styles.footer}>{footer}</View> : null}
      </View>
    </SheetModal>
  );
}

const styles = StyleSheet.create({
  panel: {
    maxHeight: "88%",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.elevated,
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  grip: { alignSelf: "center", marginBottom: 12, height: 6, width: 40, borderRadius: 3, backgroundColor: palette.border },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, paddingBottom: 8 },
  title: { flexShrink: 1, color: palette.foreground, fontFamily: family.bold, fontSize: type.base },
  x: { height: 32, width: 32, alignItems: "center", justifyContent: "center" },
  body: { flexGrow: 0 },
  footer: { paddingTop: 12 },
});
