"use client";

import { useState } from "react";
import { cleanCode, codeBoxes, NOTHING_TO_PASTE, pastedCode } from "@hypefy/core/signup-flow";
import { TEXT_LINK } from "@/components/auth/flow/FlowScreen";

/**
 * A code, a glass box for each digit, in two halves. The next box to fill is
 * outlined, and a filled one is brighter ("Glass boxes", picked 23 Dec 2026).
 */
export function CodeBoxes({
  label,
  value,
  onChange,
  onEnter,
  app = false,
  error,
  autoFocus = true,
}: {
  label: string;
  value: string;
  onChange: (code: string) => void;
  /** Where no form around it hears Enter. */
  onEnter?: () => void;
  /** From an authenticator app, not an email. */
  app?: boolean;
  error?: string | null;
  autoFocus?: boolean;
}) {
  const [hint, setHint] = useState<string | null>(null);
  const cells = codeBoxes(value);
  const half = cells.length > 6 ? 4 : 3;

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
    const code = pastedCode(text, app);
    if (code) change(code);
    else setHint(NOTHING_TO_PASTE);
  }

  return (
    <div>
      <div className="-mt-3 flex items-center justify-between">
        <p aria-hidden className="text-[13px] font-semibold text-[#e0e0e0]">{label}</p>
        <button type="button" onClick={() => void paste()} className={`${TEXT_LINK} -mr-3 px-3`}>Paste</button>
      </div>
      <div className="relative flex gap-1.5">
        {cells.map((digit, i) => (
          <span
            key={i}
            aria-hidden
            data-code-box
            className={`flex h-[60px] min-w-0 flex-1 items-center justify-center rounded-[14px] text-[26px] font-extrabold text-white ring-inset transition-colors ${
              digit ? "bg-white/[.24]" : "bg-white/[.12]"
            } ${i === half ? "ml-1.5" : ""} ${error ? "ring-2 ring-[#f87171]" : i === value.length ? "ring-2 ring-white" : ""}`}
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
          onChange={(e) => change(cleanCode(e.target.value, app))}
          onKeyDown={(e) => {
            if (e.key === "Enter") onEnter?.();
          }}
          className="absolute inset-0 h-full w-full cursor-text text-base opacity-0"
        />
      </div>
      {error && <p role="alert" className="pt-[7px] text-sm font-semibold text-[#fca5a5]">{error}</p>}
      {hint && !error && <p role="status" className="pt-[7px] text-sm font-semibold text-[#d4d4d4]">{hint}</p>}
    </div>
  );
}
