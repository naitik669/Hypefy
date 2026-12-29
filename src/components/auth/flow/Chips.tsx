"use client";

import { useState } from "react";
import { chipsToShow, togglePick } from "@hypefy/core/signup-flow";
import { haptics } from "@/lib/haptics";

/** A question answered by tapping: a few chips, and "See all" for the rest. */
export function Chips({
  label,
  note,
  options,
  first = options,
  picked,
  onChange,
  max = Infinity,
}: {
  label: string;
  /** Beside the label. Where a few can be picked it is how many have been. */
  note?: string;
  options: readonly string[];
  /** The ones to open with. Left out, it is all of them. */
  first?: readonly string[];
  picked: string[];
  onChange: (next: string[]) => void;
  max?: number;
}) {
  const [all, setAll] = useState(first.length === options.length);
  const full = max > 1 && picked.length >= max;
  const chip = "h-[46px] rounded-[15px] px-4 text-[15px] font-bold transition active:scale-[0.97]";
  return (
    <div role="group" aria-label={label} data-chips={label}>
      <div className="mb-2.5 flex items-baseline justify-between gap-3">
        <p className="text-base font-bold">{label}</p>
        <p className="text-[13px] font-semibold text-[#b4b4b4]">{note ?? `${picked.length} of ${max}`}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {chipsToShow(options, first, picked, all).map((o) => {
          const on = picked.includes(o);
          return (
            <button
              key={o}
              type="button"
              aria-pressed={on}
              disabled={full && !on}
              onClick={() => {
                haptics.select();
                onChange(togglePick(picked, o, max));
              }}
              className={`${chip} ${on ? "bg-accent text-accent-ink" : "bg-[#272727] disabled:text-[#8f8f8f]"}`}
            >
              {o}
            </button>
          );
        })}
        {!all && (
          <button type="button" onClick={() => setAll(true)} className={`${chip} bg-[#272727]`}>
            See all
          </button>
        )}
      </div>
    </div>
  );
}
