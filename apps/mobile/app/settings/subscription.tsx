import { useCallback, useState } from "react";
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Session } from "@supabase/supabase-js";
import { router, useFocusEffect } from "expo-router";
import { playManageUrl } from "@hypefy/core/billing/google-play";
import { planStatusLine, type SubRow } from "@hypefy/core/billing/plan-status";
import { isLive, isPlanId, PLANS } from "@hypefy/core/billing/plans";
import { usePlans } from "@/billing/usePlans";
import { VerifiedStar } from "@/glyphs";
import { must } from "@/query";
import { SettingsHeader } from "@/settings/Header";
import { supabase } from "@/supabase";
import { family, palette } from "@/theme";

/**
 * Subscription: the web's /settings/subscription. What you pay for, where it
 * stands, and where to stop it.
 *
 * Forced to differ, by Google Play's rules:
 *  - a plan bought here is managed in Google Play, which owns the payment;
 *  - a plan bought on the website shows no price and no Cancel. An app that
 *    sells through Google may not quote another price for the same thing, and
 *    the website's cancel button belongs to the website's own payments.
 */
export default function Subscription() {
  const insets = useSafeAreaInsets();
  const { state, plans } = usePlans();
  const [subs, setSubs] = useState<SubRow[] | "failed" | null>(null);

  const read = useCallback(async () => {
    try {
      const id = must<{ session: Session | null }>(await supabase.auth.getSession(), "who is signed in").session?.user.id;
      if (!id) return setSubs("failed");
      const rows = must(
        await supabase
          .from("subscriptions")
          .select("id, plan, status, provider, trial_ends_at, current_period_end, cancel_at_period_end")
          .eq("user_id", id)
          .order("created_at", { ascending: false }),
        "your plans",
      );
      setSubs(((rows ?? []) as SubRow[]).filter((s) => isLive(s.status)));
    } catch {
      // Not "No plan yet": someone who pays must not be told they have nothing.
      setSubs("failed");
    }
  }, []);
  // Again each time you are back, as from Google Play after cancelling there.
  useFocusEffect(
    useCallback(() => {
      void read();
    }, [read]),
  );

  return (
    <View style={styles.screen}>
      <SettingsHeader title="Subscription" />
      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 40 }]}>
        {subs === null ? (
          <ActivityIndicator color={palette.accent} style={styles.wait} />
        ) : subs === "failed" ? (
          <View style={styles.none}>
            <Text style={styles.title}>Couldn’t load your plan</Text>
            <Pressable accessibilityRole="button" onPress={() => void read()} style={styles.see}>
              <Text style={styles.seeText}>Try again</Text>
            </Pressable>
          </View>
        ) : subs.length ? (
          <View style={styles.list}>
            {subs.map((s, i) => (
              <Plan key={s.id} sub={s} first={i === 0} />
            ))}
          </View>
        ) : (
          <View style={styles.none}>
            <Text style={styles.title}>No plan yet</Text>
            {state === "ready" && plans.premium && (
              <>
                {plans.premium.trialDays && <Text style={styles.line}>Premium starts with a {plans.premium.trialDays}-day free trial.</Text>}
                <Pressable accessibilityRole="link" onPress={() => router.push("/premium")} style={styles.see}>
                  <Text style={styles.seeText}>See Premium</Text>
                </Pressable>
              </>
            )}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

function Plan({ sub, first }: { sub: SubRow; first: boolean }) {
  const plan = isPlanId(sub.plan) ? sub.plan : null;
  // Only these two have a status line with no price of ours in it.
  const priced = sub.provider !== "google" && sub.provider !== "manual";
  return (
    <View style={[styles.plan, !first && styles.rule]}>
      <VerifiedStar size={32} />
      <View style={styles.flex}>
        <Text style={styles.title}>{plan ? PLANS[plan].name : sub.plan}</Text>
        <Text style={styles.line}>{priced ? "Bought on the website. Manage it there." : planStatusLine(sub)}</Text>
        {/* Under the words, not beside them as on the web: on a phone the
            label is as wide as the line it would sit next to. */}
        {plan && sub.provider === "google" && (
          <Pressable accessibilityRole="link" hitSlop={8} onPress={() => void Linking.openURL(playManageUrl(plan))} style={styles.manage}>
            <Text style={styles.manageText}>Manage in Google Play</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.background },
  flex: { flex: 1, minWidth: 0 },
  body: { paddingHorizontal: 16, paddingTop: 12 },
  wait: { marginTop: 40 },
  list: { overflow: "hidden", borderRadius: 16, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.elevated },
  plan: { flexDirection: "row", alignItems: "flex-start", gap: 12, paddingHorizontal: 12, paddingVertical: 14 },
  rule: { borderTopWidth: 1, borderTopColor: "rgba(42, 42, 42, 0.7)" },
  title: { color: palette.foreground, fontFamily: family.bold, fontSize: 14 },
  line: { marginTop: 2, color: palette.muted, fontFamily: family.normal, fontSize: 12, lineHeight: 17 },
  manage: { alignSelf: "flex-start", marginTop: 8, paddingVertical: 4 },
  manageText: { color: palette.foreground, fontFamily: family.semibold, fontSize: 12, textDecorationLine: "underline" },
  none: { alignItems: "center", borderRadius: 16, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.elevated, paddingHorizontal: 16, paddingVertical: 24 },
  see: { marginTop: 16, borderRadius: 12, backgroundColor: palette.accent, paddingHorizontal: 20, paddingVertical: 10 },
  seeText: { color: palette.accentInk, fontFamily: family.bold, fontSize: 14 },
});
