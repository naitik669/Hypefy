import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Check, UserPlus, X } from "lucide-react-native";
import { formatCount } from "@hypefy/core/format";
import { requestAgo, type RequestRow } from "@hypefy/core/follow-requests";
import { supabase } from "@/supabase";
import { signedIn } from "@/auth/who";
import { Avatar } from "@/avatar";
import { SettingsHeader } from "@/settings/Header";
import { EmptyNote, NoticeStrip } from "@/settings/controls";
import { useNotice } from "@/settings/notice";
import {
  answerRequest,
  cancelRequest,
  emptyFor,
  firstTab,
  loadRequests,
  type Requests,
  type RequestsDb,
  type Tab,
} from "@/profile/requests";
import { base, palette, family } from "@/theme";

/**
 * Follow requests, both directions — the website's /requests.
 *
 * Forced by the platform, and so different here:
 *  - **Decline asks in the system's own dialog** (Alert) with the web's
 *    ConfirmDialog words; the phone has no ConfirmDialog.
 *  - **Answers are a strip at the foot**, not a toast: no app-wide toast.
 *  - **The Received/Sent row scrolls with the list**; the web's rides the
 *    hide-on-scroll header, which the phone's header does not do.
 *  - **A refused read says so** rather than drawing "No requests waiting"
 *    (src/profile/requests.ts says why).
 */
const db = supabase as unknown as RequestsDb;

type State = { kind: "loading" } | { kind: "failed" } | { kind: "ready"; rows: Requests };

async function read(): Promise<State | null> {
  try {
    const user = signedIn(await supabase.auth.getUser());
    if (!user) return null;
    return { kind: "ready", rows: await loadRequests(db, user.id) };
  } catch {
    return { kind: "failed" };
  }
}

export default function FollowRequests() {
  const { bottom } = useSafeAreaInsets();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [tab, setTab] = useState<Tab>("incoming");
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, say] = useNotice();

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const got = await read();
      if (cancelled) return;
      if (!got) {
        router.replace("/");
        return;
      }
      if (got.kind === "ready") setTab(firstTab(got.rows));
      setState(got);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const drop = (side: Tab, id: string) =>
    setState((s) =>
      s.kind === "ready" ? { kind: "ready", rows: { ...s.rows, [side]: s.rows[side].filter((r) => r.id !== id) } } : s,
    );

  const resolve = async (person: RequestRow, approve: boolean) => {
    if (busy) return;
    setBusy(person.id);
    const got = await answerRequest(db, person, approve);
    setBusy(null);
    if (got.ok) drop("incoming", person.id);
    say(got.notice, got.ok ? "success" : "error");
  };

  const askDecline = (person: RequestRow) =>
    Alert.alert(`Decline ${person.name}`, "The request goes away and they aren't told. They can ask again later.", [
      { text: "Cancel", style: "cancel" },
      { text: "Decline", onPress: () => void resolve(person, false) },
    ]);

  const cancel = async (person: RequestRow) => {
    if (busy) return;
    setBusy(person.id);
    const got = await cancelRequest(db, person);
    setBusy(null);
    if (got.ok) drop("sent", person.id);
    say(got.notice, got.ok ? "success" : "error");
  };

  if (state.kind !== "ready") {
    return (
      <View style={base.screen}>
        <SettingsHeader title="Follow requests" />
        {state.kind === "loading" ? (
          <View style={base.centre}>
            <ActivityIndicator color={palette.muted} />
          </View>
        ) : (
          <EmptyNote icon={UserPlus} title="Couldn't load your requests" text="Check your connection and try again." />
        )}
      </View>
    );
  }

  const rows = state.rows[tab];
  const empty = emptyFor(tab);

  return (
    <View style={base.screen}>
      <SettingsHeader title="Follow requests" />
      <FlatList
        data={rows}
        keyExtractor={(r) => r.id}
        ListHeaderComponent={
          <View style={styles.tabs}>
            {(["incoming", "sent"] as Tab[]).map((t) => {
              const count = state.rows[t].length;
              const on = t === tab;
              return (
                <Pressable
                  key={t}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                  onPress={() => setTab(t)}
                  style={[styles.pill, on ? styles.pillOn : styles.pillOff]}
                >
                  <Text style={[styles.pillText, on ? styles.pillTextOn : styles.pillTextOff]}>
                    {t === "incoming" ? "Received" : "Sent"}
                    {count > 0 ? <Text style={styles.count}> {formatCount(count)}</Text> : null}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        }
        ItemSeparatorComponent={() => <View style={styles.divider} />}
        renderItem={({ item: r }) => (
          <View style={styles.row}>
            <Pressable
              accessibilityRole="link"
              disabled={!r.username}
              onPress={() => r.username && router.push({ pathname: "/u/[username]", params: { username: r.username } })}
              style={styles.who}
            >
              <Avatar name={r.name} hue={r.hue} src={r.avatarUrl} size={44} />
              <View style={styles.names}>
                <Text style={styles.name} numberOfLines={1}>
                  {r.name}
                </Text>
                <Text style={styles.handle} numberOfLines={1}>
                  {r.username ? `@${r.username} · ` : ""}
                  {requestAgo(r.at)}
                </Text>
              </View>
            </Pressable>
            {tab === "incoming" ? (
              <View style={styles.actions}>
                <Pressable
                  accessibilityRole="button"
                  disabled={busy === r.id}
                  onPress={() => void resolve(r, true)}
                  style={[styles.approve, busy === r.id && styles.dim]}
                >
                  <Check size={14} color={palette.accentInk} />
                  <Text style={styles.approveText}>Approve</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Decline ${r.name}`}
                  disabled={busy === r.id}
                  onPress={() => askDecline(r)}
                  style={[styles.decline, busy === r.id && styles.dim]}
                >
                  <X size={15} color={palette.muted} />
                </Pressable>
              </View>
            ) : (
              <Pressable
                accessibilityRole="button"
                disabled={busy === r.id}
                onPress={() => void cancel(r)}
                style={[styles.cancel, busy === r.id && styles.dim]}
              >
                <Text style={styles.cancelText}>Cancel</Text>
              </Pressable>
            )}
          </View>
        )}
        ListEmptyComponent={<EmptyNote icon={UserPlus} title={empty.title} text={empty.text} />}
        contentContainerStyle={{ paddingBottom: bottom + 24 }}
      />
      <NoticeStrip text={notice} bottom={bottom + 16} />
    </View>
  );
}

const styles = StyleSheet.create({
  // flex gap-1 border-b border/60 chrome-bar px-4 py-2
  tabs: {
    flexDirection: "row",
    gap: 4,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(42, 42, 42, 0.6)",
    backgroundColor: "rgba(10, 10, 10, 0.96)",
  },
  // rounded-pill px-3.5 py-1.5 text-xs bold
  pill: { borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6 },
  pillOn: { backgroundColor: palette.accent },
  pillOff: { backgroundColor: palette.surface },
  pillText: { fontFamily: family.bold, fontSize: 12 },
  pillTextOn: { color: palette.accentInk },
  pillTextOff: { color: palette.muted },
  count: { opacity: 0.7 },
  divider: { height: 1, backgroundColor: "rgba(42, 42, 42, 0.5)" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  who: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 12 },
  names: { minWidth: 0, flexShrink: 1 },
  name: { color: palette.foreground, fontFamily: family.semibold, fontSize: 14 },
  handle: { color: palette.muted, fontFamily: family.normal, fontSize: 12 },
  actions: { flexDirection: "row", alignItems: "center", gap: 6 },
  // h-9 rounded-pill bg-accent px-3.5 text-xs bold, gap-1
  approve: {
    height: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 999,
    backgroundColor: palette.accent,
    paddingHorizontal: 14,
  },
  approveText: { color: palette.accentInk, fontFamily: family.bold, fontSize: 12 },
  // h-9 w-9 rounded-pill border
  decline: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 999,
    borderWidth: 1,
    borderColor: palette.border,
  },
  cancel: {
    height: 36,
    justifyContent: "center",
    borderRadius: 999,
    borderWidth: 1,
    borderColor: palette.border,
    paddingHorizontal: 14,
  },
  cancelText: { color: palette.muted, fontFamily: family.bold, fontSize: 12 },
  dim: { opacity: 0.6 },
});
