"use client";

import { useCallback, useState } from "react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { VAULT_HINT, firstHide, type HintStore } from "@/lib/chat-vault";

const browser: HintStore = {
  read: async (name) => localStorage.getItem(name),
  write: async (name, text) => localStorage.setItem(name, text),
};

/** How to get back into the Vault, told when the first chat goes into it. */
export function useVaultHint() {
  const [open, setOpen] = useState(false);
  const hidden = useCallback(async () => {
    if (await firstHide(browser)) setOpen(true);
  }, []);
  const close = () => setOpen(false);
  const hint = (
    <BottomSheet open={open} onClose={close} title={VAULT_HINT.title}>
      <div className="text-sm leading-5 text-muted">
        <p>{VAULT_HINT.intro}</p>
        <ol>
          {VAULT_HINT.ways.map((way, i) => (
            <li key={way} className="mt-3 flex items-center gap-3 text-foreground">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-border text-xs font-bold">
                {i + 1}
              </span>
              <span className="min-w-0 flex-1">{way}</span>
            </li>
          ))}
        </ol>
        <p className="mt-4">{VAULT_HINT.again}</p>
        <button
          type="button"
          onClick={close}
          className="mb-3 mt-3 flex h-12 w-full items-center justify-center rounded-2xl bg-accent text-sm font-extrabold text-accent-ink transition-transform active:scale-[0.99]"
        >
          {VAULT_HINT.done}
        </button>
      </div>
    </BottomSheet>
  );
  return { hint, hidden };
}
