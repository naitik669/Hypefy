"use client";

import { cleanCode, codeBoxes } from "@hypefy/core/signup-flow";

/** A code, a box for each digit. */
export function CodeBoxes({ label, value, onChange, bad }: { label: string; value: string; onChange: (code: string) => void; bad?: boolean }) {
  return (
    <div className="relative flex gap-2">
      {codeBoxes(value).map((digit, i) => (
        <span
          key={i}
          aria-hidden
          data-code-box
          className={`flex h-16 min-w-0 flex-1 items-center justify-center rounded-2xl bg-[#1a1a1a] text-[28px] font-extrabold ring-inset ${
            bad ? "ring-2 ring-[#f87171]" : i === value.length ? "ring-2 ring-white" : ""
          }`}
        >
          {digit}
        </span>
      ))}
      {/* One real field over the boxes, so pasting and the phone's own
          "from Messages" fill both work. */}
      <input
        aria-label={label}
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus
        value={value}
        onChange={(e) => onChange(cleanCode(e.target.value))}
        className="absolute inset-0 h-full w-full cursor-text text-base opacity-0"
      />
    </div>
  );
}
