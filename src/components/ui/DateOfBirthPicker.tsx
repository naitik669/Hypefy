"use client";

import { useId, useState } from "react";
import { Cake } from "lucide-react";
import { dobInWords, dobStart, dobWheels } from "@hypefy/core/dob";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { WheelColumn, WheelFrame } from "@/components/ui/Wheel";
import "@/components/auth/flow/flow.css";

/**
 * Date-of-birth picker.
 *
 * A wheel rather than a calendar: for a birthday the weekday carries no
 * information anyone wants, yet a calendar grid spends its entire layout on
 * encoding it. Three drums spend that space on the values that matter, and
 * match the native birthday input on both iOS and Android.
 *
 * Back on 23 Dec 2026, after a day of typed Day / Month / Year fields: his
 * call. The box it opens from is one of the sign-up fields (flow.css).
 */
export function DateOfBirthPicker({ value, onChange }: { value: string; onChange: (next: string) => void }) {
  const labelId = useId();
  const [today] = useState(() => new Date());
  const [open, setOpen] = useState(false);
  // A draft while the sheet is up; only written back on the button.
  const [pick, setPick] = useState(() => dobStart(value, today));
  const [touched, setTouched] = useState(false);
  const wheels = dobWheels(pick, today, touched);
  function turn(part: Partial<typeof pick>) {
    setTouched(true);
    setPick((p) => ({ ...p, ...part }));
  }
  const words = dobInWords(value);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setPick(dobStart(value, today));
          setTouched(!!value);
          setOpen(true);
        }}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-labelledby={labelId}
        className="flow-box flow-choice"
        data-empty={words ? undefined : ""}
      >
        <span id={labelId} className="flow-text">
          <span className="flow-choice-label">Birthday</span>
          <span className="flow-choice-value">{words}</span>
        </span>
        <Cake size={20} className="shrink-0 text-[#b4b4b4]" />
      </button>

      {/* A sheet, not a dropdown: an absolutely-positioned popover gets
          clipped at the edge of whatever card this sits in. */}
      <BottomSheet open={open} onClose={() => setOpen(false)} title="When's your birthday?">
        <div className="pb-2">
          <p aria-live="polite" className={`pb-2 text-[15px] font-semibold ${wheels.tooYoung ? "text-[#fca5a5]" : wheels.ready ? "text-accent" : "text-[#d4d4d4]"}`}>{wheels.turning}</p>
          <WheelFrame>
            <WheelColumn options={wheels.months} value={wheels.monthIndex} onChange={(monthIndex) => turn({ monthIndex })} ariaLabel="Month" align="right" />
            <WheelColumn options={wheels.days} value={wheels.day} onChange={(day) => turn({ day })} ariaLabel="Day" />
            <WheelColumn options={wheels.years} value={wheels.year} onChange={(year) => turn({ year })} ariaLabel="Year" align="left" />
          </WheelFrame>

          <p className="pt-4 text-center text-sm leading-5 text-[#b4b4b4]">
            <span className={wheels.tooYoung ? "font-bold text-[#fca5a5]" : ""}>You need to be 13 or older.</span>
            <span className="block font-bold text-foreground">You can&apos;t change this later.</span>
          </p>
          <button
            type="button"
            disabled={!wheels.ready}
            onClick={() => {
              onChange(wheels.dob);
              setOpen(false);
            }}
            className="mt-4 h-[54px] w-full rounded-2xl bg-accent text-base font-bold text-accent-ink transition active:scale-[0.99] disabled:bg-[#262626] disabled:text-[#a6a6a6]"
          >
            {wheels.use}
          </button>
        </div>
      </BottomSheet>
    </>
  );
}
