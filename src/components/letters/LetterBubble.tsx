"use client";

/**
 * A letter in the thread.
 *
 * It arrives sealed. Tapping cracks the wax where it sits — in the chat,
 * not on a screen of its own — and the paper rises out of the envelope far
 * enough to read the first lines. Tapping the paper opens it properly.
 *
 * The words are not in the message, so the first tap is also the fetch:
 * nobody who has not broken the seal has ever had them on their device.
 */

import { useCallback, useId, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  readOpenedLetter,
  type LetterCard,
  type OpenedLetter,
} from "@hypefy/core/dm-letter";
import { LetterCover, LetterSheet } from "./LetterArt";

const COVER = 230;
/** The cover's own height at that width (306 x 202 in core). */
const COVER_TALL = Math.round((COVER * 202) / 306);
/**
 * How far the paper stands above the envelope once the seal is broken.
 *
 * It used to be 196, nearly the whole sheet, and the letter towered over
 * its own envelope with its first lines cut off the top — not what was
 * drawn (Naitik, 31 Dec). 124 shows the greeting and the first lines and
 * leaves the envelope the taller half, as the drawing has it.
 */
const PEEK = 124;
/** How much of the paper hides behind the envelope's front. */
const TUCK = 34;

export function LetterBubble({
  card,
  messageId,
  mine,
  senderName,
  toName,
  onRead,
  onOpened,
}: {
  card: LetterCard;
  messageId: string;
  mine: boolean;
  senderName?: string | null;
  toName?: string | null;
  /** Opens the letter full screen once it is out of the envelope. */
  onRead: (letter: OpenedLetter, card: LetterCard) => void;
  /** The sender's copy of the message learns "opened" through realtime;
   *  this is for the reader's own screen, which asked for it. */
  onOpened?: () => void;
}) {
  const sealId = useId().replace(/:/g, "");
  const [stage, setStage] = useState<"sealed" | "cracking" | "out">("sealed");
  const [letter, setLetter] = useState<OpenedLetter | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const breakSeal = useCallback(async () => {
    if (busy || stage !== "sealed") return;
    setBusy(true);
    setFailed(false);
    const supabase = createClient();
    const { data, error } = await supabase.rpc("open_letter", { p_message_id: messageId });
    const opened = error ? null : readOpenedLetter(data);
    setBusy(false);
    if (!opened) {
      setFailed(true);
      return;
    }
    setLetter(opened);
    setStage("cracking");
    if (!mine) onOpened?.();
    window.setTimeout(() => setStage("out"), 520);
  }, [busy, messageId, mine, onOpened, stage]);

  const label = mine
    ? card.opened
      ? `Your letter to @${toName ?? "them"}, opened. Tap to read it`
      : `Your letter to @${toName ?? "them"}, still sealed`
    : `Letter from @${senderName ?? "them"}. Tap to break the seal`;

  return (
    <div style={{ width: COVER }}>
      {/* While the seal holds there is nothing above the envelope, so the
          bubble is only as tall as the envelope. The room for the paper
          opens up as the paper rises, instead of sitting there empty
          (Naitik, 31 Dec: "the page coming tooo much up" left a gap). */}
      <div
        style={{
          position: "relative",
          width: COVER,
          height: COVER_TALL + (stage === "out" ? PEEK : 0),
          transition: "height .62s cubic-bezier(.25,.8,.3,1)",
        }}
      >
        {/* The paper, behind the envelope, climbing out of it. The window
            shows its TOP, which is where a letter starts. */}
        <div
          style={{
            position: "absolute",
            left: 18,
            top: 0,
            width: COVER - 36,
            height: PEEK + TUCK,
            overflow: "hidden",
            pointerEvents: stage === "out" ? "auto" : "none",
          }}
        >
          <button
            type="button"
            onClick={() => letter && onRead(letter, card)}
            aria-label="Read the letter"
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              border: 0,
              padding: 0,
              background: "none",
              cursor: "pointer",
              transform: `translateY(${stage === "out" ? 0 : PEEK + TUCK}px)`,
              transition: "transform .62s cubic-bezier(.25,.8,.3,1)",
              filter: "drop-shadow(0 6px 10px rgba(0,0,0,.4))",
            }}
          >
            {letter ? (
              <LetterSheet
                paper={letter.paper}
                font={letter.font}
                ink={letter.ink}
                body={letter.body}
                items={letter.items}
                to={toName}
                from={senderName}
                width={COVER - 36}
                rounded={6}
              />
            ) : null}
          </button>
        </div>
        {/* The envelope. Over the paper, so the paper slides out of it. */}
        <button
          type="button"
          onClick={breakSeal}
          disabled={stage !== "sealed" || busy}
          aria-label={label}
          style={{
            position: "absolute",
            left: 0,
            bottom: 0,
            border: 0,
            padding: 0,
            background: "none",
            cursor: stage === "sealed" ? "pointer" : "default",
            filter: "drop-shadow(0 8px 14px rgba(0,0,0,.45))",
          }}
        >
          <LetterCover
            envelope={card.envelope}
            wax={card.wax}
            stamp={card.stamp}
            to={toName}
            width={COVER}
            // Your own letter shows a broken seal once they have opened it.
            broken={stage !== "sealed" || (mine && card.opened)}
            sealId={sealId}
          />
        </button>
      </div>
      <p style={{ margin: "6px 2px 0", fontSize: 12, color: "#9a9a9a" }}>
        {failed
          ? "That letter could not be opened. Try again."
          : stage === "out"
            ? "Tap the letter to read it"
            : busy
              ? "Opening"
              : mine
                ? card.opened
                  ? `Opened by @${toName ?? "them"}. Tap to read it back`
                  : "Sealed. You can still take it back"
                : "Tap to break the seal"}
      </p>
    </div>
  );
}
