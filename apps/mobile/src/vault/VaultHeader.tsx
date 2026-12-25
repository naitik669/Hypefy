import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { Check, Eye, EyeOff, LockOpen, MoreHorizontal, Plus, Users } from "lucide-react-native";
import type { ChatLevel } from "@hypefy/core/chat-lock";
import { Avatar } from "@/avatar";
import { Sheet } from "@/library/Sheet";
import { inboxTitle, type InboxRow } from "@/messages/load";
import { SettingsHeader } from "@/settings/Header";
import type { NoticeKind } from "@/settings/notice";
import { supabase } from "@/supabase";
import { family, palette, type } from "@/theme";
import { JOBS, jobFor, moveChats, type Job, type LockedLevel } from "./api";
import { MenuRow } from "./MenuRow";

const ICON = { add: Plus, hide: EyeOff, unhide: Eye, unlock: LockOpen };

/**
 * The header of Locked chats and of the Vault, with the three dots: several
 * chats moved at once, and chats brought in that are not in this list yet.
 * The web's VaultHeader.
 */
export function VaultHeader({
  level,
  here,
  outside,
  onMoved,
  say,
}: {
  level: LockedLevel;
  here: InboxRow[];
  /** Chats that could be brought in: not locked for Locked chats; not hidden for the Vault. */
  outside: InboxRow[];
  onMoved: (to: ChatLevel) => void;
  say: (text: string, kind?: NoticeKind) => void;
}) {
  const [menu, setMenu] = useState(false);
  const [job, setJob] = useState<Job | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const spec = job ? jobFor(job, level) : null;
  const title = level === "locked" ? "Locked chats" : "Vault";

  function toggle(id: string) {
    setPicked((was) => {
      const next = new Set(was);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  async function apply() {
    if (!spec || picked.size === 0 || busy) return;
    setBusy(true);
    const { moved, refusal } = await moveChats(supabase as never, [...picked], spec.to).catch(() => ({
      moved: 0,
      refusal: "Couldn't move that chat.",
    }));
    setBusy(false);
    setJob(null);
    if (moved > 0) onMoved(spec.to);
    if (refusal) say(refusal, "error");
    else say(`${moved} ${moved === 1 ? "chat" : "chats"} ${spec.done}`, "success");
  }

  return (
    <>
      <SettingsHeader
        title={title}
        right={
          <Pressable accessibilityRole="button" accessibilityLabel="More options" onPress={() => setMenu(true)} style={styles.dots}>
            <MoreHorizontal size={22} color={palette.foreground} />
          </Pressable>
        }
      />
      <Sheet open={menu} onClose={() => setMenu(false)} title={title}>
        {JOBS[level].map((j) => {
          const Icon = ICON[j];
          return (
            <MenuRow
              key={j}
              icon={<Icon size={18} color={palette.muted} />}
              label={jobFor(j, level).menu}
              disabled={(j === "add" ? outside : here).length === 0}
              onPress={() => {
                setMenu(false);
                setPicked(new Set());
                setJob(j);
              }}
            />
          );
        })}
      </Sheet>
      <Sheet
        open={job !== null}
        onClose={() => !busy && setJob(null)}
        title={spec?.title ?? ""}
        footer={
          <Pressable
            accessibilityRole="button"
            disabled={picked.size === 0 || busy}
            onPress={() => void apply()}
            style={[styles.go, (picked.size === 0 || busy) && styles.off]}
          >
            {busy && <ActivityIndicator size="small" color={palette.accentInk} />}
            <Text style={styles.goText}>
              {picked.size === 0 ? "Choose chats" : `${spec?.verb} ${picked.size} ${picked.size === 1 ? "chat" : "chats"}`}
            </Text>
          </Pressable>
        }
      >
        {(job === "add" ? outside : here).map((r) => {
          const on = picked.has(r.id);
          const name = inboxTitle(r);
          return (
            <Pressable
              key={r.id}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={name}
              onPress={() => toggle(r.id)}
              style={styles.chat}
            >
              {r.type === "group" ? (
                <View style={styles.group}>
                  <Users size={17} color={palette.muted} />
                </View>
              ) : (
                <Avatar name={name} hue={r.other?.avatar_hue ?? 200} size={40} src={r.other?.avatar_url} />
              )}
              <Text style={styles.name} numberOfLines={1}>
                {name}
              </Text>
              <View style={[styles.tick, on && styles.tickOn]}>
                {on && <Check size={14} strokeWidth={3} color={palette.accentInk} />}
              </View>
            </Pressable>
          );
        })}
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  dots: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  chat: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 12, paddingHorizontal: 8, paddingVertical: 10 },
  group: { width: 40, height: 40, borderRadius: 12, backgroundColor: palette.surface, alignItems: "center", justifyContent: "center" },
  name: { flex: 1, minWidth: 0, color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm },
  tick: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    alignItems: "center",
    justifyContent: "center",
  },
  tickOn: { borderColor: palette.accent, backgroundColor: palette.accent },
  go: {
    height: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 16,
    backgroundColor: palette.accent,
  },
  goText: { color: palette.accentInk, fontFamily: family.extrabold, fontSize: type.sm },
  off: { opacity: 0.4 },
});
