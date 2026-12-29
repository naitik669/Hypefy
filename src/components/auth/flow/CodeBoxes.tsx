"use client";

import { useState } from "react";
import { cleanCode, codeBoxes, NOTHING_TO_PASTE, pastedCode } from "@hypefy/core/signup-flow";
import { TEXT_LINK } from "@/components/auth/flow/FlowScreen";

/**
 * A code, a flat grey box for each digit, the grey of the fields on "Make your
 * profile" (his call, 29 Dec 2026). The next box to fill is outlined.
 */
export function CodeBoxes({
  label,
  value,
  onChange,
  onEnter,
  error,
  autoFocus = true,
  aside,
  done,
}: {
  label: string;
  value: string;
  onChange: (code: string) => void;
  /** Where no form around it hears Enter. */
  onEnter?: () => void;
  error?: string | null;
  autoFocus?: boolean;
  /** The code was right: nothing left to paste or send. */
  done?: boolean;
  /** Shown across from "Paste code", where the page's own title already says what the code is. */
  aside?: React.ReactNode;
}) {
  const [hint, setHint] = useState<string | null>(null);
  const cells = codeBoxes(value);

  function change(next: string) {
    setHint(null);
    onChange(next);
  }

  async function paste() {
    let text: string;
    try {
      text = await navigator.clipboard.readText();
    } catch {
      setHint("Your browser didn't allow that. Press and hold the boxes to paste.");
      return;
    }
    const code = pastedCode(text);
    if (code) change(code);
    else setHint(NOTHING_TO_PASTE);
  }

  return (
    <div>
      {!aside && <p aria-hidden className="pb-2 text-[13px] font-semibold text-[#e0e0e0]">{label}</p>}
      <div className="relative flex gap-2">
        {cells.map((digit, i) => (
          <span
            key={i}
            aria-hidden
            data-code-box
            className={`flex h-16 min-w-0 flex-1 items-center justify-center rounded-2xl text-[26px] font-extrabold text-white ring-inset transition-colors bg-[#272727] ${error ? "ring-2 ring-[#f87171]" : i === value.length ? "ring-2 ring-white" : ""}`}
          >
            {digit}
          </span>
        ))}
        {/* One real field over the boxes, so pasting and the phone's own
            "from Messages" fill both work. */}
        <input
          aria-label={label}
          aria-invalid={!!error}
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus={autoFocus}
          value={value}
          onChange={(e) => change(cleanCode(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === "Enter") onEnter?.();
          }}
          className="absolute inset-0 h-full w-full cursor-text text-base opacity-0"
        />
      </div>
      {error && <p role="alert" className="pt-[7px] text-sm font-semibold text-[#fca5a5]">{error}</p>}
      {hint && !error && <p role="status" className="pt-[7px] text-sm font-semibold text-[#d4d4d4]">{hint}</p>}
      <div className={`flex items-center justify-between gap-3 pt-2.5 ${done ? "invisible" : ""}`}>
        <button type="button" onClick={() => void paste()} className={`${TEXT_LINK} shrink-0 rounded-[13px] bg-[#1e1e1e] px-4`}>Paste code</button>
        {aside}
      </div>
    </div>
  );
}
