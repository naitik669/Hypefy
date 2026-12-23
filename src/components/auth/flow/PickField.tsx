"use client";

import { useId, useRef, useState } from "react";
import { Check, ChevronDown, X } from "lucide-react";
import { matchOptions, togglePick } from "@hypefy/core/signup-flow";
import { haptics } from "@/lib/haptics";
import "./flow.css";

/**
 * A dropdown you can search. Picks sit in the field as dark chips that come
 * off with a tap; the list stays open for the next one, except where only
 * one can be picked.
 */
export function PickField({
  label,
  options,
  picked,
  onChange,
  max = Infinity,
  open,
  onOpen,
}: {
  label: string;
  options: readonly string[];
  picked: string[];
  onChange: (next: string[]) => void;
  max?: number;
  open: boolean;
  /** The page keeps one list open at a time. */
  onOpen: (open: boolean) => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState("");
  const one = max === 1;
  const full = !one && picked.length >= max;
  const rows = matchOptions(options, typed);

  function close() {
    setTyped("");
    onOpen(false);
    input.current?.blur();
  }
  function tap(option: string) {
    haptics.select();
    const next = togglePick(picked, option, max);
    onChange(next);
    setTyped("");
    if (one && next.length) close();
  }

  const count = one ? "" : Number.isFinite(max) ? `${picked.length} of ${max}` : picked.length ? `${picked.length} picked` : "";
  const hint = full ? "Remove one to swap" : one && picked.length ? "Change" : open ? "Type to search" : one ? "Pick one" : "Search or pick";

  return (
    <div className="flow-field flow-pick" data-pick={label}>
      <div className="flow-box" data-filled={picked.length ? "" : undefined} onClick={() => input.current?.focus()}>
        <div className="flow-text">
          <div className="flex justify-between gap-2">
            <label htmlFor={id}>{label}</label>
            <span className="flow-count">{count}</span>
          </div>
          {picked.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {picked.map((p) => (
                <button
                  key={p}
                  type="button"
                  aria-label={`Remove ${p}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    haptics.select();
                    onChange(togglePick(picked, p, max));
                  }}
                  className="flex h-9 items-center gap-1.5 rounded-xl bg-black/55 pl-3 pr-2 text-sm font-bold text-white"
                >
                  {p}
                  <X size={14} strokeWidth={3} aria-hidden />
                </button>
              ))}
            </div>
          )}
          <input
            ref={input}
            id={id}
            role="combobox"
            aria-expanded={open}
            aria-controls={`${id}-list`}
            autoComplete="off"
            enterKeyHint="done"
            placeholder={hint}
            value={typed}
            onFocus={() => onOpen(true)}
            onChange={(e) => {
              setTyped(e.target.value);
              onOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") close();
              if (e.key === "Enter") {
                e.preventDefault();
                // Enter takes the only row left, and otherwise nothing.
                if (typed && rows.length === 1) tap(rows[0]);
              }
            }}
          />
        </div>
        {open ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              close();
            }}
            className="h-11 px-2 text-sm font-bold"
          >
            Done
          </button>
        ) : (
          <span aria-hidden className="flex h-11 w-11 items-center justify-center text-[#b4b4b4]">
            <ChevronDown size={22} />
          </span>
        )}
      </div>
      {open && (
        <div id={`${id}-list`} role="listbox" aria-label={label} aria-multiselectable={!one} className="flow-list thin-scrollbar">
          {rows.map((o) => {
            const on = picked.includes(o);
            return (
              <button
                key={o}
                type="button"
                role="option"
                aria-selected={on}
                disabled={full && !on}
                onClick={() => tap(o)}
                className={`flex h-12 w-full items-center justify-between rounded-[13px] px-3 text-left text-base font-bold hover:bg-[#2a2a2a] disabled:text-[#8f8f8f] ${on ? "bg-[#262626]" : ""}`}
              >
                {o}
                {on && <Check size={21} strokeWidth={3} aria-hidden className="text-accent" />}
              </button>
            );
          })}
          {rows.length === 0 && <p className="px-3 py-3.5 text-[15px] text-[#b4b4b4]">Nothing matches. Try a shorter word.</p>}
        </div>
      )}
    </div>
  );
}
