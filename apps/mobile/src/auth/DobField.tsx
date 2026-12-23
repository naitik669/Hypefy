import { useCallback, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Check } from "lucide-react-native";
import { parseDob } from "@hypefy/core/dob";
import { dobFromParts, digitsOnly, type DobParts } from "@/auth/dob-parts";
import { ChoiceField, Field } from "@/auth/flow/Field";
import { Sheet } from "@/library/Sheet";
import { palette, family } from "@/theme";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/**
 * Date of birth: day and year typed, the month picked by name, as the web's
 * flow/BirthdayFields.tsx.
 *
 * The month's list is a sheet here. The web uses the browser's own select,
 * and the native equivalent (@react-native-picker/picker) is a native module,
 * which would cost a build and stop over-the-air delivery.
 *
 * The composing is in @/auth/dob-parts so a test can call it.
 */
function partsOf(value: string): DobParts {
  const parsed = parseDob(value);
  if (!parsed) return { d: "", m: "", y: "" };
  return { d: String(parsed.day), m: String(parsed.monthIndex + 1), y: String(parsed.year) };
}

export function DobField({
  value,
  onChange,
  editable = true,
}: {
  value: string;
  onChange: (next: string) => void;
  editable?: boolean;
}) {
  const [parts, setParts] = useState<DobParts>(() => partsOf(value));
  const [picking, setPicking] = useState(false);

  const publish = useCallback(
    (next: DobParts) => {
      setParts(next);
      onChange(dobFromParts(next));
    },
    [onChange],
  );

  const full = parts.d !== "" && parts.m !== "" && parts.y.length === 4;

  return (
    <View>
      <View style={styles.row}>
        <View style={styles.day}>
          <Field label="Day" keyboardType="number-pad" maxLength={2} editable={editable} value={parts.d} onChange={(t) => publish({ ...parts, d: digitsOnly(t, 2) })} />
        </View>
        <View style={styles.month}>
          <ChoiceField label="Month" value={parts.m ? MONTHS[Number(parts.m) - 1] : ""} onPress={() => editable && setPicking(true)} />
        </View>
        <View style={styles.year}>
          <Field label="Year" keyboardType="number-pad" maxLength={4} editable={editable} value={parts.y} onChange={(t) => publish({ ...parts, y: digitsOnly(t, 4) })} />
        </View>
      </View>
      {/* Said, rather than left as a date that silently will not submit. */}
      {full && value === "" && <Text style={styles.bad}>That date doesn{"’"}t exist. Check the day and year.</Text>}
      <Sheet open={picking} onClose={() => setPicking(false)} title="Month">
        {MONTHS.map((month, i) => {
          const on = parts.m === String(i + 1);
          return (
            <Pressable
              key={month}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              onPress={() => {
                publish({ ...parts, m: String(i + 1) });
                setPicking(false);
              }}
              style={styles.option}
            >
              <Text style={styles.optionText}>{month}</Text>
              {on && <Check size={21} strokeWidth={3} color={palette.accent} />}
            </Pressable>
          );
        })}
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 10 },
  day: { flex: 1 },
  month: { flex: 1.5 },
  year: { flex: 1.1 },
  bad: { paddingTop: 8, color: "#fca5a5", fontFamily: family.semibold, fontSize: 14 },
  option: { height: 48, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  optionText: { color: palette.foreground, fontFamily: family.semibold, fontSize: 16 },
});
