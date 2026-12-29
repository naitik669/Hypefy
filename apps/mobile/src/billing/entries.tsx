import { Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { ChevronRight } from "lucide-react-native";
import { VerifiedStar } from "@/glyphs";
import { Paint } from "@/ui/Paint";
import { family, palette } from "@/theme";
import { usePlans } from "./usePlans";

/**
 * The two ways into the payment walls. Each draws nothing until Google has
 * answered with something to sell, so an app that cannot sell never hints at
 * it (the web hides its own the same way inside an app).
 */

/** Top of Settings: the web's PremiumSettingsRow. */
export function PremiumRow() {
  const { state, live, plans } = usePlans();
  if (state !== "ready") return null;
  const premium = live.includes("premium");
  const member = live.length > 0;
  const title = premium ? "Hypefy Premium" : member ? "Verified" : "Get Hypefy Premium";
  // The web always says "7 days free". Here only if Google will really give them.
  const free = plans.premium?.trialDays;
  const sub = member ? "Manage your plan" : `Badge, name styles, chat themes${free ? ` · ${free} days free` : ""}`;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${title}. ${sub}`}
      onPress={() => router.push(member ? "/settings/subscription" : "/premium")}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <Paint css="linear-gradient(110deg, rgba(56,151,240,0.16), rgba(163,230,53,0.06))" clip={styles.clip} />
      <View style={styles.glyph}>
        <VerifiedStar size={24} />
      </View>
      <View style={styles.text}>
        <Text style={styles.title}>{title}</Text>
        <Text numberOfLines={1} style={styles.sub}>
          {sub}
        </Text>
      </View>
      <ChevronRight size={18} color={palette.faint} />
    </Pressable>
  );
}

/** Beside your own name while you have no badge: the web's "Get verified". */
export function GetVerified() {
  // No price until Google has answered, so no price also means "not ready".
  const { live, plans } = usePlans();
  if (live.length > 0 || !plans.verified) return null;
  return (
    <Pressable accessibilityRole="link" hitSlop={12} onPress={() => router.push("/premium/badge")} style={styles.chip}>
      <Text style={styles.chipText}>Get verified</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // gap-3 rounded-2xl border border-verified/25 px-3 py-3.5
  row: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 16, borderWidth: 1, borderColor: "rgba(77, 141, 255, 0.25)", paddingHorizontal: 12, paddingVertical: 14 },
  clip: { borderRadius: 15 },
  pressed: { opacity: 0.85 },
  glyph: { width: 36, height: 36, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(77, 141, 255, 0.15)" },
  text: { flex: 1, minWidth: 0 },
  title: { color: palette.foreground, fontFamily: family.bold, fontSize: 14 },
  sub: { color: palette.muted, fontFamily: family.normal, fontSize: 12 },
  // ml-1 rounded-full border border-verified/30 px-2 py-0.5 text-[11px] bold
  chip: { marginLeft: 4, borderRadius: 999, borderWidth: 1, borderColor: "rgba(77, 141, 255, 0.3)", paddingHorizontal: 8, paddingVertical: 2 },
  chipText: { color: palette.verified, fontFamily: family.bold, fontSize: 11 },
});
