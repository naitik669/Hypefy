import { useEffect, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { supabase } from "@/supabase";
import { SettingsHeader } from "@/settings/Header";
import { AccountForms } from "@/settings/AccountForms";
import { PhoneCard } from "@/settings/PhoneCard";
import { DataExport } from "@/settings/DataExport";
import { DeleteAccount } from "@/settings/DeleteAccount";
import { NoticeStrip } from "@/settings/controls";
import { useNotice } from "@/settings/notice";
import { SignOutRow } from "@/auth/SignOutRow";
import { base, palette } from "@/theme";

/**
 * Settings → Account — the website's /settings/account, in the order the
 * website stacks it: phone number, email, password, the data download, sign-out, then the
 * Danger zone at the bottom.
 *
 * What the web page has and this does not is Spotify, which the website only
 * shows where its credentials are configured.
 *
 * The username is read here because it is the word typed to arm deletion.
 * Without one the word is "delete", exactly as on the web.
 */
export default function AccountSettings() {
  const insets = useSafeAreaInsets();
  const [notice, say] = useNotice();
  const [state, setState] = useState<
    { kind: "loading" } | { kind: "ready"; username: string | null; email: string } | { kind: "failed"; message: string }
  >({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const { data, error } = await supabase.auth.getUser();
        if (error || !data.user) {
          if (!cancelled) router.replace("/");
          return;
        }
        const { data: row, error: readError } = await supabase
          .from("profiles")
          .select("username")
          .eq("id", data.user.id)
          .maybeSingle();
        if (readError) throw readError;
        const username = (row as { username?: string | null } | null)?.username ?? null;
        if (!cancelled) setState({ kind: "ready", username, email: data.user.email ?? "" });
      } catch (e) {
        if (!cancelled) {
          setState({
            kind: "failed",
            message: e instanceof Error ? e.message : "Could not load your account.",
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <KeyboardAvoidingView
      style={base.screen}
      // Android resizes the window for the keyboard on its own; iOS needs
      // the padding, or the password field sits under the keyboard.
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <SettingsHeader title="Account" />
      {state.kind === "loading" ? (
        <View style={base.centre}>
          <ActivityIndicator color={palette.accent} />
        </View>
      ) : state.kind === "failed" ? (
        <View style={base.centre}>
          <Text style={base.title}>Could not load your account</Text>
          <Text style={[base.body, styles.gap]}>{state.message}</Text>
          <SignOutRow />
        </View>
      ) : (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 40 }]}
        >
          <PhoneCard />
          <AccountForms currentEmail={state.email} />
          <DataExport onFailed={(text) => say(text, "error")} />
          <SignOutRow />
          <DeleteAccount username={state.username} />
        </ScrollView>
      )}
      <NoticeStrip text={notice} bottom={insets.bottom + 24} />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 20, paddingTop: 16, gap: 24 },
  gap: { marginTop: 10 },
});
