"use client";

import { cleanCode, codeBoxes } from "@hypefy/core/signup-flow";

/**
 * A code, a glass box for each digit, in two halves. The next box to fill is
 * outlined, and a filled one is brighter ("Glass boxes", picked 23 Dec 2026).
 */
export function CodeBoxes({
  label,
  hideLabel,
  value,
  onChange,
  onEnter,
  boxes = 8,
  error,
  autoFocus = true,
}: {
  label: string;
  /** Where the page's own heading already says what to type. */
  hideLabel?: boolean;
  value: string;
  onChange: (code: string) => void;
  /** Where no form around it hears Enter. */
  onEnter?: () => void;
  /** Six for an authenticator app, eight for an email. */
  boxes?: 6 | 8;
  error?: string | null;
  autoFocus?: boolean;
}) {
  return (
    <div>
      {!hideLabel && <p aria-hidden className="mb-2 text-[13px] font-semibold text-[#e0e0e0]">{label}</p>}
      <div className="relative flex gap-1.5">
        {codeBoxes(value, boxes).map((digit, i) => (
          <span
            key={i}
            aria-hidden
            data-code-box
            className={`flex h-[60px] min-w-0 flex-1 items-center justify-center rounded-[14px] text-[26px] font-extrabold text-white ring-inset transition-colors ${
              digit ? "bg-white/[.24]" : "bg-white/[.12]"
            } ${i === boxes / 2 ? "ml-1.5" : ""} ${error ? "ring-2 ring-[#f87171]" : i === value.length ? "ring-2 ring-white" : ""}`}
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
          onChange={(e) => onChange(cleanCode(e.target.value, boxes))}
          onKeyDown={(e) => {
            if (e.key === "Enter") onEnter?.();
          }}
          className="absolute inset-0 h-full w-full cursor-text text-base opacity-0"
        />
      </div>
      {error && <p role="alert" className="pt-[7px] text-sm font-semibold text-[#fca5a5]">{error}</p>}
    </div>
  );
}
