import { useCallback, useEffect, useState } from "react";
import { AppState, Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ShieldAlert } from "lucide-react-native";
import { SUSPENDED_WORDS as W, suspendedLine } from "@hypefy/core/suspension";
import { supabase } from "@/supabase";
import { SignOutRow } from "@/auth/SignOutRow";
import { loadSuspension, type Suspension } from "@/auth/suspension";
import { siteOrigin } from "@/site";
import { base, family, palette } from "@/theme";

/**
 * What a suspended account sees instead of the app: the web's SuspendedScreen,
 * its words from @hypefy/core/suspension. The launch router sends it here.
 *
 * Different from the web, and why:
 *  - It asks again whenever it comes back into view, and lets the person in
 *    once the suspension is over. The web asks on every page load; a phone
 *    screen is not loaded again by itself.
 *  - It has Sign out. A browser can open the sign-in page by its address.
 *  - How to appeal and the guidelines open in the browser, as every legal
 *    page does here (settings/links.ts).
 */
export default function Suspended() {
  const insets = useSafeAreaInsets();
  const [what, setWhat] = useState<Suspension | null>(null);

  const ask = useCallback(() => {
    void loadSuspension(supabase as never).then((got) => {
      if (got === "over") router.replace("/");
      // A failed read changes nothing: the title still says why they are here.
      else if (got) setWhat(got);
    });
  }, []);
  useFocusEffect(ask);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") ask();
    });
    return () => sub.remove();
  }, [ask]);

  const site = siteOrigin();
  const ends = what?.until
    ? new Date(what.until).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })
    : null;

  return (
    <ScrollView
      style={base.screen}
      contentContainerStyle={[styles.page, { paddingTop: insets.top + 40, paddingBottom: insets.bottom + 40 }]}
    >
      <View style={styles.mark}>
        <ShieldAlert size={24} color={palette.danger} />
      </View>
      <View>
        <Text accessibilityRole="header" style={styles.title}>
          {W.title}
        </Text>
        <Text style={[styles.words, styles.line]}>{suspendedLine(ends)}</Text>
      </View>
      {what?.reason && (
        <View style={styles.reason}>
          <Text style={styles.reasonHead}>{W.reason}</Text>
          <Text style={styles.reasonText}>{what.reason}</Text>
        </View>
      )}
      <Text style={styles.words}>{W.kept}</Text>
      <View style={styles.buttons}>
        <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(`${site}/grievance`)} style={[styles.button, styles.primary]}>
          <Text style={styles.primaryText}>{W.appeal}</Text>
        </Pressable>
        <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(`${site}/guidelines`)} style={styles.button}>
          <Text style={styles.buttonText}>{W.guidelines}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => router.push("/settings/account")} style={styles.button}>
          <Text style={styles.buttonText}>{W.account}</Text>
        </Pressable>
        <SignOutRow />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, justifyContent: "center", gap: 24, paddingHorizontal: 24, width: "100%", maxWidth: 420, alignSelf: "center" },
  mark: { width: 48, height: 48, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,69,69,0.1)" },
  title: { fontFamily: family.bold, fontSize: 20, letterSpacing: -0.5, color: palette.foreground },
  line: { marginTop: 6 },
  words: { fontFamily: family.normal, fontSize: 14, lineHeight: 22.75, color: palette.muted },
  reason: { borderRadius: 16, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface, padding: 16 },
  reasonHead: { fontFamily: family.bold, fontSize: 12, letterSpacing: 1.2, textTransform: "uppercase", color: palette.faint },
  reasonText: { marginTop: 6, fontFamily: family.normal, fontSize: 14, lineHeight: 22.75, color: palette.foreground },
  buttons: { gap: 8 },
  button: { height: 44, borderRadius: 12, borderWidth: 1, borderColor: palette.border, alignItems: "center", justifyContent: "center" },
  buttonText: { fontFamily: family.semibold, fontSize: 14, color: palette.muted },
  primary: { borderWidth: 0, backgroundColor: palette.accent },
  primaryText: { fontFamily: family.bold, fontSize: 14, color: palette.accentInk },
});
