import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ban, VolumeX } from "lucide-react-native";
import { QUIET_COPY } from "@hypefy/core/feed-quiet";
import { supabase } from "@/supabase";
import { SettingsHeader } from "@/settings/Header";
import { Chooser, EmptyNote, NoticeStrip, SectionLabel, Toggle } from "@/settings/controls";
import { useNotice } from "@/settings/notice";
import {
  loadBlocked,
  loadMuted,
  loadPrivacy,
  savePrivacy,
  unblock,
  unmute,
  type DmPrivacy,
  type MentionPrivacy,
  type PersonRow,
  type PrivacyPatch,
  type PrivacyState,
} from "@/settings/prefs";
import { AppLockCard } from "@/applock/AppLockCard";
import { ChatLockCard } from "@/vault/ChatLockCard";
import { Avatar } from "@/avatar";
import { base, palette, type, family } from "@/theme";

/**
 * Settings → Privacy: the web's page, top to bottom — the four account
 * switches, who can message you, who can notify you by mentioning you,
 * blocked accounts and muted accounts, in the web's words.
 *
 * Where this differs from the web, and why:
 *  - **No "Security" pointer row.** It leads to the web's Security page
 *    (two-factor, devices), which this app does not have yet. A row that
 *    goes nowhere is worse than none; it comes back with that screen.
 *  - **No App lock.** The web's is a PIN screen over the whole site; the
 *    phone has no such screen yet. Chat lock is here (src/vault).
 *  - **Confirming an unblock** uses the system dialog: the phone has no
 *    in-app ConfirmDialog. Same title, words and button.
 *  - "Saved" is a strip at the foot, not a toast (see NoticeStrip).
 */
export default function PrivacySettings() {
  const insets = useSafeAreaInsets();
  const [userId, setUserId] = useState<string | null>(null);
  const [state, setState] = useState<PrivacyState | null>(null);
  const [failed, setFailed] = useState(false);
  /** Which single control is mid-save, not a panel-wide freeze — the web's rule. */
  const [pending, setPending] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<PersonRow[] | null>(null);
  const [muted, setMuted] = useState<PersonRow[] | null>(null);
  const [busyRow, setBusyRow] = useState<string | null>(null);
  const [notice, say] = useNotice();

  type Loaded = { userId: string; state: PrivacyState } | null;

  /** Reads only; nothing is set until the answer is in (see the effect). */
  const read = useCallback(async (): Promise<Loaded> => {
    const res = await supabase.auth.getUser();
    const id = res.data.user?.id ?? null;
    if (!id) return null;
    try {
      return { userId: id, state: await loadPrivacy(supabase, id) };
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
    setState(result.state);
    // The lists fail on their own: a broken list is an empty one with a log,
    // not a Privacy page that will not open.
    loadBlocked(supabase, result.userId).then(setBlocked, () => setBlocked([]));
    loadMuted(supabase, result.userId).then(setMuted, () => setMuted([]));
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

  /** Flip at once, save, and flip back if it did not save — the web's order. */
  async function save<K extends keyof PrivacyState>(key: string, field: K, next: PrivacyState[K], patch: PrivacyPatch) {
    if (!userId || !state) return;
    const before = state[field];
    setState((s) => (s ? { ...s, [field]: next } : s));
    setPending(key);
    const ok = await savePrivacy(supabase, userId, patch);
    setPending(null);
    if (ok) {
      say("Saved", "success");
    } else {
      setState((s) => (s ? { ...s, [field]: before } : s));
      say("Couldn't save, try again", "error");
    }
  }

  function askUnblock(row: PersonRow) {
    const who = row.username ? `@${row.username}` : row.name;
    // Unblocking lets them reach you again at once, and they aren't told.
    Alert.alert(`Unblock ${who}`, "They'll be able to find you, message you and see your posts again. They aren't told either way.", [
      { text: "Cancel", style: "cancel" },
      { text: "Unblock", onPress: () => void doUnblock(row, who) },
    ]);
  }

  async function doUnblock(row: PersonRow, who: string) {
    if (busyRow) return;
    setBusyRow(row.id);
    if (await unblock(supabase, row.id)) {
      setBlocked((prev) => (prev ?? []).filter((r) => r.id !== row.id));
      say(`Unblocked ${who}`, "success");
    } else {
      say("Couldn't unblock, try again", "error");
    }
    setBusyRow(null);
  }

  async function doUnmute(row: PersonRow) {
    if (busyRow || !userId) return;
    setBusyRow(row.id);
    if (await unmute(supabase, userId, row.userId)) {
      setMuted((prev) => (prev ?? []).filter((r) => r.userId !== row.userId));
      say(QUIET_COPY.unmuted(row.username ? `@${row.username}` : row.name), "success");
    } else {
      say("Couldn't unmute, try again", "error");
    }
    setBusyRow(null);
  }

  return (
    <View style={base.screen}>
      <SettingsHeader title="Privacy" />
      {failed ? (
        <View style={styles.failed}>
          <Text style={base.title}>Couldn&apos;t load your privacy settings</Text>
          <Pressable accessibilityRole="button" onPress={() => void retry()} style={styles.retry}>
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </View>
      ) : !state ? (
        <ActivityIndicator style={styles.loading} color={palette.faint} />
      ) : (
        <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 40 }]}>
          <View>
            <SectionLabel>Account</SectionLabel>
            <Toggle
              label="Private account"
              sub="Only your followers can see your posts and Shots"
              checked={state.isPrivate}
              onChange={(v) => void save("private", "isPrivate", v, { is_private: v })}
              disabled={pending === "private"}
            />
            <View style={styles.mt2}>
              <Toggle
                label="Show activity status"
                sub="Let others see when you're online and your last active time"
                checked={state.showActivity}
                onChange={(v) => void save("activity", "showActivity", v, { show_activity: v })}
                disabled={pending === "activity"}
              />
            </View>
            <View style={styles.mt2}>
              <Toggle
                label="Show my name when I hype"
                sub="Let people you both know see that you hyped a post or Shot. Your hypes still count either way."
                checked={state.showHypes}
                onChange={(v) => void save("hypes", "showHypes", v, { show_hypes: v })}
                disabled={pending === "hypes"}
              />
            </View>
            <View style={styles.mt2}>
              <Toggle
                label="Hide read receipts"
                sub="Don't let people see when you've read their messages"
                checked={state.hideReadReceipts}
                onChange={(v) => void save("receipts", "hideReadReceipts", v, { hide_read_receipts: v })}
                disabled={pending === "receipts"}
              />
            </View>
          </View>

          <Chooser<DmPrivacy>
            title="Who can message you"
            value={state.dmPrivacy}
            busy={pending === "dm"}
            onPick={(v) => void save("dm", "dmPrivacy", v, { dm_privacy: v })}
            options={[
              { value: "everyone", label: "Everyone", sub: "Strangers land in Requests until you approve" },
              { value: "following", label: "People you follow", sub: "Only accounts you follow can start a chat" },
            ]}
          />

          <Chooser<MentionPrivacy>
            title="Who can notify you by mentioning you"
            value={state.mentionPrivacy}
            busy={pending === "mention"}
            onPick={(v) => void save("mention", "mentionPrivacy", v, { mention_privacy: v })}
            options={[
              { value: "everyone", label: "Everyone", sub: "Anyone who writes @you sends you a notification" },
              { value: "following", label: "People you follow", sub: "Only from accounts you follow" },
              { value: "nobody", label: "No one", sub: "You are never notified about a mention" },
            ]}
          />

          <View style={styles.section}>
            <AppLockCard say={say} />
          </View>

          <View style={styles.section}>
            <ChatLockCard say={say} />
          </View>

          <View style={styles.section}>
            <SectionLabel>Blocked accounts</SectionLabel>
            <People
              rows={blocked}
              action="Unblock"
              busyRow={busyRow}
              onAction={askUnblock}
              empty={
                <EmptyNote
                  icon={Ban}
                  title="Nobody blocked"
                  text="Block someone from their profile or a post's ⋯ menu, they land here."
                />
              }
            />
          </View>

          <View style={styles.section}>
            <SectionLabel>Muted accounts</SectionLabel>
            <People
              rows={muted}
              action="Unmute"
              busyRow={busyRow}
              onAction={(r) => void doUnmute(r)}
              empty={
                <EmptyNote
                  icon={VolumeX}
                  title="Nobody muted"
                  text="Mute someone from their profile or a post's ⋯ menu. Their posts leave your feed and they aren't told."
                />
              }
            />
          </View>
        </ScrollView>
      )}
      <NoticeStrip text={notice} bottom={insets.bottom + 16} />
    </View>
  );
}

/** The web's BlockedList / MutedList rows: a 40 photo, name over handle, an 88-wide button. */
function People({
  rows,
  action,
  busyRow,
  onAction,
  empty,
}: {
  rows: PersonRow[] | null;
  action: string;
  busyRow: string | null;
  onAction: (row: PersonRow) => void;
  empty: React.ReactNode;
}) {
  if (rows === null) {
    return (
      <View style={styles.skeleton}>
        {[0, 1].map((i) => (
          <View key={i} style={styles.skeletonRow}>
            <View style={styles.skeletonAvatar} />
            <View style={styles.skeletonLine} />
          </View>
        ))}
      </View>
    );
  }
  if (rows.length === 0) return <>{empty}</>;
  return (
    <View>
      {rows.map((r) => (
        <View key={r.id} style={styles.person}>
          <Avatar name={r.name} hue={r.hue} size={40} src={r.avatarUrl} />
          <View style={styles.flex}>
            <Text style={styles.name} numberOfLines={1}>
              {r.name}
            </Text>
            {r.username ? (
              <Text style={styles.handle} numberOfLines={1}>
                @{r.username}
              </Text>
            ) : null}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${action} ${r.username ? `@${r.username}` : r.name}`}
            disabled={busyRow === r.id}
            onPress={() => onAction(r)}
            style={[styles.rowButton, busyRow === r.id && styles.dim]}
          >
            {busyRow === r.id ? (
              <ActivityIndicator size="small" color={palette.foreground} />
            ) : (
              <Text style={styles.rowButtonText}>{action}</Text>
            )}
          </Pressable>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 16, paddingTop: 16, gap: 24 },
  section: { marginTop: 8 },
  mt2: { marginTop: 8 },
  loading: { marginTop: 48 },
  failed: { alignItems: "center", gap: 16, paddingHorizontal: 24, paddingTop: 60 },
  retry: { borderRadius: 999, borderWidth: 1, borderColor: palette.border, paddingHorizontal: 20, minHeight: 40, justifyContent: "center" },
  retryText: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm },

  person: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10 },
  flex: { flex: 1, minWidth: 0 },
  name: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm },
  handle: { color: palette.muted, fontFamily: family.normal, fontSize: type.xs },
  rowButton: {
    height: 36,
    minWidth: 88,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  rowButtonText: { color: palette.foreground, fontFamily: family.bold, fontSize: type.xs },
  dim: { opacity: 0.5 },

  skeleton: { gap: 12, paddingVertical: 8 },
  skeletonRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  skeletonAvatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: palette.elevated },
  skeletonLine: { width: "33%", height: 12, borderRadius: 4, backgroundColor: palette.elevated },
});
