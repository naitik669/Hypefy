import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Archive, BarChart3, Bell, CalendarClock, Hash, HelpCircle, History, LibraryBig, Lock, Shield, ShieldCheck, Sparkles, Star, UserCircle, UserPlus } from "lucide-react-native";
import { SettingsHeader } from "@/settings/Header";
import { SettingsCard, SettingsRow } from "@/settings/SettingsCard";
import { LEGAL_LINKS } from "@/settings/links";
import { LIST_ROWS, SETTINGS_ROWS } from "@/settings/rows";
import { SignOutRow } from "@/auth/SignOutRow";
import { siteOrigin } from "@/site";
import { base, palette, type, family } from "@/theme";

const ICONS = { "/settings/profile": UserCircle, "/settings/style": Sparkles, "/settings/account": Shield, "/settings/security": ShieldCheck, "/settings/privacy": Lock, "/settings/notifications": Bell, "/settings/topics": Hash, "/creator": BarChart3, "/library": LibraryBig, "/hypers": Star, "/activity": History, "/settings/archive": Archive, "/requests": UserPlus, "/create/scheduled": CalendarClock } as const;

/**
 * Settings — the website's /settings hub, with the rows this app can open.
 *
 * Same order and the same anatomy: titled cards of rows, sign-out beneath
 * them, the legal footer last. Account is the row that matters for the
 * store: /delete-account tells a reviewer "open your profile, then
 * Settings, choose Account, at the bottom choose Delete account", and that
 * is exactly the path through this app.
 *
 * General holds the web's rows in the web's order, less the ones whose
 * screen this app does not have (src/settings/rows.ts lists both). Left off
 * rather than drawn as rows that go nowhere — an honest absence over a row
 * that looks tappable and does nothing:
 *  - Marketplace; the invite row; Moderation — porting gaps, each back as
 *    its screen is ported. Moderation is also behind the invite gate on the
 *    website, which the phone's browser cannot pass.
 *  - The Accounts switcher and the Premium row: the phone holds one
 *    session, and payment is the web's Razorpay checkout.
 *  - Cookie preferences: the app sets no cookies — a platform difference,
 *    not a gap.
 */
export default function Settings() {
  const insets = useSafeAreaInsets();
  const site = siteOrigin();

  return (
    <View style={base.screen}>
      <SettingsHeader title="Settings" />
      <ScrollView
        contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 40 }]}
      >
        <SettingsCard title="General">
          {SETTINGS_ROWS.map((row, i) => (
            <SettingsRow
              key={row.path}
              first={i === 0}
              label={row.label}
              sub={row.sub}
              icon={ICONS[row.path]}
              onPress={() => router.push(row.path)}
            />
          ))}
        </SettingsCard>

        <SettingsCard title="Your lists">
          {LIST_ROWS.map((row, i) => (
            <SettingsRow
              key={row.path}
              first={i === 0}
              label={row.label}
              sub={row.sub}
              icon={ICONS[row.path]}
              onPress={() => router.push(row.path)}
            />
          ))}
        </SettingsCard>

        <SettingsCard title="Support">
          <SettingsRow
            first
            label="Help"
            sub="What Hype, Shot and Show mean, and where to report a problem"
            icon={HelpCircle}
            onPress={() => router.push("/help")}
          />
        </SettingsCard>

        <SignOutRow />

        <View style={styles.legal}>
          {LEGAL_LINKS.map((link) => (
            <Pressable
              key={link.path}
              accessibilityRole="link"
              accessibilityLabel={link.label}
              hitSlop={6}
              onPress={() => void Linking.openURL(`${site}${link.path}`)}
            >
              <Text style={styles.legalText}>{link.label}</Text>
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 16, paddingTop: 8, gap: 24 },
  legal: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    columnGap: 16,
    rowGap: 8,
  },
  legalText: {
    color: palette.faint,
    fontFamily: family.normal,
    fontSize: 11,
    textDecorationLine: "underline",
  },
});
