"use client";

import { useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { voteLabel } from "@/lib/chat-poll";
import { pollLeaders, pollPercents } from "@hypefy/core/post-poll";
import type { Look } from "@/lib/show-looks";
import type { PollPayload, PollStyle, QuestionPayload } from "@/lib/show-layers";
import { onInk, pollShade, pollTones, revealed, seeded, stickerError, type Seeded } from "@/lib/show-stickers";

/** What the server knows about one poll on this Show. */
export type PollState = { tally: number[]; voters: number; mine: number | null };

/**
 * A poll on a Show, answered.
 *
 * One vote each — the primary key on show_votes says so (0183) — so the
 * counts are drawn as shares of the total, with the post poll's rounding:
 * whole percentages that add to exactly 100.
 *
 * Counts stay hidden until you answer — showing them first turns a
 * question into a bandwagon, which is the rule PollBubble already
 * follows.
 *
 * The tick is optimistic; the counts are not. A vote appears chosen
 * straight away because that is a fact about your own tap, but the
 * numbers are whatever the server returns.
 *
 * `state` arrives a moment after this mounts, because the thread fetches it
 * once the Show is already on screen. It comes in as a seed rather than
 * through a remount — see `seeded` — so a vote cast in that window is not
 * thrown away by the server's older idea of it.
 */
export function ShowPoll({
  showId,
  layerId,
  poll,
  look,
  state,
  isAuthor = false,
}: {
  showId: string;
  layerId: string;
  poll: PollPayload;
  look: Look;
  state?: PollState;
  /** Your own poll is for everyone else: you get the counts, not a vote. */
  isAuthor?: boolean;
}) {
  const [supabase] = useState(createClient);

  /**
   * The server's answer, fitted to this poll's options.
   *
   * Memoised because it is the seed's identity that says whether the server
   * has spoken again, and a fresh object every render would say yes for ever.
   */
  const seed = useMemo<PollState>(
    () => ({
      tally: state?.tally?.length === poll.options.length ? state.tally : poll.options.map(() => 0),
      voters: state?.voters ?? 0,
      mine: state?.mine ?? null,
    }),
    [state, poll.options],
  );

  const [held, setHeld] = useState<Seeded<PollState>>(() => ({ value: seed, seed }));
  // State rather than a ref: this is read while rendering, to decide what the
  // arriving seed is allowed to do, and a ref read in render is both a lint
  // error and a real staleness bug.
  const [touched, setTouched] = useState(false);
  const next = seeded(held, seed, touched);
  if (next !== held) setHeld(next);

  const { tally, voters, mine } = next.value;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const show = revealed(isAuthor, mine);

  async function choose(index: number) {
    if (busy || isAuthor) return;
    setBusy(true);
    setProblem(null);
    setTouched(true);
    const was = mine;
    // Tapping the one you already chose takes it back, which is what a
    // second tap plainly means and what the chat poll does.
    setHeld({ value: { tally, voters, mine: was === index ? null : index }, seed: next.seed });

    const { data, error } = await supabase.rpc("cast_show_vote", {
      p_show_id: showId,
      p_layer_id: layerId,
      p_choice: index,
    });
    setBusy(false);

    if (error) {
      setHeld({ value: { tally, voters, mine: was }, seed: next.seed });
      setProblem(stickerError(error));
      return;
    }
    const answer = data as { tally?: number[]; voters?: number } | null;
    setHeld({
      value: {
        tally: Array.isArray(answer?.tally) ? answer.tally : tally,
        voters: typeof answer?.voters === "number" ? answer.voters : voters,
        mine: was === index ? null : index,
      },
      seed: next.seed,
    });
  }

  return (
    <PollFace
      poll={poll}
      look={look}
      tally={tally}
      mine={mine}
      revealed={show}
      disabled={busy || isAuthor}
      onChoose={(i) => void choose(i)}
      footer={problem ?? (show ? voteLabel(voters) : "Tap to answer")}
      aside={isAuthor ? "Your poll" : mine !== null ? "Tap again to undo" : undefined}
    />
  );
}

const LETTERS = "ABCDEF";

/**
 * The fields of a poll being written, handed to PollFace so the card it is
 * written on is drawn in the style picked rather than as plain lines.
 *
 * Each one is given the type the face would have drawn its words in, so a
 * field reads at the same size and weight as the words that replace it.
 */
export type PollFaceEdit = {
  question: (text: React.CSSProperties) => React.ReactNode;
  option: (index: number, text: React.CSSProperties) => React.ReactNode;
  /** The way to take an option away, or nothing while there are only two. */
  remove: (index: number) => React.ReactNode;
  /** Where the footer goes: the way to add an option. */
  add: React.ReactNode;
};

/**
 * A Show poll as it is drawn, in the style its creator picked.
 *
 * Kept apart from the voting so the editor can draw the same poll while it
 * is being arranged, rather than a second, simpler picture of it that drifts.
 * The style decides how the options are laid out; the look (the sticker's
 * colour) decides what they are painted in, and the two are independent.
 *
 * Rows is the post poll's ballot card at sticker size, Versus its tiles,
 * Split puts the result in one bar over plain rows, and Columns stands the
 * tiles up as a bar chart. Of the seven post designs these are the four that
 * stay distinct on a Show: the ballot-tiles card is Versus inside a card,
 * and the sticker colour already is the card; the big rows are Rows scaled
 * up, and every sticker already pinches to any size.
 *
 * All four measure against the total, as percentages that add to exactly
 * 100, because a Show poll is one vote each and so has a total to measure
 * against. Chat's leader-relative `barWidth` is for chat polls, which can be
 * multiple choice.
 */
export function PollFace({
  poll,
  look,
  tally,
  mine,
  revealed: show,
  disabled,
  onChoose,
  footer,
  aside,
  edit,
  width = 236,
}: {
  poll: PollPayload;
  look: Look;
  tally: number[];
  mine: number | null;
  /** Whether the counts are on screen. */
  revealed: boolean;
  disabled: boolean;
  onChoose?: (index: number) => void;
  footer: string;
  aside?: string;
  /**
   * Drawn as the card the poll is written on: every line is a field, and
   * an option is a plain box rather than a button, since a field inside a
   * button is invalid and swallows the tap that should focus it.
   */
  edit?: PollFaceEdit;
  width?: number | string;
}) {
  const style: PollStyle = poll.style ?? "rows";
  const tones = pollTones(look.ink);
  const percents = pollPercents(tally);
  const leaders = pollLeaders(tally);
  const n = poll.options.length;
  const fillsUp = style === "versus" || style === "columns";

  /** Behind the winning options, the rest read quieter once counts show. */
  const quiet = (i: number) => (show && !leaders.has(i) ? 0.72 : 1);

  /** The split bar's colour for an option: yours in the ink, the rest in steps. */
  const others = poll.options.map((_, i) => i).filter((i) => i !== mine);
  const shade = (i: number) => (i === mine ? look.ink : pollShade(look.ink, others.indexOf(i)));

  const tap = (i: number) => ({
    type: "button" as const,
    disabled,
    "aria-pressed": mine === i,
    onClick: (e: React.MouseEvent) => {
      // The frame underneath moves between Shows on a tap.
      e.stopPropagation();
      onChoose?.(i);
    },
  });

  /** One option: a button to vote with, or a plain box on the card being written. */
  const choice = (i: number, style: React.CSSProperties, children: React.ReactNode, label?: string) =>
    edit ? (
      <span key={i} style={style}>
        {children}
      </span>
    ) : (
      <button key={i} {...tap(i)} aria-label={label} style={style}>
        {children}
      </button>
    );

  /** An option's words, or the field they are typed into. */
  const words = (i: number, text: React.CSSProperties) =>
    edit ? edit.option(i, text) : <span style={text}>{poll.options[i]}</span>;

  const shell = (i: number, framed = true): React.CSSProperties => ({
    position: "relative",
    overflow: "hidden",
    display: "flex",
    border: `1.5px solid ${framed && mine === i ? look.ink : "transparent"}`,
    background: tones.row,
    fontFamily: "inherit",
    cursor: onChoose && !disabled ? "pointer" : "default",
    textAlign: "left",
    ...look.title,
  });

  const fill = (i: number) => (
    <span
      aria-hidden
      style={{
        position: "absolute",
        background: mine === i ? tones.fillMine : tones.fill,
        transition: "width 600ms ease, height 600ms ease",
        ...(fillsUp
          ? { left: 0, right: 0, bottom: 0, height: show ? `${percents[i]}%` : 0 }
          : { left: 0, top: 0, bottom: 0, width: show ? `${percents[i]}%` : 0 }),
      }}
    />
  );

  const chip = (i: number) => (
    <span
      aria-hidden
      style={{
        position: "relative",
        flex: "none",
        width: 22,
        height: 22,
        borderRadius: 7,
        display: "grid",
        placeItems: "center",
        fontSize: 11,
        fontWeight: 800,
        background: mine === i ? look.ink : tones.row,
        color: mine === i ? onInk(look.ink) : look.title.color,
        textShadow: mine === i ? "none" : undefined,
      }}
    >
      {LETTERS[i]}
    </span>
  );

  const line: React.CSSProperties = {
    position: "relative",
    flex: 1,
    minWidth: 0,
    fontSize: 13,
    fontWeight: 700,
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  };

  const percent = (i: number, fontSize: number) =>
    show && (
      <span style={{ position: "relative", fontSize, lineHeight: 1, fontWeight: 800, opacity: quiet(i) }}>{percents[i]}%</span>
    );

  let options: React.ReactNode;
  switch (style) {
    case "versus":
      // Two options read from across a room, which is what a Show is for.
      options = (
        <span style={{ position: "relative", display: "grid", gridTemplateColumns: "1fr 1fr", gap: 7 }}>
          {poll.options.map((_, i) =>
            choice(
              i,
              {
                ...shell(i),
                flexDirection: "column",
                justifyContent: "flex-end",
                gap: 2,
                minHeight: n <= 2 ? 96 : n <= 4 ? 70 : 56,
                padding: 10,
                borderRadius: 14,
                // An odd one out takes the whole last line rather than
                // leaving a hole beside it.
                gridColumn: n % 2 === 1 && i === n - 1 ? "1 / -1" : undefined,
              },
              <>
                {fill(i)}
                {edit && <span style={{ position: "absolute", top: 4, right: 4 }}>{edit.remove(i)}</span>}
                {percent(i, 24)}
                {words(i, { position: "relative", fontSize: 13.5, lineHeight: 1.25, fontWeight: 700, overflowWrap: "break-word", opacity: quiet(i) })}
              </>,
            ),
          )}
          {n === 2 && !show && (
            <span
              aria-hidden
              style={{
                position: "absolute",
                left: "50%",
                top: "50%",
                transform: "translate(-50%, -50%)",
                width: 28,
                height: 28,
                borderRadius: "50%",
                display: "grid",
                placeItems: "center",
                fontSize: 10,
                fontWeight: 800,
                background: look.ink,
                color: onInk(look.ink),
                pointerEvents: "none",
              }}
            >
              OR
            </span>
          )}
        </span>
      );
      break;

    case "split":
      // The result is one bar at the top; before you vote it is dashed, so
      // its shape gives nothing away.
      options = (
        <>
          <span
            aria-hidden
            style={{
              display: "flex",
              gap: 3,
              height: 14,
              borderRadius: 8,
              overflow: "hidden",
              background: show
                ? tones.row
                : `repeating-linear-gradient(90deg, ${tones.row} 0 6px, transparent 6px 10px)`,
            }}
          >
            {show &&
              tally.map((count, i) => (
                <span key={i} style={{ flex: `${count} 0 0`, borderRadius: 8, background: shade(i), transition: "flex-grow 600ms ease" }} />
              ))}
          </span>
          <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            {poll.options.map((_, i) =>
              choice(
                i,
                {
                  ...shell(i, false),
                  background: mine === i ? tones.row : "transparent",
                  alignItems: "center",
                  gap: 8,
                  minHeight: 36,
                  padding: "0 6px",
                  borderRadius: 11,
                },
                <>
                  {show && <span aria-hidden style={{ flex: "none", width: 10, height: 10, borderRadius: 3, background: shade(i) }} />}
                  {words(i, { ...line, opacity: quiet(i) })}
                  {percent(i, 14)}
                  {edit?.remove(i)}
                </>,
              ),
            )}
          </span>
        </>
      );
      break;

    case "columns": {
      // Six columns fit in a sticker only at a smaller size of everything.
      const narrow = n > 4;
      const grid: React.CSSProperties = { display: "grid", gridTemplateColumns: `repeat(${n}, 1fr)`, gap: 6 };
      options = (
        <>
          <span style={{ ...grid, alignItems: "end" }}>
            {poll.options.map((option, i) =>
              choice(
                i,
                {
                  ...shell(i),
                  flexDirection: "column",
                  alignItems: "center",
                  height: 118,
                  padding: "7px 3px",
                  borderRadius: 12,
                },
                <>
                  {fill(i)}
                  {edit?.remove(i)}
                  {percent(i, narrow ? 13 : 17)}
                  <span style={{ marginTop: "auto", position: "relative" }}>{chip(i)}</span>
                </>,
                option,
              ),
            )}
          </span>
          {/* Hidden from readers when it repeats the columns' own names; on
              the card being written these are the fields themselves. */}
          <span aria-hidden={edit ? undefined : true} style={grid}>
            {poll.options.map((_, i) => (
              <span key={i} style={{ minWidth: 0 }}>
                {words(i, {
                  ...look.title,
                  fontSize: narrow ? 10 : 11.5,
                  fontWeight: 700,
                  lineHeight: 1.2,
                  textAlign: "center",
                  overflowWrap: "break-word",
                  display: "-webkit-box",
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: "vertical",
                  overflow: "hidden",
                  opacity: quiet(i),
                })}
              </span>
            ))}
          </span>
        </>
      );
      break;
    }

    case "rows":
      // The post poll's ballot card, at sticker size.
      options = (
        <span style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {poll.options.map((_, i) =>
            choice(
              i,
              { ...shell(i), alignItems: "center", gap: 8, minHeight: 40, padding: "0 10px 0 8px", borderRadius: 12 },
              <>
                {fill(i)}
                {chip(i)}
                {words(i, { ...line, opacity: quiet(i) })}
                {percent(i, 14)}
                {edit?.remove(i)}
              </>,
            ),
          )}
        </span>
      );
      break;
  }

  return (
    <span style={{ ...look.box, display: "flex", flexDirection: "column", gap: 8, width, boxSizing: "border-box" }}>
      {edit ? (
        edit.question({ ...look.title, fontSize: 14, lineHeight: 1.3 })
      ) : (
        <span style={{ ...look.title, fontSize: 14, lineHeight: 1.3 }}>{poll.question}</span>
      )}
      {options}
      {edit ? (
        edit.add
      ) : (
      <span
        style={{
          ...look.sub,
          display: "flex",
          justifyContent: "space-between",
          gap: 8,
          fontSize: 10.5,
          fontWeight: 700,
          letterSpacing: "0.1em",
          textTransform: "uppercase",
        }}
      >
        <span>{footer}</span>
        {aside && <span>{aside}</span>}
      </span>
      )}
    </span>
  );
}

/**
 * The question box.
 *
 * The answer goes to the author and to nobody else — not to the thread,
 * not to a list anybody can read. That is the whole promise of the box,
 * and it is the RLS policy on show_answers rather than a convention.
 */
export function ShowQuestion({
  showId,
  layerId,
  question,
  look,
  isAuthor = false,
  mine,
}: {
  showId: string;
  layerId: string;
  question: QuestionPayload;
  look: Look;
  /** Answering your own question means nothing, so you are sent to read them. */
  isAuthor?: boolean;
  /**
   * What you answered before, if you did. It used to look untouched on every
   * re-open, which is how one viewer came to send the author four answers to
   * the same question.
   */
  mine?: string;
}) {
  const [supabase] = useState(createClient);
  const [body, setBody] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** Set when you choose to rewrite one you had already sent. */
  const [rewriting, setRewriting] = useState(false);

  // What is on screen: your earlier answer, unless you are rewriting it or
  // have just sent a new one.
  const already = !sent && !rewriting ? mine : undefined;

  async function send() {
    const text = body.trim();
    if (!text || busy) return;
    setBusy(true);
    setProblem(null);
    const { error } = await supabase.rpc("answer_show_question", {
      p_show_id: showId,
      p_layer_id: layerId,
      p_body: text,
    });
    setBusy(false);
    if (error) {
      // It used to fail silently, leaving the words in the box looking sent.
      setProblem(stickerError(error));
      return;
    }
    setSent(true);
    setRewriting(false);
    setBody("");
  }

  return (
    <span style={{ ...look.box, display: "flex", flexDirection: "column", gap: 10, width: 230 }}>
      <span style={{ ...look.title, fontSize: 12.5 }}>{question.prompt}</span>
      {isAuthor ? (
        // Your own question is a way into the answers, not a box to fill in.
        // A plain link, so it is a real navigation rather than a scripted one.
        <a
          href={`/shows/${showId}/answers`}
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          style={{ ...look.sub, fontSize: 12, paddingBlock: 9, fontWeight: 700, textDecoration: "none" }}
        >
          Read the answers →
        </a>
      ) : already ? (
        <span style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span style={{ ...look.sub, fontSize: 12 }}>Sent — only they see it.</span>
          <span style={{ ...look.title, fontSize: 12.5, fontWeight: 600 }}>“{already}”</span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setBody(already);
              setRewriting(true);
            }}
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              ...look.sub,
              alignSelf: "flex-start",
              background: "none",
              border: "none",
              padding: 0,
              fontFamily: "inherit",
              fontSize: 11,
              fontWeight: 800,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              cursor: "pointer",
            }}
          >
            Change it
          </button>
        </span>
      ) : sent ? (
        <span style={{ ...look.sub, fontSize: 12, paddingBlock: 9 }}>Sent — only they see it.</span>
      ) : (
        <span style={{ display: "flex", gap: 6 }}>
          <input
            value={body}
            maxLength={300}
            onChange={(e) => setBody(e.target.value)}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === "Enter") void send();
            }}
            placeholder="Type something…"
            aria-label={question.prompt}
            style={{
              flex: 1,
              minWidth: 0,
              height: 36,
              padding: "0 13px",
              borderRadius: 100,
              border: "none",
              background: "rgba(255,255,255,0.1)",
              color: String(look.title.color ?? "#ffffff"),
              fontFamily: "inherit",
              fontSize: 12,
              outline: "none",
            }}
          />
          <button
            type="button"
            disabled={!body.trim() || busy}
            onClick={(e) => {
              e.stopPropagation();
              void send();
            }}
            aria-label="Send"
            style={{
              width: 36,
              height: 36,
              flex: "none",
              borderRadius: "50%",
              border: "none",
              background: look.ink,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              opacity: body.trim() ? 1 : 0.45,
            }}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke={onInk(look.ink)} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M22 2 11 13" />
              <path d="m22 2-7 20-4-9-9-4z" />
            </svg>
          </button>
        </span>
      )}
      {problem && (
        <span role="status" style={{ ...look.sub, fontSize: 11, fontWeight: 700 }}>
          {problem}
        </span>
      )}
    </span>
  );
}
