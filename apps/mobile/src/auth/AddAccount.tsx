import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Check, Plus, X } from "lucide-react-native";
import { accountName, type SavedAccount } from "@hypefy/core/account-list";
import { forgetAccount, readSaved, switchTo } from "@/accounts/saved";
import { AuthCard } from "@/auth/AuthCard";
import { Message, Wordmark } from "@/auth/flow/FlowScreen";
import { Avatar } from "@/avatar";
import { secureSessionStore } from "@/session-store";
import { supabase } from "@/supabase";
import { base, family, palette, type } from "@/theme";

/**
 * "Add account": the accounts already on this phone, then a way to sign in
 * to another. The web's AccountGate at /signin?add=1; plain /signin is the
 * sign-in form, on both.
 *
 * Different from the web: Done goes back to where you held your photo,
 * rather than to Settings; and an account whose sign-in has run out says so
 * as it leaves the list. The web's removes it without a word.
 */
export function AddAccount() {
  const insets = useSafeAreaInsets();
  const [accounts, setAccounts] = useState<SavedAccount[] | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const [switching, setSwitching] = useState<string | null>(null);
  const [form, setForm] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void Promise.all([readSaved(secureSessionStore), supabase.auth.getSession()]).then(([list, got]) => {
      if (!live) return;
      setAccounts(list);
      setCurrent(got.data.session?.user.id ?? null);
    });
    return () => {
      live = false;
    };
  }, []);

  const change = useCallback(
    async (account: SavedAccount) => {
      if (switching) return;
      setError(null);
      setSwitching(account.userId);
      const done = await switchTo(supabase.auth, secureSessionStore, account).catch(() => "failed" as const);
      if (done === "ok") {
        // Everything drawn so far was for the account you were on.
        router.replace("/");
        return;
      }
      setAccounts(await readSaved(secureSessionStore));
      setSwitching(null);
      setError(done === "expired" ? "That account was signed out. Sign in to it again to add it back." : "Couldn't switch. Try again.");
    },
    [switching],
  );

  const backToList = useCallback(() => setForm(false), []);

  async function forget(userId: string) {
    await forgetAccount(secureSessionStore, userId);
    setAccounts(await readSaved(secureSessionStore));
  }

  if (form) return <AuthCard mode="signin" onExit={backToList} />;
  if (!accounts) {
    return (
      <View style={[base.screen, base.centre]}>
        <ActivityIndicator color={palette.accent} />
      </View>
    );
  }

  return (
    <ScrollView style={styles.page} contentContainerStyle={[styles.column, { paddingTop: insets.top + 48, paddingBottom: insets.bottom + 48 }]}>
      <View style={styles.card}>
        <View style={styles.head}>
          <Wordmark size={15} />
          <Text accessibilityRole="header" style={styles.title}>
            Switch account
          </Text>
          <Text style={styles.sub}>Pick an account or add a new one.</Text>
        </View>
        {error && <Message>{error}</Message>}
        <View style={styles.list}>
          {accounts.map((a) => {
            const name = accountName(a);
            const mine = a.userId === current;
            return (
              <View key={a.userId} style={[styles.row, mine && styles.rowOn]}>
                <Avatar name={name} hue={a.avatarHue ?? 280} size={40} src={a.avatarUrl} />
                <View style={styles.who}>
                  <Text numberOfLines={1} style={styles.name}>
                    {name}
                  </Text>
                  {a.username && (
                    <Text numberOfLines={1} style={styles.handle}>
                      @{a.username}
                    </Text>
                  )}
                </View>
                {mine ? (
                  <View style={styles.active}>
                    <Check size={14} color={palette.accent} />
                    <Text style={styles.activeText}>ACTIVE</Text>
                  </View>
                ) : (
                  <>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Switch to ${name}`}
                      disabled={!!switching}
                      onPress={() => void change(a)}
                      style={[styles.switch, !!switching && styles.off]}
                    >
                      {switching === a.userId ? <ActivityIndicator size="small" color={palette.foreground} /> : <Text style={styles.switchText}>Switch</Text>}
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${name}`}
                      disabled={!!switching}
                      hitSlop={8}
                      onPress={() => void forget(a.userId)}
                      style={styles.remove}
                    >
                      <X size={14} color={palette.faint} />
                    </Pressable>
                  </>
                )}
              </View>
            );
          })}
          <Pressable accessibilityRole="button" disabled={!!switching} onPress={() => setForm(true)} style={styles.add}>
            <Plus size={18} color={palette.muted} />
            <Text style={styles.addText}>Add another account</Text>
          </Pressable>
        </View>
        <Pressable accessibilityRole="button" onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} style={styles.done}>
          <Text style={styles.doneText}>Done</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: "#000000" },
  column: { flexGrow: 1, justifyContent: "center", alignItems: "center", paddingHorizontal: 20 },
  // max-w-[360px] rounded-[28px] border border-white/10 bg-white/[0.04] p-7
  card: { width: "100%", maxWidth: 360, gap: 24, borderRadius: 28, borderWidth: 1, borderColor: "rgba(255,255,255,0.1)", backgroundColor: "rgba(255,255,255,0.04)", padding: 28 },
  head: { alignItems: "center" },
  title: { marginTop: 20, color: palette.foreground, fontFamily: family.extrabold, fontSize: 26, lineHeight: 30, letterSpacing: -0.6 },
  sub: { marginTop: 8, color: palette.muted, fontFamily: family.normal, fontSize: 13 },
  list: { gap: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 16, borderWidth: 1, borderColor: "rgba(255,255,255,0.1)", backgroundColor: "rgba(255,255,255,0.04)", paddingHorizontal: 12, paddingVertical: 10 },
  rowOn: { borderColor: "rgba(163,230,53,0.3)", backgroundColor: "rgba(163,230,53,0.06)" },
  who: { flex: 1, minWidth: 0 },
  name: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm },
  handle: { color: palette.muted, fontFamily: family.normal, fontSize: type.xs },
  active: { flexDirection: "row", alignItems: "center", gap: 4 },
  activeText: { color: palette.accent, fontFamily: family.bold, fontSize: 10, letterSpacing: 1 },
  switch: { height: 32, minWidth: 60, alignItems: "center", justifyContent: "center", borderRadius: 12, borderWidth: 1, borderColor: "rgba(255,255,255,0.1)", backgroundColor: "rgba(255,255,255,0.06)", paddingHorizontal: 12 },
  switchText: { color: palette.foreground, fontFamily: family.bold, fontSize: type.xs },
  off: { opacity: 0.5 },
  remove: { width: 28, height: 28, alignItems: "center", justifyContent: "center" },
  add: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 16, borderWidth: 1, borderStyle: "dashed", borderColor: "rgba(255,255,255,0.15)", padding: 12 },
  addText: { color: palette.muted, fontFamily: family.medium, fontSize: type.sm },
  done: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  doneText: { color: palette.muted, fontFamily: family.normal, fontSize: type.xs },
});
