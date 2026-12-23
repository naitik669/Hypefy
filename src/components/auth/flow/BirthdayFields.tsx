"use client";

import { useState } from "react";
import { composeDob, MIN_DOB_YEAR, parseDob } from "@hypefy/core/dob";
import { Field, SelectField } from "./Field";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
  .map((label, i) => ({ value: String(i), label }));

/**
 * Day, month and year, typed. Hands back `YYYY-MM-DD`, or "" while it is not
 * a date yet, which is what the age check reads.
 */
export function BirthdayFields({ value, onChange }: { value: string; onChange: (dob: string) => void }) {
  const [parts, setParts] = useState(() => {
    const at = parseDob(value);
    return at ? { d: String(at.day), m: String(at.monthIndex), y: String(at.year) } : { d: "", m: "", y: "" };
  });

  const full = !!parts.d && !!parts.m && parts.y.length === 4;
  function dateOf(p: typeof parts): string {
    if (!p.d || !p.m || p.y.length !== 4) return "";
    const dob = composeDob(Number(p.y), Number(p.m), Number(p.d));
    // 31 February, or a year nobody alive was born in, or one not here yet.
    if (!parseDob(dob) || Number(p.y) < MIN_DOB_YEAR || new Date(dob) > new Date()) return "";
    return dob;
  }
  function set(change: Partial<typeof parts>) {
    const next = { ...parts, ...change };
    setParts(next);
    onChange(dateOf(next));
  }
  const digits = (v: string, n: number) => v.replace(/\D/g, "").slice(0, n);

  return (
    <div data-birthday>
      <div className="grid grid-cols-[1fr_1.5fr_1.1fr] gap-2.5">
        <Field label="Day" inputMode="numeric" autoComplete="bday-day" value={parts.d} onChange={(v) => set({ d: digits(v, 2) })} />
        <SelectField label="Month" options={MONTHS} value={parts.m} onChange={(m) => set({ m })} />
        <Field label="Year" inputMode="numeric" autoComplete="bday-year" value={parts.y} onChange={(v) => set({ y: digits(v, 4) })} />
      </div>
      {full && !dateOf(parts) && <p role="alert" className="pt-2 text-sm font-semibold text-[#fca5a5]">That date doesn&apos;t exist. Check the day and year.</p>}
    </div>
  );
}
