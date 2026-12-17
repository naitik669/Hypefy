import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { CalendarDays, ChevronLeft, X } from "lucide-react-native";
import {
  AM,
  PM,
  canSchedule,
  clampDate,
  clampTime,
  clampWithinMeridiem,
  dayFromOffset,
  dayNumOptions,
  dayOptions,
  describeParts,
  hour12Options,
  meridiemOptions,
  minuteOptions,
  monthOptions,
  offsetOfDate,
  presets,
  to12h,
  withTime,
  yearOptions,
  type Meridiem,
} from "@hypefy/core/schedule-send";
import { WheelColumn, WheelFrame } from "@/ui/Wheel";
import { family, palette, type } from "@/theme";

/**
 * When a countdown ends: the web's CountdownWhen
 * (src/components/shows/CountdownWhen.tsx), picked the way a message is
 * scheduled. The answer at the size of an answer, three quick picks and a
 * calendar button, then the date and the clock as drums. The bounds are
 * core's schedule-send, so a countdown runs up to ninety days, as on the web.
 *
 * Forced by the platform: the web's BottomSheet drags to close; this sheet
 * closes from its X, a tap above it, or the phone's back gesture.
 */
export function CountdownWhen({
  at,
  onClose,
  onPick,
  bottomInset,
}: {
  at: string;
  onClose: () => void;
  onPick: (at: Date) => void;
  bottomInset: number;
}) {
  const [step, setStep] = useState<"presets" | "date" | "time">("presets");
  const [seed] = useState(() => {
    const now = new Date();
    const from = new Date(at);
    const start = Number.isNaN(from.getTime()) || canSchedule(from, now) ? presets(now)[1]?.at ?? now : from;
    return {
      offset: offsetOfDate(start.getFullYear(), start.getMonth(), start.getDate(), now),
      hour: start.getHours(),
      minute: start.getMinutes() - (start.getMinutes() % 5),
    };
  });
  const [offset, setOffset] = useState(seed.offset);
  const [hour, setHour] = useState(seed.hour);
  const [minute, setMinute] = useState(seed.minute);
  const [presetId, setPresetId] = useState<string | null>(null);

  const now = new Date();
  const day = dayFromOffset(offset, now);
  const { hour12, meridiem } = to12h(hour);
  const chosen = withTime(day, hour, minute);
  const problem = canSchedule(chosen, now);
  const when = describeParts(chosen, now);
  const dayLabel = dayOptions(now).find((d) => d.value === offset)?.label ?? "";
  const [pYear, pMonth, pDay] = [day.getFullYear(), day.getMonth(), day.getDate()];

  function pickDay(next: number) {
    setPresetId(null);
    setOffset(next);
    const fixed = clampTime(dayFromOffset(next, now), hour, minute, now);
    setHour(fixed.hour);
    setMinute(fixed.minute);
  }

  function setDatePart(part: "year" | "month" | "day", value: number) {
    const next = clampDate(
      part === "year" ? value : pYear,
      part === "month" ? value : pMonth,
      part === "day" ? value : pDay,
      now,
    );
    pickDay(offsetOfDate(next.year, next.month, next.dayNum, now));
  }

  function pickHour12(next: number) {
    const fixed = clampWithinMeridiem(day, next, meridiem, minute, now);
    if (!fixed) return;
    setPresetId(null);
    setHour(fixed.hour);
    setMinute(fixed.minute);
  }

  function pickMeridiem(next: number) {
    const to: Meridiem = next === AM ? "AM" : "PM";
    const fixed = clampWithinMeridiem(day, hour12, to, minute, now);
    if (!fixed) return;
    setPresetId(null);
    setHour(fixed.hour);
    setMinute(fixed.minute);
  }

  function pickPreset(id: string, when: Date) {
    setPresetId(id);
    setOffset(offsetOfDate(when.getFullYear(), when.getMonth(), when.getDate(), now));
    setHour(when.getHours());
    setMinute(when.getMinutes());
  }

  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable accessibilityLabel="Close" onPress={onClose} style={styles.veil} />
      <View accessibilityRole="none" style={[styles.sheet, { paddingBottom: Math.max(12, bottomInset) + 12 }]}>
        <View style={styles.handle}>
          <View style={styles.grip} />
          {step === "presets" ? (
            <View style={styles.titleRow}>
              <Text style={styles.title}>When it ends</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.x}>
                <X size={18} color={palette.muted} />
              </Pressable>
            </View>
          ) : (
            <View style={styles.backRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={step === "time" ? "Back to the date" : "Back"}
                onPress={() => setStep(step === "time" ? "date" : "presets")}
                style={styles.x}
              >
                <ChevronLeft size={18} color={palette.muted} />
              </Pressable>
              <Text style={styles.stepTitle}>{step === "date" ? "Pick a date" : dayLabel}</Text>
            </View>
          )}
        </View>

        {step === "presets" && (
          <View style={styles.body}>
            <View accessibilityLabel={problem ?? `Ends ${when.day}, ${when.time}`}>
              <Text style={styles.day}>{when.day}</Text>
              <Text style={styles.time}>{when.time}</Text>
            </View>
            <View style={styles.presets}>
              {presets(now).map((p) => (
                <Pressable
                  key={p.id}
                  accessibilityRole="button"
                  accessibilityLabel={p.label}
                  accessibilityState={{ selected: presetId === p.id }}
                  onPress={() => pickPreset(p.id, p.at)}
                  style={[styles.preset, presetId === p.id && styles.presetOn]}
                >
                  <Text style={[styles.presetText, presetId === p.id && styles.presetTextOn]}>{p.short}</Text>
                </Pressable>
              ))}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Pick a date and time"
                onPress={() => setStep("date")}
                style={styles.calendar}
              >
                <CalendarDays size={16} color={palette.muted} />
              </Pressable>
            </View>
            <Pressable
              accessibilityRole="button"
              disabled={problem !== null}
              onPress={() => {
                onPick(chosen);
                onClose();
              }}
              style={[styles.go, problem !== null && styles.off]}
            >
              <Text style={styles.goText}>{problem ?? "Set countdown"}</Text>
            </Pressable>
          </View>
        )}

        {step === "date" && (
          <View style={styles.wheelBody}>
            <WheelFrame>
              <WheelColumn options={dayNumOptions(pYear, pMonth, now)} value={pDay} onChange={(v) => setDatePart("day", v)} label="Date" align="right" />
              <WheelColumn options={monthOptions(pYear, now)} value={pMonth} onChange={(v) => setDatePart("month", v)} label="Month" />
              <WheelColumn options={yearOptions(now)} value={pYear} onChange={(v) => setDatePart("year", v)} label="Year" align="left" />
            </WheelFrame>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                const fixed = clampTime(day, hour, minute, now);
                setHour(fixed.hour);
                setMinute(fixed.minute);
                setStep("time");
              }}
              style={[styles.go, styles.below]}
            >
              <Text style={styles.goText}>Next</Text>
            </Pressable>
          </View>
        )}

        {step === "time" && (
          <View style={styles.wheelBody}>
            <WheelFrame>
              <WheelColumn options={hour12Options(day, meridiem, now)} value={hour12} onChange={pickHour12} label="Hour" align="right" />
              <WheelColumn
                options={minuteOptions(day, hour, now)}
                value={minute}
                onChange={(v) => {
                  setPresetId(null);
                  setMinute(v);
                }}
                label="Minute"
              />
              <WheelColumn options={meridiemOptions(day, now)} value={meridiem === "AM" ? AM : PM} onChange={pickMeridiem} label="AM or PM" align="left" />
            </WheelFrame>
            <Pressable
              accessibilityRole="button"
              disabled={problem !== null}
              onPress={() => setStep("presets")}
              style={[styles.go, styles.below, problem !== null && styles.off]}
            >
              <Text style={styles.goText}>{problem ?? "Done"}</Text>
            </Pressable>
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // bg-black/70
  veil: { flex: 1, backgroundColor: "rgba(0, 0, 0, 0.7)" },
  // rounded-t-3xl border-t border-border bg-elevated
  sheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, borderTopWidth: 1, borderColor: palette.border, backgroundColor: palette.elevated },
  // px-5 pb-2 pt-3
  handle: { paddingHorizontal: 20, paddingBottom: 8, paddingTop: 12 },
  // mx-auto mb-3 h-1.5 w-10 rounded-full bg-border
  grip: { alignSelf: "center", width: 40, height: 6, borderRadius: 3, backgroundColor: palette.border, marginBottom: 12 },
  titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  title: { fontSize: type.base, fontFamily: family.bold, color: palette.foreground },
  x: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  // mb-1 flex items-center gap-2
  backRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 4 },
  stepTitle: { fontSize: type.sm, fontFamily: family.bold, color: palette.foreground },
  // flex flex-col gap-4 pb-2 (inside px-5)
  body: { paddingHorizontal: 20, paddingBottom: 8, gap: 16 },
  wheelBody: { paddingHorizontal: 20, paddingBottom: 8 },
  // text-[27px] font-bold leading-tight tracking-tight text-foreground
  day: { fontSize: 27, lineHeight: 27 * 1.25, letterSpacing: -0.675, fontFamily: family.bold, color: palette.foreground },
  // text-lg font-bold tabular-nums text-accent
  time: { fontSize: type.lg, fontFamily: family.bold, color: palette.accent, fontVariant: ["tabular-nums"] },
  presets: { flexDirection: "row", gap: 6 },
  // flex-1 rounded-xl py-2.5 text-xs font-semibold, bg-white/5 text-muted | bg-white/15 text-foreground
  preset: { flex: 1, borderRadius: 12, paddingVertical: 10, alignItems: "center", backgroundColor: "rgba(255, 255, 255, 0.05)" },
  presetOn: { backgroundColor: "rgba(255, 255, 255, 0.15)" },
  presetText: { fontSize: type.xs, fontFamily: family.semibold, color: palette.muted },
  presetTextOn: { color: palette.foreground },
  // flex w-11 items-center justify-center rounded-xl bg-white/5
  calendar: { width: 44, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255, 255, 255, 0.05)" },
  // flex h-12 w-full items-center justify-center rounded-xl bg-accent text-sm font-bold text-accent-ink
  go: { height: 48, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: palette.accent },
  goText: { fontSize: type.sm, fontFamily: family.bold, color: palette.accentInk },
  below: { marginTop: 16 },
  off: { opacity: 0.4 },
});
