"use client";

/**
 * The Inbox: every letter you have been sent, and every one you sent.
 *
 * The newest few are a pile, the way letters actually sit, and the rest are
 * a grid. The pile folds itself away as you scroll, like the "Since last
 * night" line on Home (Naitik, 31 Dec) — it is the greeting, not the list.
 */

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Feather } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { hideStyle, useHideOnScroll } from "@/lib/use-hide-on-scroll";
import { readOpenedLetter, readStamp, type LetterRow, type OpenedLetter } from "@hypefy/core/dm-letter";
import { LetterCover } from "./LetterArt";
import { LetterReader } from "./LetterReader";

/** The pile keeps the newest three; anything older is grid. */
const PILE = 3;

export function LetterInbox({
  received,
  sent,
  myUsername,
}: {
  received: LetterRow[];
  sent: LetterRow[];
  myUsername: string | null;
}) {
  const [box, setBox] = useState<"in" | "out">("in");
  const [folded, setFolded] = useState(false);
  const [reading, setReading] = useState<{ letter: OpenedLetter; from: string | null; to: string | null } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const seen = useRef(0);
  // The header slides away like every other header in the app.
  const hidden = useHideOnScroll();

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      // Folds on the way down, comes back when you scroll up to the top.
      if (y > seen.current + 8 && y > 40) setFolded(true);
      else if (y < 24) setFolded(false);
      seen.current = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const rows = box === "in" ? received : sent;
  const pile = folded ? [] : rows.slice(0, PILE);
  const grid = folded ? rows : rows.slice(PILE);

  const open = async (r: LetterRow) => {
    setBusy(r.messageId);
    setFailed(null);
    const { data, error } = await createClient().rpc("open_letter", { p_message_id: r.messageId });
    const letter = error ? null : readOpenedLetter(data);
    setBusy(null);
    if (!letter) {
      setFailed(r.messageId);
      return;
    }
    setReading({
      letter,
      from: box === "in" ? r.withUsername : myUsername,
      to: box === "in" ? myUsername : r.withUsername,
    });
  };

  return (
    <div className="min-h-dvh bg-background pb-24">
      <header
        className="sticky top-0 z-20 flex h-[calc(3.5rem+var(--sat))] items-center gap-2 bg-background px-2 pt-[var(--sat)] will-change-transform motion-reduce:transition-none"
        style={hideStyle(hidden)}
      >
        <Link href="/messages" aria-label="Back to Messages" className="flex h-10 w-10 items-center justify-center rounded-full text-foreground hover:bg-white/5">
          <ArrowLeft size={21} />
        </Link>
        <h1 className="text-[22px] font-extrabold tracking-[-0.02em]">Letters</h1>
      </header>

      {/* The pile: the newest few, leaning on each other. */}
      <div
        className="overflow-hidden px-4 transition-[height,opacity] duration-300 motion-reduce:transition-none"
        style={{ height: pile.length ? 188 : 0, opacity: pile.length ? 1 : 0 }}
      >
        <div className="relative h-[170px]">
          {pile.map((r, i) => (
            <button
              key={r.messageId}
              type="button"
              onClick={() => void open(r)}
              aria-label={`${box === "in" ? "Letter from" : "Your letter to"} @${r.withUsername ?? "them"}`}
              className="absolute left-1/2 top-2 origin-bottom drop-shadow-xl transition-transform"
              style={{ transform: `translateX(-50%) translateY(${i * 9}px) rotate(${[-4, 3, -2][i] ?? 0}deg) scale(${1 - i * 0.04})`, zIndex: PILE - i }}
            >
              <LetterCover envelope={r.envelope} wax={r.wax} stamp={readStamp(r.stamp)} to={box === "in" ? myUsername : r.withUsername} width={238} sealId={`pile-${r.messageId}`} broken={r.opened} />
            </button>
          ))}
        </div>
      </div>

      {/* Received / Sent. The sender's own letters are a record, not a read:
          opening one never counts as the recipient opening it. */}
      <div className="flex gap-2 px-4 pb-3 pt-1">
        {(["in", "out"] as const).map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={box === k}
            onClick={() => setBox(k)}
            className={`h-9 rounded-full px-4 text-[13.5px] font-bold transition-colors ${box === k ? "bg-foreground text-background" : "bg-white/6 text-muted"}`}
          >
            {k === "in" ? "Received" : "Sent"}
          </button>
        ))}
      </div>

      {rows.length === 0 ? (
        <p className="px-6 pt-10 text-center text-[14.5px] leading-6 text-muted">
          {box === "in" ? "No letters yet. When somebody writes you one it arrives sealed." : "You have not sent a letter yet. Write one from a chat, or from the feather below."}
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-3 px-4">
          {grid.map((r) => (
            <button key={r.messageId} type="button" onClick={() => void open(r)} className="flex flex-col items-center gap-2 rounded-2xl bg-white/4 p-3 text-left active:scale-[0.98]">
              <LetterCover envelope={r.envelope} wax={r.wax} stamp={readStamp(r.stamp)} to={box === "in" ? myUsername : r.withUsername} width={146} sealId={`grid-${r.messageId}`} broken={r.opened} />
              <span className="w-full truncate text-[13px] font-bold text-foreground">
                {box === "in" ? "From" : "To"} @{r.withUsername ?? "them"}
              </span>
              <span className="w-full truncate text-[11.5px] text-faint">
                {busy === r.messageId ? "Opening" : failed === r.messageId ? "Could not open it" : r.opened ? "Opened" : box === "in" ? "Sealed" : "Not opened yet"}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Write: a feather, not a plus (Naitik, 31 Dec). It goes through the
          people picker, because a letter is written to somebody. */}
      <Link
        href="/messages/new"
        aria-label="Write a letter"
        className="fixed bottom-24 right-5 flex h-14 items-center gap-2 rounded-[20px] bg-foreground px-5 text-[15px] font-extrabold text-background shadow-xl active:scale-95"
      >
        <Feather size={19} /> Write
      </Link>

      {reading && <LetterReader letter={reading.letter} from={reading.from} to={reading.to} onClose={() => setReading(null)} />}
    </div>
  );
}
