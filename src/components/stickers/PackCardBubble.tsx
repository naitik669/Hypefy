"use client";

import Link from "next/link";
import { Check, Loader2 } from "lucide-react";
import { PACK_CARD_BUTTON, packCardLine, type PackCard, type PackCardState } from "@hypefy/core/sticker-packs";
import { StickerImage } from "@/components/stickers/StickerImage";

/**
 * A pack card in a thread (board g4, D4 C): the message itself, not a link
 * and not a forward. Three of the pack's own stickers fanned on the art,
 * the name, who made it, and one button.
 *
 * The button is about whoever is reading — `state` comes from
 * packCardState, never from the message. The maker reads "Yours already",
 * someone who has added it reads "In your stickers", and everyone else gets
 * Add pack, which adds it without leaving the chat. Tapping the art opens
 * the whole pack.
 */
export function PackCardBubble({
  card,
  state,
  by,
  mine,
  busy,
  error,
  onAdd,
}: {
  card: PackCard;
  state: PackCardState;
  /** Who made it, as the second line says it, or null when we can't say. */
  by: string | null;
  /** Sent by whoever is reading: the card sits on their side. */
  mine: boolean;
  busy?: boolean;
  error?: string | null;
  onAdd: () => void;
}) {
  const [front, left, right] = card.cover;
  const art = { width: 106, height: 106 };
  return (
    <div
      data-pack-card
      className={`w-[252px] overflow-hidden rounded-[20px] border border-[#2a2a2a] bg-[#141414] text-white ${mine ? "rounded-br-md" : "rounded-bl-md"}`}
    >
      <Link
        href={`/stickers/p/${card.code}`}
        aria-label={`Open ${card.name}`}
        className="relative block h-[130px] bg-[radial-gradient(120%_100%_at_50%_0%,#262626,#141414)]"
      >
        {left && (
          <span className="absolute bottom-1.5 left-5" style={{ transform: "rotate(-8deg)" }}>
            <StickerImage sticker={left} box={art} />
          </span>
        )}
        {right && (
          <span className="absolute bottom-1.5 right-4" style={{ transform: "rotate(7deg)" }}>
            <StickerImage sticker={right} box={art} />
          </span>
        )}
        {front && (
          <span className="absolute bottom-1.5 left-1/2 z-[1]" style={{ transform: "translateX(-50%) rotate(-1deg)" }}>
            <StickerImage sticker={front} box={art} />
          </span>
        )}
      </Link>
      <div className="flex flex-col gap-[3px] px-3.5 pb-3.5 pt-3">
        <span className="truncate text-[15px] font-extrabold">{card.name}</span>
        <span className="text-[11.5px] font-semibold text-[#8a8a8a]">{packCardLine(card.count, by)}</span>
        {state === "add" ? (
          <button
            type="button"
            onClick={onAdd}
            disabled={busy}
            className="mt-2.5 flex h-[38px] items-center justify-center rounded-xl bg-[#a3e635] text-[13px] font-extrabold text-[#0a0a0a] transition active:scale-[0.99] disabled:opacity-70"
          >
            {busy ? <Loader2 size={15} className="animate-spin" aria-label="Adding" /> : PACK_CARD_BUTTON.add}
          </button>
        ) : (
          <span data-pack-card-done className="mt-2.5 flex h-[38px] items-center justify-center gap-1.5 rounded-xl bg-[#1e1e1e] text-[13px] font-bold text-[#8a8a8a]">
            <Check size={14} />
            {PACK_CARD_BUTTON[state]}
          </span>
        )}
        {error && <p role="alert" className="pt-1.5 text-[11.5px] text-danger">{error}</p>}
      </div>
    </div>
  );
}
