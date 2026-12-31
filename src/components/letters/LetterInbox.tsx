"use client";

/**
 * The Inbox: every letter you have been sent, and every one you sent.
 *
 * Rows, as Naitik drew it and asked for again on 31 Dec: the envelope
 * itself as the thumbnail, who it is from, whether the seal is still
 * whole, and when it came. Two tabs, Received and Sent, and the feather
 * that writes a new one.
 */

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Feather } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Avatar } from "@/components/ui/Avatar";
import { letterWhen, readOpenedLetter, type LetterRow, type OpenedLetter } from "@hypefy/core/dm-letter";
import { LetterCover } from "./LetterArt";
import { LetterReader } from "./LetterReader";
import { hideStyle, useHideOnScroll } from "@/lib/use-hide-on-scroll";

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
  // Letters opened on this screen, so a row stops saying "Not opened yet"
  // the moment you break its seal. Kept beside the server's list rather
  // than copied over it, which would go stale on the next draw.
  const [justOpened, setJustOpened] = useState<string[]>([]);
  const [reading, setReading] = useState<{ letter: OpenedLetter; from: string | null; to: string | null } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const hidden = useHideOnScroll();

  const here = (box === "in" ? received : sent).map((r) =>
    justOpened.includes(r.messageId) ? { ...r, opened: true } : r,
  );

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
    if (box === "in") setJustOpened((cur) => (cur.includes(r.messageId) ? cur : [...cur, r.messageId]));
  };

  return (
    <div className="min-h-dvh bg-background pb-28">
      <header
        className="sticky top-0 z-20 flex h-[calc(3.5rem+var(--sat))] items-center gap-1 bg-background px-2 pt-[var(--sat)] will-change-transform motion-reduce:transition-none"
        style={hideStyle(hidden)}
      >
        <Link href="/messages" aria-label="Back to Messages" className="flex h-10 w-10 items-center justify-center rounded-full text-foreground hover:bg-white/5">
          <ArrowLeft size={21} />
        </Link>
        <h1 className="text-[22px] font-extrabold tracking-[-0.02em]">Inbox</h1>
      </header>

      {/* Received / Sent, underlined — the app's own tab row. */}
      <div className="flex border-b border-white/8">
        {(["in", "out"] as const).map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={box === k}
            onClick={() => setBox(k)}
            className={`relative flex-1 pb-3 pt-1 text-[14.5px] font-bold transition-colors ${box === k ? "text-foreground" : "text-muted"}`}
          >
            {k === "in" ? "Received" : "Sent"}
            {box === k && <span className="absolute inset-x-6 bottom-0 h-[2.5px] rounded-full bg-foreground" />}
          </button>
        ))}
      </div>

      {here.length === 0 ? (
        <p className="px-8 pt-14 text-center text-[14.5px] leading-6 text-muted">
          {box === "in"
            ? "No letters yet. When somebody writes you one it arrives sealed."
            : "You have not sent a letter yet. Write one from a chat, or with the feather below."}
        </p>
      ) : (
        <ul className="flex flex-col gap-2.5 px-3 pt-3">
          {here.map((r) => (
            <li key={r.messageId}>
              <button
                type="button"
                onClick={() => void open(r)}
                className="flex w-full items-center gap-3 rounded-[18px] bg-elevated p-2.5 text-left transition-transform active:scale-[0.99]"
              >
                {/* The envelope itself, small: you know your letters by
                    their paper before you know them by a name. */}
                <span className="overflow-hidden rounded-[10px]">
                  <LetterCover
                    envelope={r.envelope}
                    wax={r.wax}
                    stamp={r.stamp}
                    width={104}
                    broken={r.opened}
                    sealId={`row-${r.messageId}`}
                  />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="text-[12.5px] text-faint">{box === "in" ? "Sent by" : "Sent to"}</span>
                    <span className="shrink-0 text-[12px] text-faint">{letterWhen(r.createdAt)}</span>
                  </span>
                  <span className="mt-1 flex items-center gap-2">
                    <Avatar name={r.withName ?? r.withUsername ?? "Someone"} hue={r.withHue} src={r.withAvatar ?? undefined} size={26} />
                    <span className="truncate text-[15px] font-extrabold text-foreground">
                      {r.withName ?? r.withUsername ?? "Someone"}
                    </span>
                  </span>
                  <span className="mt-1.5 flex items-center gap-1.5 text-[12.5px]">
                    {!r.opened && <span className="h-[7px] w-[7px] rounded-full bg-accent" />}
                    <span className={r.opened ? "text-faint" : "font-semibold text-accent"}>
                      {busy === r.messageId
                        ? "Opening"
                        : failed === r.messageId
                          ? "Could not open it"
                          : r.opened
                            ? "Opened"
                            : box === "in"
                              ? "Not opened yet"
                              : "Not opened yet"}
                    </span>
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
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
