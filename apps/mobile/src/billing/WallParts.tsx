import type { ReactNode } from "react";
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { Redirect, router } from "expo-router";
import { X } from "lucide-react-native";
import type { WallTerms } from "@hypefy/core/billing/wall";
import type { PlanId } from "@hypefy/core/billing/plans";
import { siteOrigin } from "@/site";
import { toast } from "@/ui/toast";
import { family, palette } from "@/theme";
import type { usePlans } from "./usePlans";

/**
 * The pieces the two payment walls share: the web's WallParts.tsx.
 *
 * Forced to differ, by Google Play's rules for an app that sells:
 *  - a Restore link beside Terms and Privacy, for a plan bought on another
 *    phone with the same Google account;
 *  - every price is Google's own text (usePlans), never the website's.
 */

type Billing = ReturnType<typeof usePlans>;

const leave = () => (router.canGoBack() ? router.back() : router.replace("/home"));

export function WallClose({ style }: { style?: StyleProp<ViewStyle> }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={leave} style={({ pressed }) => [styles.close, style, pressed && styles.pressed]}>
      <X size={20} color={palette.foreground} />
    </Pressable>
  );
}

/**
 * The wall, once Google has answered. Before that a spinner; if Google could
 * not be reached, a way to ask again; and nothing at all while plans are not
 * sold in this app, however the screen was opened.
 */
export function WallGate({ billing, children }: { billing: Billing; children: ReactNode }) {
  if (billing.state === "off") return <Redirect href="/home" />;
  if (billing.state === "ready") return children;
  return (
    <View style={styles.wait}>
      <View style={styles.waitClose}>
        <WallClose />
      </View>
      {billing.state === "loading" ? (
        <ActivityIndicator color={palette.accent} />
      ) : (
        <>
          <Text style={styles.waitText}>Couldn’t reach Google Play. Check your connection and try again.</Text>
          <Pressable accessibilityRole="button" onPress={billing.retry} style={({ pressed }) => [styles.again, pressed && styles.pressed]}>
            <Text style={styles.againText}>Try again</Text>
          </Pressable>
        </>
      )}
    </View>
  );
}

/** Buying from either wall: every way it can end is said, as the web's usePlanPurchase. */
export async function buyPlan(billing: Pick<Billing, "buy">, plan: PlanId): Promise<void> {
  const result = await billing.buy(plan);
  if (result.ok) {
    toast(plan === "premium" ? "Welcome to Premium" : "You're verified", "success");
    router.replace("/settings/subscription");
  } else if (result.reason === "already") {
    toast(result.message ?? "You already have this plan");
  } else if (result.reason === "pending") {
    toast(result.message ?? "Your payment is pending");
  } else if (result.reason === "failed") {
    toast(result.message ?? "Something went wrong", "error");
  }
}

export async function restorePlans(billing: Pick<Billing, "restore">): Promise<void> {
  const result = await billing.restore();
  if (result.ok) toast("Your plan is on", "success");
  else if (result.message) toast(result.message, "error");
}

/** The price and the renewal, always above the button they are about. */
export function WallBuy({ terms, label, busy, onBuy }: { terms: WallTerms; label: string; busy: boolean; onBuy: () => void }) {
  return (
    <View style={styles.buy}>
      <Text textBreakStrategy="balanced" style={styles.terms}>
        <Text style={styles.lead}>{terms.lead}</Text> {terms.rest}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ busy }}
        disabled={busy}
        onPress={onBuy}
        style={({ pressed }) => [styles.button, busy && styles.busy, pressed && styles.pressed]}
      >
        {busy && <ActivityIndicator size="small" color={palette.accentInk} />}
        <Text style={styles.buttonText}>{label}</Text>
      </Pressable>
    </View>
  );
}

/** Where the button would be, when there is nothing to buy here. */
export function WallNote({ children }: { children: string }) {
  return <Text style={styles.note}>{children}</Text>;
}

export function WallManage({ title }: { title: string }) {
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={`${title}. Manage plan`} onPress={() => router.push("/settings/subscription")} style={({ pressed }) => [styles.manage, pressed && styles.pressed]}>
      <Text style={styles.manageTitle}>{title}</Text>
      <Text style={styles.manageSub}>Manage plan</Text>
    </Pressable>
  );
}

export function WallLinks({ billing, children }: { billing: Billing; children?: ReactNode }) {
  return (
    <View style={styles.links}>
      {children}
      <WallLink label={billing.busy === "restore" ? "Restoring…" : "Restore"} onPress={() => void restorePlans(billing)} />
      <WallLink label="Terms" onPress={() => void Linking.openURL(`${siteOrigin()}/terms#paid`)} />
      <WallLink label="Privacy" onPress={() => void Linking.openURL(`${siteOrigin()}/privacy`)} />
    </View>
  );
}

export function WallLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={label} onPress={onPress} style={styles.link}>
      <Text style={styles.linkText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressed: { transform: [{ scale: 0.98 }] },
  // h-11 w-11 rounded-full bg-elevated
  close: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: palette.elevated },
  wait: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16, paddingHorizontal: 32, backgroundColor: palette.background },
  waitClose: { position: "absolute", left: 20, top: 56 },
  waitText: { textAlign: "center", color: palette.muted, fontFamily: family.normal, fontSize: 14 },
  again: { height: 44, justifyContent: "center", borderRadius: 14, backgroundColor: palette.elevated, paddingHorizontal: 22 },
  againText: { color: palette.foreground, fontFamily: family.semibold, fontSize: 14 },
  buy: { gap: 12 },
  terms: { textAlign: "center", color: "#a0a0a0", fontFamily: family.normal, fontSize: 13, lineHeight: 18 },
  lead: { color: palette.foreground, fontFamily: family.bold },
  // h-14 rounded-[18px] bg-accent text-[17px] font-extrabold
  button: { height: 56, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 18, backgroundColor: palette.accent },
  busy: { opacity: 0.7 },
  buttonText: { color: palette.accentInk, fontFamily: family.extrabold, fontSize: 17 },
  note: { overflow: "hidden", borderRadius: 18, backgroundColor: palette.surface, padding: 20, textAlign: "center", color: palette.muted, fontFamily: family.normal, fontSize: 14 },
  manage: { minHeight: 56, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, borderRadius: 18, backgroundColor: palette.elevated, paddingHorizontal: 20, paddingVertical: 12 },
  manageTitle: { color: palette.foreground, fontFamily: family.extrabold, fontSize: 17 },
  manageSub: { color: palette.muted, fontFamily: family.semibold, fontSize: 14 },
  links: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 4 },
  link: { minHeight: 44, justifyContent: "center", paddingHorizontal: 10 },
  linkText: { color: "#a0a0a0", fontFamily: family.normal, fontSize: 13, textDecorationLine: "underline" },
});
