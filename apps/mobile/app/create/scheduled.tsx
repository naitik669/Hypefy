import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Image } from "expo-image";
import { CalendarClock, ImageIcon, Trash2 } from "lucide-react-native";
import { supabase } from "@/supabase";
import { signedIn } from "@/auth/who";
import { SettingsHeader } from "@/settings/Header";
import { EmptyNote, NoticeStrip } from "@/settings/controls";
import { useNotice } from "@/settings/notice";
import { undoable } from "@/comments/actions";
import {
  CANCELLED,
  EMPTY,
  cancelScheduled,
  loadScheduled,
  soonestFirst,
  titleOf,
  whenLabel,
  type Scheduled,
  type ScheduledDb,
} from "@/create/scheduled";
import { base, palette, family } from "@/theme";

/**
 * Scheduled — the website's /create/scheduled: posts and Shots waiting to go
 * out, soonest first, each cancellable with Undo.
 *
 * Forced by the platform, and so different here:
 *  - **Undo is a strip at the foot** for the web toast's (UNDO_MS with an
 *    action); no app-wide toast on the phone. The cancel is held, as on the
 *    web, and run when the screen closes, as the web runs it on pagehide.
 *  - **A refused read says so** rather than "Nothing scheduled"
 *    (src/create/scheduled.ts says why).
 *
 * The empty words are the web's ("Schedule a post from the composer"). The
 * phone's composer cannot schedule yet, so on the phone they are a promise
 * the website keeps; posts scheduled there show and cancel here.
 */
const db = supabase as unknown as ScheduledDb;

type State = { kind: "loading" } | { kind: "failed" } | { kind: "ready"; list: Scheduled[] };

export default function ScheduledScreen() {
  const { bottom } = useSafeAreaInsets();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [notice, say] = useNotice();
  const [undo, setUndo] = useState<{ item: Scheduled; cancel: () => void } | null>(null);
  /** A cancel still inside its Undo window, run when the screen closes. */
  const pending = useRef<{ flush: () => void } | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const user = signedIn(await supabase.auth.getUser());
        if (!user) {
          if (!cancelled) router.replace("/");
          return;
        }
        const list = await loadScheduled(db, user.id);
        if (!cancelled) setState({ kind: "ready", list });
      } catch {
        if (!cancelled) setState({ kind: "failed" });
      }
    })();
    // The "in 5m" half moves on, as it would on a web reload.
    const tick = setInterval(() => setNow(Date.now()), 60_000);
    return () => {
      cancelled = true;
      clearInterval(tick);
      pending.current?.flush();
    };
  }, []);

  const setList = (fn: (l: Scheduled[]) => Scheduled[]) =>
    setState((s) => (s.kind === "ready" ? { ...s, list: fn(s.list) } : s));

  /** Put a cancelled one back where it was: the list is soonest first. */
  const putBack = (item: Scheduled) => setList((l) => soonestFirst([...l.filter((p) => p.id !== item.id), item]));

  const cancel = (item: Scheduled) => {
    pending.current?.flush();
    setList((l) => l.filter((p) => p.id !== item.id));
    const held = undoable(async () => {
      pending.current = null;
      setUndo((u) => (u?.item.id === item.id ? null : u));
      const problem = await cancelScheduled(db, item);
      if (problem) {
        putBack(item);
        say(problem, "error");
      }
    });
    pending.current = held;
    setUndo({ item, cancel: held.cancel });
  };

  if (state.kind !== "ready") {
    return (
      <View style={base.screen}>
        <SettingsHeader title="Scheduled" />
        {state.kind === "loading" ? (
          <View style={base.centre}>
            <ActivityIndicator color={palette.muted} />
          </View>
        ) : (
          <EmptyNote icon={CalendarClock} title="Couldn't load what you scheduled" text="Check your connection and try again." />
        )}
      </View>
    );
  }

  return (
    <View style={base.screen}>
      <SettingsHeader title="Scheduled" />
      {state.list.length === 0 ? (
        <EmptyNote icon={CalendarClock} title={EMPTY.title} text={EMPTY.text} />
      ) : (
        // flex flex-col gap-2 px-4 pt-2 pb-10
        <ScrollView contentContainerStyle={[styles.list, { paddingBottom: bottom + 40 }]}>
          {state.list.map((p) => (
            <View key={p.id} style={styles.row}>
              <View style={styles.thumb}>
                {p.image ? (
                  <Image source={{ uri: p.image }} style={StyleSheet.absoluteFill} contentFit="cover" />
                ) : (
                  <ImageIcon size={18} color={palette.faint} />
                )}
              </View>
              <View style={styles.words}>
                <Text style={styles.title} numberOfLines={1}>
                  {titleOf(p)}
                </Text>
                <View style={styles.whenRow}>
                  <CalendarClock size={12} color={palette.accent} />
                  <Text style={styles.when} numberOfLines={1}>
                    {whenLabel(p.scheduledAt, now)}
                  </Text>
                </View>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cancel scheduled post"
                onPress={() => cancel(p)}
                style={styles.bin}
              >
                <Trash2 size={16} color={palette.muted} />
              </Pressable>
            </View>
          ))}
        </ScrollView>
      )}

      {undo ? (
        <View style={[styles.strip, { bottom: bottom + 16 }]}>
          <View style={styles.stripWords}>
            <Text style={styles.stripText} numberOfLines={1}>
              {CANCELLED}
            </Text>
            <Text style={styles.stripDetail} numberOfLines={1}>
              {titleOf(undo.item)}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => {
              undo.cancel();
              pending.current = null;
              putBack(undo.item);
              setUndo(null);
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

const styles = StyleSheet.create({
  list: { gap: 8, paddingHorizontal: 16, paddingTop: 8 },
  // flex items-center gap-3 rounded-2xl bg-surface px-3.5 py-3
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 16,
    backgroundColor: palette.surface,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  // h-12 w-12 rounded-lg bg-elevated
  thumb: {
    width: 48,
    height: 48,
    borderRadius: 8,
    overflow: "hidden",
    backgroundColor: palette.elevated,
    alignItems: "center",
    justifyContent: "center",
  },
  words: { flex: 1, minWidth: 0 },
  // text-sm font-medium
  title: { color: palette.foreground, fontFamily: family.medium, fontSize: 14 },
  // flex items-center gap-1.5 text-xs text-muted
  whenRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2 },
  when: { flexShrink: 1, color: palette.muted, fontFamily: family.normal, fontSize: 12 },
  // h-9 w-9 rounded-full
  bin: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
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
  stripWords: { flexShrink: 1, minWidth: 0 },
  stripText: { color: palette.foreground, fontFamily: family.semibold, fontSize: 12 },
  stripDetail: { color: palette.muted, fontFamily: family.normal, fontSize: 11 },
  stripAction: { color: palette.accent, fontFamily: family.bold, fontSize: 12 },
});
