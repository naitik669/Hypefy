import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { ChevronLeft } from "lucide-react-native";
import { palette, family } from "@/theme";

/**
 * The web's `<PageHeader title=… showBack />`, for the settings screens:
 * 56px under the notch on the chrome bar, a 24px chevron in a 40px button,
 * the 17px extrabold title beside it, and the border/60 rule beneath — the
 * same header Discover, Search and Activity draw.
 */
export function SettingsHeader({
  title,
  right,
  onBack = () => (router.canGoBack() ? router.back() : router.replace("/home")),
}: {
  title: string;
  right?: React.ReactNode;
  /** For a screen with something to ask first (Edit profile). */
  onBack?: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.bar, { paddingTop: insets.top, height: 56 + insets.top }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Back"
        onPress={onBack}
        style={styles.action}
      >
        <ChevronLeft size={24} color={palette.foreground} />
      </Pressable>
      <Text style={styles.heading} accessibilityRole="header" numberOfLines={1}>
        {title}
      </Text>
      {right ? <View style={styles.right}>{right}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    backgroundColor: "rgba(10, 10, 10, 0.96)",
    borderBottomWidth: 1,
    borderBottomColor: "rgba(42, 42, 42, 0.6)",
  },
  action: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  heading: {
    flex: 1,
    paddingHorizontal: 4,
    color: palette.foreground,
    fontFamily: family.extrabold,
    fontSize: 17,
    letterSpacing: -0.425,
  },
  // The web's PageHeader `right` slot, at the bar's end.
  right: { paddingRight: 8, flexDirection: "row", alignItems: "center" },
});
