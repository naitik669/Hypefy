import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Check, Plus, Star, X } from "lucide-react-native";
import { supabase } from "@/supabase";
import { signedIn } from "@/auth/who";
import { Avatar } from "@/avatar";
import { SettingsHeader } from "@/settings/Header";
import { EmptyNote, NoticeStrip } from "@/settings/controls";
import { useNotice } from "@/settings/notice";
import { UNDO_MS } from "@/comments/actions";
import {
  BLURB,
  EMPTY,
  addHyper,
  loadHypers,
  loadSuggestions,
  removeHyper,
  unlisted,
  type HypePerson,
  type HypersDb,
} from "@/profile/hypers";
import { base, palette, family } from "@/theme";

/**
 * Hype buddies — the website's /hypers: your list, then people you already
 * know to add. Removing re-adds on Undo, as on the web (nothing is destroyed
 * by taking someone off a private list).
 *
 * Forced by the platform, and so different here:
 *  - **Answers and Undo are a strip at the foot** for the web toast's own
 *    times (UNDO_MS with an action); no app-wide toast on the phone.
 *  - **A refused read says so** rather than "No Hype buddies yet"
 *    (src/profile/hypers.ts says why).
 */
const db = supabase as unknown as HypersDb;

type State =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "ready"; viewerId: string; rows: HypePerson[]; suggestions: HypePerson[] | null };

export default function Hypers() {
  const { bottom } = useSafeAreaInsets();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [pending, setPending] = useState<string | null>(null);
  const [notice, say] = useNotice();
  const [undo, setUndo] = useState<HypePerson | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      let viewerId: string;
      let rows: HypePerson[];
      try {
        const user = signedIn(await supabase.auth.getUser());
        if (!user) {
          if (!cancelled) router.replace("/");
          return;
        }
        viewerId = user.id;
        rows = await loadHypers(db, viewerId);
      } catch {
        if (!cancelled) setState({ kind: "failed" });
        return;
      }
      if (cancelled) return;
      setState({ kind: "ready", viewerId, rows, suggestions: null });
      const suggestions = await loadSuggestions(db, viewerId).catch(() => []);
      if (!cancelled) setState((s) => (s.kind === "ready" ? { ...s, suggestions } : s));
    })();
    return () => {
      cancelled = true;
      if (undoTimer.current) clearTimeout(undoTimer.current);
    };
  }, []);

  const setRows = (fn: (rows: HypePerson[]) => HypePerson[]) =>
    setState((s) => (s.kind === "ready" ? { ...s, rows: fn(s.rows) } : s));

  const hideUndo = () => {
    if (undoTimer.current) clearTimeout(undoTimer.current);
    undoTimer.current = null;
    setUndo(null);
  };

  const add = async (person: HypePerson) => {
    if (pending || state.kind !== "ready") return;
    setPending(person.id);
    const problem = await addHyper(db, state.viewerId, person);
    setPending(null);
    if (problem) {
      say(problem, "error");
      return;
    }
    setRows((rows) => [person, ...rows.filter((r) => r.id !== person.id)]);
  };

  const remove = async (person: HypePerson) => {
    if (pending || state.kind !== "ready") return;
    setPending(person.id);
    const problem = await removeHyper(db, state.viewerId, person);
    setPending(null);
    if (problem) {
      say(problem, "error");
      return;
    }
    setRows((rows) => rows.filter((r) => r.id !== person.id));
    hideUndo();
    setUndo(person);
    undoTimer.current = setTimeout(() => setUndo(null), UNDO_MS);
  };

  if (state.kind !== "ready") {
    return (
      <View style={base.screen}>
        <SettingsHeader title="Hype buddies" />
        {state.kind === "loading" ? (
          <View style={base.centre}>
            <ActivityIndicator color={palette.muted} />
          </View>
        ) : (
          <EmptyNote icon={Star} title="Couldn't load your Hype buddies" text="Check your connection and try again." />
        )}
      </View>
    );
  }

  const others = unlisted(state.suggestions ?? [], state.rows);
  const open = (p: HypePerson) =>
    p.username && router.push({ pathname: "/u/[username]", params: { username: p.username } });

  return (
    <View style={base.screen}>
      <SettingsHeader title="Hype buddies" />
      <ScrollView contentContainerStyle={{ paddingBottom: bottom + 32 }}>
        <Text style={styles.blurb}>{BLURB}</Text>

        {state.rows.length === 0 ? (
          <EmptyNote icon={Star} title={EMPTY.title} text={EMPTY.text} />
        ) : (
          <View style={styles.group}>
            {state.rows.map((r, i) => (
              <View key={r.id} style={[styles.row, i > 0 && styles.divided]}>
                <Pressable accessibilityRole="link" disabled={!r.username} onPress={() => open(r)} style={styles.who}>
                  <Avatar name={r.name} hue={r.hue} src={r.avatarUrl} size={44} />
                  <Names person={r} />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${r.name}`}
                  disabled={pending === r.id}
                  onPress={() => void remove(r)}
                  style={[styles.removeBtn, pending === r.id && styles.dim]}
                >
                  <X size={14} color={palette.muted} />
                  <Text style={styles.removeText}>Remove</Text>
                </Pressable>
              </View>
            ))}
          </View>
        )}

        {others.length > 0 ? (
          <>
            <Text style={styles.kicker}>SUGGESTED</Text>
            <View style={styles.group}>
              {others.map((p, i) => (
                <View key={p.id} style={[styles.row, i > 0 && styles.divided]}>
                  <Pressable accessibilityRole="link" disabled={!p.username} onPress={() => open(p)} style={styles.who}>
                    <Avatar name={p.name} hue={p.hue} src={p.avatarUrl} size={40} />
                    <Names person={p} />
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    disabled={pending === p.id}
                    onPress={() => void add(p)}
                    style={[styles.addBtn, pending === p.id && styles.dim]}
                  >
                    {pending === p.id ? (
                      <Check size={14} color={palette.accentInk} />
                    ) : (
                      <Plus size={14} color={palette.accentInk} />
                    )}
                    <Text style={styles.addText}>Add</Text>
                  </Pressable>
                </View>
              ))}
            </View>
          </>
        ) : null}
      </ScrollView>

      {undo ? (
        <View style={[styles.strip, { bottom: bottom + 16 }]}>
          <Text style={styles.stripText} numberOfLines={1}>
            Removed {undo.name}
          </Text>
          <Pressable
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => {
              const person = undo;
              hideUndo();
              void add(person);
            }}
          >
            <Text style={styles.stripAction}>Undo</Text>
          </Pressable>
        </View>
      ) : (
        <NoticeStrip text={notice} bottom={bottom + 16} />
      )}
    </View>
  );
}

function Names({ person }: { person: HypePerson }) {
  return (
    <View style={styles.names}>
      <Text style={styles.name} numberOfLines={1}>
        {person.name}
      </Text>
      {person.username ? (
        <Text style={styles.handle} numberOfLines={1}>
          @{person.username}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // px-4 pb-3 pt-3 text-xs leading-relaxed text-muted
  blurb: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    color: palette.muted,
    fontFamily: family.normal,
    fontSize: 12,
    lineHeight: 19.5,
  },
  // divide-y divide-border/50 border-y border-border/50
  group: { borderTopWidth: 1, borderBottomWidth: 1, borderColor: "rgba(42, 42, 42, 0.5)" },
  divided: { borderTopWidth: 1, borderTopColor: "rgba(42, 42, 42, 0.5)" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  who: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 12 },
  names: { minWidth: 0, flexShrink: 1 },
  name: { color: palette.foreground, fontFamily: family.semibold, fontSize: 14 },
  handle: { color: palette.muted, fontFamily: family.normal, fontSize: 12 },
  // h-9 rounded-pill border px-3 text-xs bold text-muted, gap-1
  removeBtn: {
    height: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: palette.border,
    paddingHorizontal: 12,
  },
  removeText: { color: palette.muted, fontFamily: family.bold, fontSize: 12 },
  addBtn: {
    height: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 999,
    backgroundColor: palette.accent,
    paddingHorizontal: 12,
  },
  addText: { color: palette.accentInk, fontFamily: family.bold, fontSize: 12 },
  dim: { opacity: 0.6 },
  // px-4 pb-2 pt-6 text-xs bold uppercase tracking-wide text-faint
  kicker: {
    paddingHorizontal: 16,
    paddingTop: 24,
    paddingBottom: 8,
    color: palette.faint,
    fontFamily: family.bold,
    fontSize: 12,
    letterSpacing: 0.3,
  },
  strip: {
    position: "absolute",
    alignSelf: "center",
    maxWidth: "90%",
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 999,
    backgroundColor: palette.elevated,
    borderWidth: 1,
    borderColor: palette.border,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  stripText: { flexShrink: 1, color: palette.foreground, fontFamily: family.semibold, fontSize: 12 },
  stripAction: { color: palette.accent, fontFamily: family.bold, fontSize: 12 },
});
