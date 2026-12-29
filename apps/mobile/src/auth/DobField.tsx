import { useState } from "react";
import { Keyboard, StyleSheet, Text } from "react-native";
import { Cake } from "lucide-react-native";
import { dobInWords, dobStart, dobWheels } from "@hypefy/core/dob";
import { ChoiceField } from "@/auth/flow/Field";
import { Big } from "@/auth/flow/FlowScreen";
import { Sheet } from "@/library/Sheet";
import { WheelColumn, WheelFrame } from "@/ui/Wheel";
import { family, palette } from "@/theme";

/** Date of birth on three wheels in a sheet, as the web's ui/DateOfBirthPicker.tsx. */
export function DobField({ value, onChange, editable = true }: { value: string; onChange: (next: string) => void; editable?: boolean }) {
  const [today] = useState(() => new Date());
  const [open, setOpen] = useState(false);
  // A draft while the sheet is up; only written back on the button.
  const [pick, setPick] = useState(() => dobStart(value, today));
  const wheels = dobWheels(pick, today);

  return (
    <>
      <ChoiceField
        label="Birthday"
        value={dobInWords(value)}
        icon={<Cake size={20} color="#b4b4b4" />}
        onPress={() => {
          if (!editable) return;
          Keyboard.dismiss();
          setPick(dobStart(value, today));
          setOpen(true);
        }}
      />
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="When's your birthday?"
        footer={
          <Big
            onPress={() => {
              onChange(wheels.dob);
              setOpen(false);
            }}
          >
            {wheels.use}
          </Big>
        }
      >
        <Text accessibilityLiveRegion="polite" style={styles.turning}>{wheels.turning}</Text>
        <WheelFrame>
          <WheelColumn options={wheels.months} value={wheels.monthIndex} onChange={(monthIndex) => setPick((p) => ({ ...p, monthIndex }))} label="Month" align="right" />
          <WheelColumn options={wheels.days} value={wheels.day} onChange={(day) => setPick((p) => ({ ...p, day }))} label="Day" />
          <WheelColumn options={wheels.years} value={wheels.year} onChange={(year) => setPick((p) => ({ ...p, year }))} label="Year" align="left" />
        </WheelFrame>
        <Text style={styles.rule}>
          You need to be 13 or older.{"\n"}
          <Text style={styles.fixed}>You can{"'"}t change this later.</Text>
        </Text>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  turning: { paddingBottom: 8, color: palette.accent, fontFamily: family.semibold, fontSize: 15 },
  rule: { paddingTop: 16, paddingBottom: 4, color: "#b4b4b4", fontFamily: family.normal, fontSize: 14, lineHeight: 20, textAlign: "center" },
  fixed: { color: palette.foreground, fontFamily: family.bold },
});
