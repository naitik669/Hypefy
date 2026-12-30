"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { chipsToShow, togglePick } from "@hypefy/core/signup-flow";
import { INTEREST_COLORS } from "@hypefy/core/signup-looks";
import { INTEREST_ICONS } from "@/components/onboarding/signup-icons";
import { haptics } from "@/lib/haptics";
import type { INTERESTS } from "@/lib/profile";

type Interest = (typeof INTERESTS)[number];

/** Interests as tiles, three to a row. Each fills with its own colour when it is picked (tiles B, his pick 30 Dec 2026). */
export function Tiles({
  label,
  note,
  options,
  first,
  picked,
  onChange,
}: {
  label: string;
  note: string;
  options: readonly Interest[];
  /** The ones to open with. */
  first: readonly Interest[];
  picked: string[];
  onChange: (next: string[]) => void;
}) {
  const [all, setAll] = useState(false);
  return (
    <div role="group" aria-label={label} data-chips={label}>
      <div className="mb-2.5 flex items-baseline justify-between gap-3">
        <p className="text-base font-bold">{label}</p>
        <p className="text-[13px] font-semibold text-[#b4b4b4]">{note}</p>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {(chipsToShow(options, first, picked, all) as Interest[]).map((o) => {
          const on = picked.includes(o);
          const Icon = INTEREST_ICONS[o];
          return (
            <button
              key={o}
              type="button"
              aria-pressed={on}
              onClick={() => {
                haptics.select();
                onChange(togglePick(picked, o, Infinity));
              }}
              className={`relative h-24 min-w-0 rounded-[20px] text-left text-[15px] font-extrabold transition active:scale-[0.97] ${on ? "text-[#0a0a0a]" : "text-foreground"}`}
              style={{ background: on ? INTEREST_COLORS[o] : "#1f1f1f" }}
            >
              <Icon aria-hidden size={34} color={on ? "#0a0a0a" : INTEREST_COLORS[o]} className="absolute left-3 top-3" />
              <span className="absolute inset-x-3 bottom-[11px] truncate">{o}</span>
              {on && (
                <span aria-hidden className="absolute right-2.5 top-2.5 flex h-6 w-6 items-center justify-center rounded-[9px] bg-[#0a0a0a]">
                  <Check size={14} strokeWidth={3.4} color="#ffffff" />
                </span>
              )}
            </button>
          );
        })}
      </div>
      {!all && (
        <button type="button" onClick={() => setAll(true)} className="-mb-2 mt-0.5 h-11 text-sm font-bold underline underline-offset-[3px]">
          See all {options.length}
        </button>
      )}
    </div>
  );
}
