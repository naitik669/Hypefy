import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { PREMIUM_ALSO, premiumCta, WALL_START, WALL_TABS, wallTerms, type WallLook, type WallTab } from "@hypefy/core/billing/wall";
import { Choices, Stage, type WallMe } from "@/billing/Stage";
import { buyPlan, WallBuy, WallClose, WallGate, WallLink, WallLinks, WallManage, WallNote } from "@/billing/WallParts";
import { usePlans } from "@/billing/usePlans";
import { loadStyle } from "@/style/look";
import { supabase } from "@/supabase";
import { family, palette } from "@/theme";

const NOBODY: WallMe = { name: "You", username: null, avatarUrl: null, hue: 200, bannerUrl: null, isPremium: false };

/**
 * The Premium payment wall, "Try it on" (Naitik's pick, 29 Dec 2026): the
 * web's /premium. Your own profile at the top, restyled as you tap through
 * what Premium gives you. Nothing is saved; it is a mirror, not the editor.
 *
 * Forced to differ: Google Play sets the price and the trial (WallParts says
 * what else its rules ask for), and the price, the button and the links are
 * pinned under the scroll rather than stuck inside it, because React Native
 * has no `position: sticky` at the foot of a list.
 */
export default function Premium() {
  const insets = useSafeAreaInsets();
  const billing = usePlans();
  const [me, setMe] = useState<WallMe>(NOBODY);
  const [tab, setTab] = useState<WallTab>("font");
  const [look, setLook] = useState<WallLook>(WALL_START);

  useEffect(() => {
    let dropped = false;
    // Only the preview: without it the wall still sells, on a plain card.
    void whoAmI().then(
      (mine) => !dropped && mine && setMe(mine),
      () => {},
    );
    return () => {
      dropped = true;
    };
  }, []);

  const plan = billing.plans.premium;
  const hasPremium = billing.live.includes("premium");

  return (
    <WallGate billing={billing}>
      <View style={[styles.screen, { paddingTop: insets.top + 12 }]}>
        <View style={styles.head}>
          <WallClose />
          <Text accessibilityRole="header" style={styles.title}>
            Try Premium on
          </Text>
        </View>
        <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
          <Stage me={me} look={look} />
          <View style={styles.tabs}>
            {WALL_TABS.map((t) => (
              <Pressable
                key={t.id}
                accessibilityRole="button"
                accessibilityLabel={t.label}
                accessibilityState={{ selected: tab === t.id }}
                onPress={() => setTab(t.id)}
                style={[styles.tab, tab === t.id && styles.tabOn]}
              >
                <Text style={[styles.tabText, tab === t.id && styles.tabTextOn]}>{t.label}</Text>
              </Pressable>
            ))}
          </View>
          <Choices tab={tab} look={look} name={me.name} onPick={(id) => setLook((l) => ({ ...l, [tab]: id }))} />
          <Text style={styles.also}>Also yours: {PREMIUM_ALSO}.</Text>
        </ScrollView>
        <View style={[styles.foot, { paddingBottom: insets.bottom }]}>
          {hasPremium ? (
            <WallManage title="You’re Premium" />
          ) : plan ? (
            <WallBuy
              terms={wallTerms(plan.price, plan.trialDays)}
              label={premiumCta(plan.trialDays)}
              busy={billing.busy === "premium"}
              onBuy={() => void buyPlan(billing, "premium")}
            />
          ) : (
            <WallNote>Google Play isn’t offering Premium right now.</WallNote>
          )}
          <WallLinks billing={billing}>
            {!hasPremium && !billing.live.includes("verified") && billing.plans.verified && (
              <WallLink label="Just the badge" onPress={() => router.push("/premium/badge")} />
            )}
          </WallLinks>
        </View>
      </View>
    </WallGate>
  );
}

async function whoAmI(): Promise<WallMe | null> {
  const id = (await supabase.auth.getSession()).data.session?.user.id;
  const got = id ? await loadStyle(supabase as never, id) : null;
  if (!got) return null;
  const { me } = got;
  return {
    name: me.display_name ?? me.username ?? "You",
    username: me.username,
    avatarUrl: me.avatar_url,
    hue: me.avatar_hue ?? 200,
    bannerUrl: me.banner_url,
    isPremium: me.is_premium,
  };
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.background },
  head: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20 },
  title: { color: palette.foreground, fontFamily: family.extrabold, fontSize: 24, letterSpacing: -0.6 },
  body: { gap: 12, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 8 },
  // flex gap-1.5 rounded-[14px] bg-surface p-1, each h-11 flex-auto
  tabs: { flexDirection: "row", gap: 6, borderRadius: 14, backgroundColor: palette.surface, padding: 4 },
  tab: { height: 44, flexGrow: 1, alignItems: "center", justifyContent: "center", borderRadius: 11, paddingHorizontal: 8 },
  tabOn: { backgroundColor: "#333333" },
  tabText: { color: "#a0a0a0", fontFamily: family.bold, fontSize: 14 },
  tabTextOn: { color: palette.foreground },
  also: { color: "#b4b4b4", fontFamily: family.normal, fontSize: 14, lineHeight: 19 },
  foot: { backgroundColor: palette.background, paddingHorizontal: 20, paddingTop: 12 },
});
