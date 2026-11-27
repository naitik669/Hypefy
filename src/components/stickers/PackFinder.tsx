"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Loader2, ScanLine, X } from "lucide-react";
import {
  PACK_CARD_BUTTON,
  formatPackCode,
  normalisePackCode,
  packByline,
  packCardState,
  type StickerPack,
} from "@hypefy/core/sticker-packs";
import { createClient } from "@/lib/supabase/client";
import { packByCode, savePack } from "@/lib/sticker-pack-store";
import { PackCover } from "@/components/stickers/PackCover";
import { PackScanner } from "@/components/stickers/PackScanner";

/** The same words for every way a code can open nothing (see packByCode). */
export const NO_PACK = "No pack opens with that code. It may have been deleted, or it's only for people its maker sent it to.";

/**
 * One found pack with its button: Add, or what it already is to you.
 * Shared by typed codes and scans; nothing is added until Add is tapped.
 */
export function PackFound({
  pack,
  viewerId,
  rail,
  onAdded,
}: {
  pack: StickerPack;
  viewerId: string;
  rail: readonly StickerPack[];
  onAdded: (p: StickerPack) => void;
}) {
  const supabase = createClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const state = packCardState({ packId: pack.id, ownerId: pack.owner.id }, viewerId, [...rail, pack]);

  async function add() {
    setBusy(true);
    setError(null);
    const res = await savePack(supabase, pack.code);
    setBusy(false);
    if (!res.ok) return setError(res.error === "No such pack" ? NO_PACK : res.error);
    onAdded(res.value);
  }

  return (
    <div data-pack-found className="flex flex-col gap-1.5 rounded-[18px] border border-[#2a2a2a] bg-[#1e1e1e] p-3">
      <div className="flex items-center gap-3">
        <PackCover stickers={pack.stickers} coverId={pack.coverStickerId} size={48} />
        <span className="flex min-w-0 flex-1 flex-col leading-tight">
          <b className="truncate text-[14px] font-extrabold">{pack.name}</b>
          <span className="truncate text-[11.5px] font-semibold text-[#8a8a8a]">{packByline(pack)}</span>
        </span>
        {state === "add" ? (
          <button
            type="button"
            onClick={() => void add()}
            disabled={busy}
            className="flex h-[34px] min-w-[56px] items-center justify-center rounded-xl bg-[#a3e635] px-3.5 text-[12.5px] font-extrabold text-[#0a0a0a] disabled:opacity-70"
          >
            {busy ? <Loader2 size={14} className="animate-spin" aria-label="Adding" /> : "Add"}
          </button>
        ) : (
          <span className="flex items-center gap-1 text-[12px] font-bold text-[#8a8a8a]">
            <Check size={13} />
            {PACK_CARD_BUTTON[state]}
          </span>
        )}
      </div>
      {error && <p role="alert" className="text-[11.5px] text-danger">{error}</p>}
    </div>
  );
}

/**
 * Adding someone's pack by its code: typed, or scanned with Scan one.
 * Spaces, dashes and case don't matter. Reached from the rail's plus.
 */
export function PackFinder({
  currentUserId,
  rail,
  startScanning = false,
  onAdded,
  onClose,
}: {
  currentUserId: string;
  rail: readonly StickerPack[];
  startScanning?: boolean;
  /** The pack as the server now has it, on your rail. */
  onAdded: (p: StickerPack) => void;
  onClose: () => void;
}) {
  const supabase = createClient();
  const [typed, setTyped] = useState("");
  const [scanning, setScanning] = useState(startScanning);
  const [looking, setLooking] = useState(false);
  const [found, setFound] = useState<StickerPack | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (scanning) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose, scanning]);

  async function look(code: string) {
    setLooking(true);
    setError(null);
    setFound(null);
    const res = await packByCode(supabase, code);
    setLooking(false);
    if (!res.ok) return setError(res.error);
    if (!res.value) return setError(NO_PACK);
    setFound(res.value);
  }

  const code = normalisePackCode(typed);

  const added = (p: StickerPack) => {
    setFound(p);
    onAdded(p);
  };

  if (scanning) {
    return (
      <>
        <PackScanner
          onCode={(c) => { setTyped(formatPackCode(c)); void look(c); }}
          onType={() => setScanning(false)}
          onClose={onClose}
        />
        {(found || error || looking) &&
          typeof document !== "undefined" &&
          createPortal(
            <div className="fixed inset-x-4 bottom-24 z-[95] text-white">
              {looking ? (
                <div className="flex h-[72px] items-center justify-center rounded-[18px] bg-[#1e1e1e]"><Loader2 size={20} className="animate-spin" /></div>
              ) : found ? (
                <PackFound pack={found} viewerId={currentUserId} rail={rail} onAdded={added} />
              ) : (
                <p role="alert" className="rounded-[18px] bg-[#1e1e1e] p-3 text-center text-[12.5px] font-semibold">{error}</p>
              )}
            </div>,
            document.body,
          )}
      </>
    );
  }

  const body = (
    <div className="fixed inset-0 z-[80] flex items-stretch justify-center bg-black/60 sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Add a pack with its code"
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full flex-col overflow-hidden bg-background sm:h-auto sm:w-[420px] sm:rounded-3xl sm:border sm:border-border sm:bg-elevated"
      >
        <header className="flex shrink-0 items-center gap-3 px-4 pb-2 pt-4">
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-9 w-9 items-center justify-center rounded-full text-muted hover:bg-white/5 hover:text-foreground">
            <X size={20} />
          </button>
          <span className="flex min-w-0 flex-1 flex-col leading-tight">
            <span className="text-[15px] font-extrabold">Add with a code</span>
            <span className="text-[11.5px] font-semibold text-muted">Eight characters, like K7Q2-M9XD</span>
          </span>
        </header>
        <form
          className="flex flex-col gap-3 px-4 pb-5 pt-3"
          onSubmit={(e) => { e.preventDefault(); if (code) void look(code); }}
        >
          <label htmlFor="pack-code" className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">Pack code</label>
          <input
            id="pack-code"
            value={typed}
            autoFocus
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={12}
            onChange={(e) => { setTyped(e.target.value); setError(null); setFound(null); }}
            placeholder="K7Q2-M9XD"
            className="block h-12 w-full rounded-[14px] border border-border bg-surface px-3.5 text-center text-[17px] font-extrabold tracking-[0.12em] text-foreground outline-none placeholder:text-faint focus:border-white/25"
          />
          {error && <p role="alert" className="text-center text-[12px] text-danger">{error}</p>}
          {found && <PackFound pack={found} viewerId={currentUserId} rail={rail} onAdded={added} />}
          <button
            type="submit"
            disabled={!code || looking}
            className="flex h-12 w-full items-center justify-center rounded-2xl bg-foreground text-[14px] font-extrabold text-background transition disabled:opacity-40"
          >
            {looking ? <Loader2 size={16} className="animate-spin" aria-label="Looking" /> : "Find pack"}
          </button>
          <button
            type="button"
            onClick={() => { setError(null); setFound(null); setScanning(true); }}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-surface text-[13px] font-bold text-foreground"
          >
            <ScanLine size={16} />
            Scan one
          </button>
        </form>
      </div>
    </div>
  );
  return typeof document === "undefined" ? null : createPortal(body, document.body);
}
