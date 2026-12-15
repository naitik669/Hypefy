import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { levelOf, type ActivityPrefs, type Level, type LevelKey } from "@hypefy/core/activity-prefs";
import { supabase } from "@/supabase";
import { SettingsHeader } from "@/settings/Header";
import { LevelControl, NoticeStrip, SectionLabel, Toggle } from "@/settings/controls";
import { useNotice } from "@/settings/notice";
import {
  LEVEL_ITEMS,
  loadNotifPrefs,
  pushFailureWords,
  pushStored,
  saveLevel,
  saveMessages,
  withLevel,
} from "@/settings/prefs";
import { disablePush, enablePush, pushPermission } from "@/notifications/push";
import { reportProblem } from "@/report";
import { siteOrigin } from "@/site";
import { base, palette, type, family } from "@/theme";

/**
 * Settings → Notifications: the web's page — "This device" with the push
 * switch, then "What pings you": a level per kind (All / Highlights / Off),
 * Messages as a switch, and the web's footnote.
 *
 * The push switch is the web's native-shell branch of PushToggle: on means
 * the OS allows it AND this account has a device row; turning it off
 * removes the rows, as the web's does. "Saved"/"Couldn't save" is a strip
 * at the foot, not a toast (see NoticeStrip).
 */
export default function NotificationSettings() {
  const insets = useSafeAreaInsets();
  const [userId, setUserId] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<ActivityPrefs | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [push, setPush] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushError, setPushError] = useState<string | null>(null);
  const [notice, say] = useNotice();

  type Loaded = { userId: string; prefs: ActivityPrefs; push: boolean } | null;

  /** Reads only; nothing is set until the answer is in (see the effect). */
  const read = useCallback(async (): Promise<Loaded> => {
    const res = await supabase.auth.getUser();
    const id = res.data.user?.id ?? null;
    if (!id) return null;
    try {
      const prefs = await loadNotifPrefs(supabase);
      const [perm, stored] = await Promise.all([pushPermission(), pushStored(supabase, id)]);
      return { userId: id, prefs, push: perm === "granted" && stored };
    } catch {
      return null;
    }
  }, []);

  const apply = useCallback((result: Loaded) => {
    if (!result) {
      setFailed(true);
      return;
    }
    setUserId(result.userId);
    setPrefs(result.prefs);
    setPush(result.push);
  }, []);

  const retry = useCallback(async () => {
    setFailed(false);
    apply(await read());
  }, [read, apply]);

  useEffect(() => {
    let live = true;
    void (async () => {
      const result = await read();
      if (live) apply(result);
    })();
    return () => {
      live = false;
    };
  }, [read, apply]);

  async function setLevel(key: LevelKey, level: Level) {
    if (!prefs) return;
    const before = prefs;
    setPrefs(withLevel(prefs, key, level));
    setSaving(key);
    const saved = await saveLevel(supabase, key, level);
    setSaving(null);
    if (!saved) {
      setPrefs(before);
      say("Couldn't save, try again", "error");
      return;
    }
    // The server's copy is the truth, and carries what another device changed.
    if (Object.keys(saved).length > 0) setPrefs(saved);
  }

  async function setMessages(on: boolean) {
    if (!prefs) return;
    const before = prefs;
    setPrefs({ ...prefs, messages: on });
    setSaving("messages");
    const saved = await saveMessages(supabase, on);
    setSaving(null);
    if (!saved) {
      setPrefs(before);
      say("Couldn't save, try again", "error");
      return;
    }
    if (Object.keys(saved).length > 0) setPrefs(saved);
  }

  async function togglePush(next: boolean) {
    if (pushBusy || !userId) return;
    setPushBusy(true);
    setPushError(null);
    try {
      if (next) {
        // The reason a device cannot register goes to the crash relay too:
        // only a device can say why (see notifications/register.ts).
        const result = await enablePush(supabase as never, userId, (stage, reason) =>
          reportProblem(siteOrigin(), `push ${stage}: ${reason}`),
        );
        if (result === "registered") setPush(true);
        else setPushError(pushFailureWords(result));
      } else {
        await disablePush(supabase as never, userId);
        setPush(false);
      }
    } catch {
      setPushError("Couldn't register this device for notifications.");
    } finally {
      setPushBusy(false);
    }
  }

  return (
    <View style={base.screen}>
      <SettingsHeader title="Notifications" />
      {failed ? (
        <View style={styles.failed}>
          <Text style={base.title}>Couldn&apos;t load your notification settings</Text>
          <Pressable accessibilityRole="button" onPress={() => void retry()} style={styles.retry}>
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </View>
      ) : !prefs ? (
        <ActivityIndicator style={styles.loading} color={palette.faint} />
      ) : (
        <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 40 }]}>
          <View>
            <SectionLabel>This device</SectionLabel>
            <Toggle
              label="Push notifications"
              sub="Get pinged on this device even when Hypefy is closed"
              checked={push}
              onChange={(v) => void togglePush(v)}
              disabled={pushBusy}
            />
            {pushError ? <Text style={styles.error}>{pushError}</Text> : null}
          </View>

          <View>
            <SectionLabel>What pings you</SectionLabel>
            {LEVEL_ITEMS.map((item) => (
              <View key={item.key} style={[styles.levelRow, saving === item.key && styles.saving]}>
                <View style={styles.flex}>
                  <Text style={styles.label}>{item.label}</Text>
                  <Text style={styles.sub}>{item.sub}</Text>
                </View>
                <LevelControl
                  label={item.label}
                  level={levelOf(prefs, item.key)}
                  onChange={(level) => void setLevel(item.key, level)}
                />
              </View>
            ))}
            <Toggle
              label="Messages"
              sub="New direct messages and group chats"
              checked={prefs.messages !== false}
              onChange={(v) => void setMessages(v)}
              disabled={saving === "messages"}
            />
            <Text style={styles.foot}>
              Highlights keeps only people you follow. Off hides that kind from Activity and stops its pings.
            </Text>
          </View>
        </ScrollView>
      )}
      <NoticeStrip text={notice} bottom={insets.bottom + 16} />
    </View>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 16, paddingTop: 12, gap: 24 },
  loading: { marginTop: 48 },
  failed: { alignItems: "center", gap: 16, paddingHorizontal: 24, paddingTop: 60 },
  retry: { borderRadius: 999, borderWidth: 1, borderColor: palette.border, paddingHorizontal: 20, minHeight: 40, justifyContent: "center" },
  retryText: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm },
  error: { paddingHorizontal: 8, color: palette.danger, fontFamily: family.normal, fontSize: type.xs },
  levelRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 8, paddingVertical: 12 },
  saving: { opacity: 0.6 },
  flex: { flex: 1, minWidth: 0 },
  label: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm },
  sub: { color: palette.muted, fontFamily: family.normal, fontSize: type.xs },
  foot: { marginTop: 12, paddingHorizontal: 8, color: palette.faint, fontFamily: family.normal, fontSize: type.xs },
});
