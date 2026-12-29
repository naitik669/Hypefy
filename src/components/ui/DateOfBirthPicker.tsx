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
  const wheels = dobWheels(pick, today);
  const words = dobInWords(value);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setPick(dobStart(value, today));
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
          <p aria-live="polite" className="pb-2 text-[15px] font-semibold text-accent">{wheels.turning}</p>
          <WheelFrame>
            <WheelColumn options={wheels.months} value={wheels.monthIndex} onChange={(monthIndex) => setPick((p) => ({ ...p, monthIndex }))} ariaLabel="Month" align="right" />
            <WheelColumn options={wheels.days} value={wheels.day} onChange={(day) => setPick((p) => ({ ...p, day }))} ariaLabel="Day" />
            <WheelColumn options={wheels.years} value={wheels.year} onChange={(year) => setPick((p) => ({ ...p, year }))} ariaLabel="Year" align="left" />
          </WheelFrame>

          <p className="pt-4 text-center text-sm leading-5 text-[#b4b4b4]">
            You need to be 13 or older.
            <span className="block font-bold text-foreground">You can&apos;t change this later.</span>
          </p>
          <button
            type="button"
            onClick={() => {
              onChange(wheels.dob);
              setOpen(false);
            }}
            className="mt-4 h-[54px] w-full rounded-2xl bg-accent text-base font-bold text-accent-ink transition active:scale-[0.99]"
          >
            {wheels.use}
          </button>
        </div>
      </BottomSheet>
    </>
  );
}
