import { Pressable, StyleSheet, Text, View } from "react-native";
import type { LucideIcon } from "lucide-react-native";
import type { Level } from "@hypefy/core/activity-prefs";
import { palette, type, family } from "@/theme";
import { Appear } from "@/motion/Appear";
import { Fade, Slide } from "@/motion/Slide";

/**
 * The web's settings controls, drawn natively: SettingToggle, the Privacy
 * page's Chooser, the Tune sheet's LevelControl, the uppercase section
 * label and the compact EmptyState.
 */

/** text-xs bold uppercase tracking-widest faint, px-1. */
export function SectionLabel({ children, gap = 4 }: { children: string; gap?: number }) {
  return <Text style={[styles.label, { marginBottom: gap }]}>{children.toUpperCase()}</Text>;
}

/**
 * The web's SettingToggle: label over sub, and a 44×24 pill with a 20px
 * white knob. Off, the pill is surface with a one-pixel ring of border
 * OUTSIDE it (Tailwind's ring-1); a React Native border draws inside, so
 * the ring is its own view one pixel larger on every side.
 */
export function Toggle({
  label,
  sub,
  checked,
  onChange,
  disabled = false,
}: {
  label: string;
  sub?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={() => onChange(!checked)}
      style={({ pressed }) => [styles.toggleRow, pressed && styles.pressed, disabled && styles.dim]}
    >
      <View style={styles.flex}>
        <Text style={styles.rowLabel}>{label}</Text>
        {sub ? <Text style={styles.rowSub}>{sub}</Text> : null}
      </View>
      <SwitchTrack on={checked} />
    </Pressable>
  );
}

/** The drawn part of a switch, for a row that carries the switch role itself: the web's SwitchTrack. */
export function SwitchTrack({ on }: { on: boolean }) {
  return (
    <View style={[styles.track, styles.trackOff]}>
      <Fade on={!on} style={styles.ring} />
      <Fade on={on} style={[StyleSheet.absoluteFill, styles.trackOn]} />
      <Slide x={on ? 22 : 2} style={styles.knob} />
    </View>
  );
}

/** One setting with a few answers, only one true at a time: the Privacy page's Chooser. */
export function Chooser<T extends string>({
  title,
  value,
  options,
  busy,
  onPick,
}: {
  title: string;
  value: T;
  options: readonly { value: T; label: string; sub: string }[];
  busy: boolean;
  onPick: (value: T) => void;
}) {
  return (
    <View>
      <SectionLabel gap={8}>{title}</SectionLabel>
      <View accessibilityRole="radiogroup" accessibilityLabel={title} style={styles.choices}>
        {options.map((opt) => {
          const on = value === opt.value;
          return (
            <Pressable
              key={opt.value}
              accessibilityRole="radio"
              accessibilityState={{ checked: on, disabled: busy }}
              disabled={busy}
              onPress={() => onPick(opt.value)}
              style={[styles.choice, on ? styles.choiceOn : styles.choiceOff, busy && styles.half]}
            >
              <View style={styles.flex}>
                <Text style={styles.rowLabel}>{opt.label}</Text>
                <Text style={styles.rowSub}>{opt.sub}</Text>
              </View>
              <View style={[styles.tick, on ? styles.tickOn : styles.tickOff]}>
                <Text style={[styles.tickText, { color: on ? palette.accentInk : "transparent" }]}>✓</Text>
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export const LEVEL_ORDER: readonly Level[] = ["all", "highlights", "off"];
export const LEVEL_LABEL: Record<Level, string> = { all: "All", highlights: "Highlights", off: "Off" };

/** The Tune sheet's three-way control: 156 wide, the chosen third a foreground slab. */
export function LevelControl({ label, level, onChange }: { label: string; level: Level; onChange: (next: Level) => void }) {
  const index = LEVEL_ORDER.indexOf(level);
  // (156 - 6) / 3: the slab is a third of the inner width.
  const third = 50;
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.levels}>
      <Slide x={3 + index * third} style={[styles.slab, { width: third }]} />
      {LEVEL_ORDER.map((l) => (
        <Pressable
          key={l}
          accessibilityRole="radio"
          accessibilityState={{ checked: level === l }}
          onPress={() => level !== l && onChange(l)}
          style={styles.levelButton}
        >
          <Text style={[styles.levelText, { color: level === l ? palette.background : palette.muted }]} numberOfLines={1}>
            {LEVEL_LABEL[l]}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

/** The web's compact EmptyState: a 48 surface chip, a bold line and a muted one. */
export function EmptyNote({ icon: Icon, title, text, full = false }: { icon: LucideIcon; title: string; text: string; full?: boolean }) {
  return (
    <View style={[styles.empty, full && styles.emptyFull]}>
      <View style={[styles.emptyChip, full && styles.emptyChipFull]}>
        <Icon size={full ? 28 : 22} color={palette.muted} />
      </View>
      <Text style={full ? styles.emptyTitleFull : styles.emptyTitle}>{title}</Text>
      <Text style={full ? styles.emptyTextFull : styles.emptyText}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  label: {
    paddingHorizontal: 4,
    color: palette.faint,
    fontFamily: family.bold,
    fontSize: type.xs,
    letterSpacing: 1.2,
  },
  flex: { flex: 1, minWidth: 0 },
  pressed: { backgroundColor: "rgba(255, 255, 255, 0.03)" },
  dim: { opacity: 0.5 },
  half: { opacity: 0.5 },

  toggleRow: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 16, paddingHorizontal: 8, paddingVertical: 12 },
  rowLabel: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm },
  rowSub: { color: palette.muted, fontFamily: family.normal, fontSize: type.xs },
  track: { width: 44, height: 24, borderRadius: 12 },
  trackOn: { borderRadius: 12, backgroundColor: palette.accent },
  trackOff: { backgroundColor: palette.surface },
  ring: { position: "absolute", left: -1, top: -1, right: -1, bottom: -1, borderRadius: 13, borderWidth: 1, borderColor: palette.border },
  knob: {
    position: "absolute",
    top: 2,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: "#ffffff",
    shadowColor: "#000000",
    shadowOpacity: 0.1,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },

  choices: { gap: 8 },
  choice: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 16, borderWidth: 1, paddingHorizontal: 16, paddingVertical: 12 },
  // border-accent/40 bg-accent/[0.06]
  choiceOn: { borderColor: "rgba(163, 230, 53, 0.4)", backgroundColor: "rgba(163, 230, 53, 0.06)" },
  choiceOff: { borderColor: palette.border, backgroundColor: palette.surface },
  tick: { width: 20, height: 20, borderRadius: 10, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  tickOn: { borderColor: palette.accent, backgroundColor: palette.accent },
  tickOff: { borderColor: palette.border },
  tickText: { fontFamily: family.bold, fontSize: 10 },

  levels: { width: 156, flexDirection: "row", borderRadius: 10, backgroundColor: palette.surface, padding: 3 },
  slab: { position: "absolute", top: 3, bottom: 3, borderRadius: 7, backgroundColor: palette.foreground },
  levelButton: { flex: 1, paddingVertical: 6, alignItems: "center" },
  levelText: { fontFamily: family.bold, fontSize: 10 },

  empty: { alignItems: "center", gap: 8, paddingHorizontal: 24, paddingVertical: 40 },
  emptyFull: { gap: 12, paddingHorizontal: 32, paddingVertical: 96 },
  emptyChip: { width: 48, height: 48, borderRadius: 16, backgroundColor: palette.surface, alignItems: "center", justifyContent: "center" },
  emptyChipFull: { width: 64, height: 64 },
  emptyTitle: { color: palette.foreground, fontFamily: family.bold, fontSize: type.sm, textAlign: "center" },
  emptyTitleFull: { color: palette.foreground, fontFamily: family.bold, fontSize: 18, textAlign: "center" },
  emptyText: { maxWidth: 320, color: palette.muted, fontFamily: family.normal, fontSize: type.xs, textAlign: "center" },
  emptyTextFull: { maxWidth: 320, color: palette.muted, fontFamily: family.normal, fontSize: type.sm, textAlign: "center" },
});

/**
 * The web says "Saved" and "Couldn't save, try again" in a toast. The phone
 * has no app-wide toast, so a settings screen shows the same words in a strip
 * at its foot for the toast's own time (./notice) — a platform gap, written here rather than
 * papered over.
 */
export function NoticeStrip({ text, bottom }: { text: string | null; bottom: number }) {
  if (!text) return null;
  return (
    <Appear key={text} as="notice" pointerEvents="none" style={[noticeStyles.notice, { bottom }]}>
      <Text style={noticeStyles.text}>{text}</Text>
    </Appear>
  );
}

const noticeStyles = StyleSheet.create({
  notice: {
    position: "absolute",
    alignSelf: "center",
    borderRadius: 999,
    backgroundColor: palette.elevated,
    borderWidth: 1,
    borderColor: palette.border,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  text: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.xs },
});
