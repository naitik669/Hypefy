"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { describeParts } from "@/lib/schedule-send";
import { CountdownWhen } from "@/components/shows/CountdownWhen";
import { StyleCarousel } from "@/components/shows/StyleCarousel";
import { PollFace } from "@/components/shows/ShowPoll";
import { lookFor } from "@/lib/show-looks";
import {
  MAX_POLL_OPTION,
  MAX_POLL_OPTIONS,
  MAX_POLL_QUESTION,
  MIN_POLL_OPTIONS,
} from "@/lib/chat-poll";
import {
  MAX_STICKER_LINE,
  POLL_STYLES,
  type AddYoursPayload,
  type CountdownPayload,
  type PollPayload,
  type PollStyle,
  type QuestionPayload,
  type QuizPayload,
} from "@/lib/show-layers";

import { cardIsBlank, cardProblem, type CardLayer, type CardPayload } from "@hypefy/core/show-cards";

export {
  CARD_TYPES,
  blankCard,
  cardIsBlank,
  cardProblem,
  isCard,
  isCardType,
  tidyCard,
  type CardLayer,
  type CardPayload,
  type CardType,
} from "@hypefy/core/show-cards";

const POLL_STYLE_NAME: Record<PollStyle, string> = {
  rows: "Rows",
  versus: "Versus",
  split: "Split",
  columns: "Columns",
};

/** The icon for each poll style: filled, as the music styles' are. */
const POLL_STYLE_ICON: Record<PollStyle, React.ReactNode> = {
  rows: (
    <svg aria-hidden width="26" height="26" viewBox="0 0 24 24" fill="currentColor">
      <rect x="3" y="4" width="18" height="4.5" rx="2" />
      <rect x="3" y="10" width="13" height="4.5" rx="2" />
      <rect x="3" y="16" width="8" height="4.5" rx="2" />
    </svg>
  ),
  versus: (
    <svg aria-hidden width="26" height="26" viewBox="0 0 24 24" fill="currentColor">
      <rect x="2.5" y="5" width="8.5" height="14" rx="2.5" />
      <rect x="13" y="5" width="8.5" height="14" rx="2.5" opacity="0.55" />
    </svg>
  ),
  split: (
    <svg aria-hidden width="26" height="26" viewBox="0 0 24 24" fill="currentColor">
      <rect x="3" y="4" width="11" height="4" rx="2" />
      <rect x="15" y="4" width="6" height="4" rx="2" opacity="0.55" />
      <rect x="3" y="11" width="18" height="2.5" rx="1.25" opacity="0.55" />
      <rect x="3" y="16" width="18" height="2.5" rx="1.25" opacity="0.55" />
    </svg>
  ),
  columns: (
    <svg aria-hidden width="26" height="26" viewBox="0 0 24 24" fill="currentColor">
      <rect x="3" y="7" width="5" height="13" rx="1.6" />
      <rect x="9.5" y="12" width="5" height="8" rx="1.6" opacity="0.55" />
      <rect x="16" y="15" width="5" height="5" rx="1.6" opacity="0.55" />
    </svg>
  ),
};

/**
 * A poll or a question, written on the sticker itself.
 *
 * The sticker is drawn in its own colour at the middle of the screen and
 * every line of it is a field: tap the question to change it, tap an
 * option to change it, add one, take one away. What was a sheet with a
 * form in it is now the thing being made.
 */
export function CardEditor({
  layer,
  onChange,
  onDone,
}: {
  layer: CardLayer;
  onChange: (payload: CardPayload) => void;
  onDone: () => void;
}) {
  const look = lookFor(layer.type, layer.look, layer.tint);
  const problem = cardProblem(layer);
  const blank = cardIsBlank(layer);
  const field = "w-full min-w-0 bg-transparent outline-none placeholder:opacity-55";

  return (
    <div
      className="absolute inset-0 z-30 flex flex-col bg-black/40"
      onPointerDown={(e) => e.stopPropagation()}
      data-card-editor
    >
      <div className="flex items-center justify-between px-4 pt-3">
        <span className="text-[13px] font-bold text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.6)]">
          Tap any line to change it
        </span>
        <button
          type="button"
          onClick={onDone}
          disabled={!!problem && !blank}
          className="h-10 rounded-xl bg-white px-5 text-sm font-extrabold text-black transition active:scale-95 disabled:opacity-50"
        >
          Done
        </button>
      </div>

      <div className="flex flex-1 flex-col items-center justify-center px-6">
        {layer.type === "poll" ? (
          <PollCard layer={layer} onChange={onChange} field={field} />
        ) : (
        <div
          style={{ ...look.box, width: "100%", maxWidth: 300, boxSizing: "border-box", transform: "rotate(-2deg)" }}
          className="flex flex-col gap-2.5 shadow-[0_16px_40px_rgba(0,0,0,0.45)]"
        >
          {layer.type === "question" || layer.type === "slider" || layer.type === "addyours" ? (
            <>
              {layer.type === "addyours" && (
                <span style={{ ...look.title, fontSize: 10.5, letterSpacing: "0.1em" }} className="text-center">
                  ADD YOURS
                </span>
              )}
              <label className="contents">
                <span className="sr-only">
                  {layer.type === "question" ? "What you are asking" : layer.type === "slider" ? "What they rate" : "The prompt"}
                </span>
                <input
                  autoFocus
                  value={(layer.payload as QuestionPayload).prompt}
                  maxLength={layer.type === "addyours" ? MAX_STICKER_LINE : MAX_POLL_QUESTION}
                  onChange={(e) =>
                    onChange(
                      layer.type === "addyours"
                        ? { ...(layer.payload as AddYoursPayload), prompt: e.target.value }
                        : { prompt: e.target.value },
                    )
                  }
                  placeholder={layer.type === "question" ? "Ask me anything" : layer.type === "slider" ? "How hyped are you?" : "Your desk setup"}
                  style={{ ...look.title, fontSize: 17 }}
                  className={`${field} text-center`}
                />
              </label>
              {layer.type === "question" && (
                <span style={{ ...look.sub, fontSize: 12 }} className="flex h-10 items-center rounded-[13px] bg-white/10 px-3">
                  Type something…
                </span>
              )}
              {layer.type === "slider" && (
                <span aria-hidden className="relative mx-1 my-2 block h-2.5 rounded-full" style={{ background: `${look.ink}33` }}>
                  <span className="absolute inset-y-0 left-0 w-2/3 rounded-full" style={{ background: look.ink }} />
                  <span className="absolute left-2/3 top-1/2 flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-[10px] text-base" style={{ background: look.ink, color: "#0a0a0a" }}>
                    ★
                  </span>
                </span>
              )}
              {layer.type === "addyours" && (
                <span style={{ ...look.sub, fontSize: 12 }} className="flex h-9 items-center justify-center rounded-[11px] bg-white/10">
                  + Add yours
                </span>
              )}
            </>
          ) : layer.type === "countdown" ? (
            <>
              <label className="contents">
                <span className="sr-only">What&rsquo;s coming</span>
                <input
                  autoFocus
                  value={(layer.payload as CountdownPayload).title}
                  maxLength={MAX_STICKER_LINE}
                  onChange={(e) => onChange({ ...(layer.payload as CountdownPayload), title: e.target.value })}
                  placeholder="Trip to Goa"
                  style={{ ...look.title, fontSize: 17 }}
                  className={`${field} text-center`}
                />
              </label>
              <CountdownField
                at={(layer.payload as CountdownPayload).at}
                look={look}
                onPick={(at) => onChange({ ...(layer.payload as CountdownPayload), at: at.toISOString() })}
              />
            </>
          ) : (
            <PollFields layer={layer} onChange={onChange} field={field} />
          )}
        </div>
        )}

        <p role="status" className="mt-4 min-h-5 text-center text-xs font-semibold text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.6)]">
          {problem && !blank ? problem : ""}
        </p>
      </div>

      {/*
        A poll's style, picked the way a song's is: the same row of icons,
        under the thing being made. The card above is drawn in the style
        picked, so what is written is what viewers get.
      */}
      {layer.type === "poll" && (
        <div className="pb-[max(1.5rem,var(--sab))]">
          <StyleCarousel
            label="Poll style"
            options={POLL_STYLES.map((s) => ({ key: s, name: POLL_STYLE_NAME[s], icon: POLL_STYLE_ICON[s] }))}
            value={(layer.payload as PollPayload).style ?? "rows"}
            onChange={(style) => onChange({ ...(layer.payload as PollPayload), style })}
          />
        </div>
      )}
    </div>
  );
}

/**
 * A poll written on the card it will be on the Show as: the viewer's own
 * drawing (PollFace) in the style picked, with each line a field.
 *
 * It used to be plain lines in every style, so picking Split or Columns
 * changed only the highlight under the icons and the creator saw the
 * layout for the first time after Done. A quiz has one style and keeps
 * PollFields.
 */
function PollCard({
  layer,
  onChange,
  field,
}: {
  layer: CardLayer;
  onChange: (payload: PollPayload) => void;
  field: string;
}) {
  const look = lookFor(layer.type, layer.look, layer.tint);
  const poll = layer.payload as PollPayload;
  const set = (next: Partial<PollPayload>) => onChange({ ...poll, ...next });
  /** A line still to be written is underlined, so it reads as a field. */
  const underline = `1.5px dashed ${look.ink}55`;

  return (
    <div
      style={{ width: "100%", maxWidth: 300, transform: "rotate(-2deg)", borderRadius: look.box.borderRadius }}
      className="shadow-[0_16px_40px_rgba(0,0,0,0.45)]"
    >
      <PollFace
        poll={poll}
        look={look}
        tally={poll.options.map(() => 0)}
        mine={null}
        revealed={false}
        disabled
        footer=""
        width="100%"
        edit={{
          question: (text) => (
            <label className="contents">
              <span className="sr-only">Question</span>
              <input
                autoFocus
                value={poll.question}
                maxLength={MAX_POLL_QUESTION}
                onChange={(e) => set({ question: e.target.value })}
                placeholder="Ask a question"
                style={{ ...text, fontSize: 17, paddingBottom: 4, borderBottom: `2px solid ${look.ink}55` }}
                className={field}
              />
            </label>
          ),
          option: (i, text) => (
            <label className="contents">
              <span className="sr-only">Option {i + 1}</span>
              <input
                value={poll.options[i]}
                maxLength={MAX_POLL_OPTION}
                onChange={(e) => set({ options: poll.options.map((o, j) => (j === i ? e.target.value : o)) })}
                placeholder={`Option ${i + 1}`}
                // The face's words wrap and clamp; a field is one line.
                style={{ ...text, display: "block", width: "100%", borderBottom: poll.options[i] ? "none" : underline }}
                className={field}
              />
            </label>
          ),
          remove: (i) =>
            poll.options.length > MIN_POLL_OPTIONS && (
              <button
                type="button"
                aria-label={`Remove option ${i + 1}`}
                onClick={() => set({ options: poll.options.filter((_, j) => j !== i) })}
                style={{ color: look.ink, position: "relative" }}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[8px] opacity-70"
              >
                <X size={13} strokeWidth={2.6} />
              </button>
            ),
          add:
            poll.options.length < MAX_POLL_OPTIONS ? (
              <button
                type="button"
                onClick={() => set({ options: [...poll.options, ""] })}
                style={{ ...look.title, fontSize: 13 }}
                className="flex h-9 items-center justify-center gap-1.5 rounded-[11px]"
              >
                <Plus size={14} strokeWidth={3} />
                Add option
              </button>
            ) : null,
        }}
      />
    </div>
  );
}

function PollFields({
  layer,
  onChange,
  field,
}: {
  layer: CardLayer;
  onChange: (payload: PollPayload | QuizPayload) => void;
  field: string;
}) {
  const look = lookFor(layer.type, layer.look, layer.tint);
  const poll = layer.payload as QuizPayload;
  const quiz = layer.type === "quiz";
  const set = (next: Partial<QuizPayload>) => onChange({ ...poll, ...next });

  return (
    <>
      <label className="contents">
        <span className="sr-only">Question</span>
        <input
          autoFocus
          value={poll.question}
          maxLength={MAX_POLL_QUESTION}
          onChange={(e) => set({ question: e.target.value })}
          placeholder={quiz ? "Ask a quiz question" : "Ask a question"}
          style={{ ...look.title, fontSize: 17, borderBottom: `2px solid ${look.ink}55` }}
          className={`${field} pb-1 text-center`}
        />
      </label>
      {poll.options.map((option, i) => (
        <label
          key={i}
          className="flex h-10 items-center gap-2 rounded-[13px] px-3"
          style={{ border: `1px solid ${look.ink}40` }}
        >
          <span className="sr-only">Option {i + 1}</span>
          <input
            value={option}
            maxLength={MAX_POLL_OPTION}
            onChange={(e) => set({ options: poll.options.map((o, j) => (j === i ? e.target.value : o)) })}
            placeholder={`Option ${i + 1}`}
            style={{ ...look.title, fontSize: 14, fontWeight: 700 }}
            className={field}
          />
          {quiz && (
            <button
              type="button"
              aria-label={`Option ${i + 1} is the right answer`}
              aria-pressed={poll.answer === i}
              onClick={() => set({ answer: i })}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px] text-sm font-black"
              style={
                poll.answer === i
                  ? { background: "#16a34a", color: "#ffffff" }
                  : { border: `2px solid ${look.ink}55`, color: look.ink }
              }
            >
              ✓
            </button>
          )}
          {poll.options.length > MIN_POLL_OPTIONS && (
            <button
              type="button"
              aria-label={`Remove option ${i + 1}`}
              onClick={() =>
                set({
                  options: poll.options.filter((_, j) => j !== i),
                  // The answer follows its option; removing it unmarks it.
                  ...(quiz ? { answer: poll.answer === i ? -1 : poll.answer > i ? poll.answer - 1 : poll.answer } : {}),
                })
              }
              style={{ color: look.ink }}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px] opacity-70"
            >
              <X size={14} strokeWidth={2.6} />
            </button>
          )}
        </label>
      ))}
      {poll.options.length < MAX_POLL_OPTIONS && (
        <button
          type="button"
          onClick={() => set({ options: [...poll.options, ""] })}
          style={{ ...look.title, fontSize: 13 }}
          className="flex h-9 items-center justify-center gap-1.5 rounded-[11px]"
        >
          <Plus size={14} strokeWidth={3} />
          Add option
        </button>
      )}
    </>
  );
}

/**
 * When the countdown ends, as one line on the card: tapping it opens the
 * picker the message scheduler uses. It was the browser's own date field,
 * which looks different on every phone and like none of this app.
 */
function CountdownField({ at, look, onPick }: { at: string; look: ReturnType<typeof lookFor>; onPick: (at: Date) => void }) {
  const [open, setOpen] = useState(false);
  const when = Number.isNaN(Date.parse(at)) ? null : describeParts(new Date(at), new Date());
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        style={{ ...look.title, fontSize: 14, border: `1px solid ${look.ink}40` }}
        className="flex h-10 items-center justify-between gap-2 rounded-[12px] px-3"
      >
        <span style={{ ...look.sub, fontSize: 11, fontWeight: 700 }}>Ends</span>
        <span className="truncate">{when ? `${when.day}, ${when.time}` : "Pick a time"}</span>
      </button>
      {open && <CountdownWhen open at={at} onClose={() => setOpen(false)} onPick={onPick} />}
    </>
  );
}
