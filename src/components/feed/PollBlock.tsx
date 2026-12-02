"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { haptics } from "@/lib/haptics";
import { PEEK_ROWS, moveVote, pollLeaders, pollPeek, pollPercents, pollRevealed } from "@hypefy/core/post-poll";

export type Poll = { options: string[] };

/** Parse a posts.poll jsonb defensively — bad shapes become null. */
export function parsePoll(raw: unknown): Poll | null {
  if (!raw || typeof raw !== "object") return null;
  const opts = (raw as Record<string, unknown>).options;
  if (!Array.isArray(opts)) return null;
  const options = opts.map((o) => String(o)).filter((o) => o.trim().length > 0).slice(0, 4);
  return options.length >= 2 ? { options } : null;
}

const LETTERS = ["A", "B", "C", "D"];

/** How long a bar takes to grow, and the gap between one bar and the next. */
const GROW_MS = 900;
const STAGGER_MS = 70;

/**
 * Voteable poll under a post caption: direction B, "Ballot card", which
 * Naitik picked for posts on 1 Dec 2026 after two rounds of designs.
 *
 * The poll sits in its own card so it reads as something to answer rather
 * than a stamp under the caption. Before you vote each option is a letter
 * chip and its words. Once you vote (or straight away on your own post) every
 * option grows a bar from zero, one after another, its percentage counts up,
 * and the leader gets a "Top" tag. Your choice turns light grey with a white
 * chip, the sticker drawer's selected look; lime is not used here.
 *
 * Votes are changeable (tap another option) but cannot be taken back: the
 * table has no delete rule for them.
 *
 * A poll of three or four options starts folded to two rows and a "Show N
 * more" row (direction D, "Peek two", picked 2 Dec 2026 because the open card
 * was half a phone screen in the feed). Which two is pollPeek's rule: the
 * first two before you vote, your pick and the leader after. Opening it is
 * not remembered; every card starts folded. Two-option polls never fold.
 *
 * Web only for now. The Expo app does not render post polls at all; when it
 * does, the counting rules are in @hypefy/core/post-poll for it to share.
 */
export function PollBlock({
  postId,
  poll,
  currentUserId,
  isOwn,
}: {
  postId: string;
  poll: Poll;
  currentUserId: string;
  isOwn: boolean;
}) {
  const [supabase] = useState(createClient);
  const [counts, setCounts] = useState<number[]>(() => poll.options.map(() => 0));
  const [myVote, setMyVote] = useState<number | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      // Tallies come from an RPC: individual ballots are private (RLS lets you
      // read only your own row), so counts must be aggregated server-side.
      const [tallyRes, mineRes] = await Promise.all([
        supabase.rpc("get_poll_counts", { p_post_id: postId }),
        supabase.from("poll_votes").select("option_idx").eq("post_id", postId).maybeSingle(),
      ]);
      if (!active) return;
      // A failed read used to fall through as "0 votes", which looks exactly
      // like a poll nobody has answered. Say it failed instead.
      if (tallyRes.error || mineRes.error) {
        setLoadFailed(true);
        return;
      }
      const next = poll.options.map(() => 0);
      (tallyRes.data ?? []).forEach((row: { option_idx: number; votes: number | string }) => {
        if (row.option_idx >= 0 && row.option_idx < next.length) next[row.option_idx] = Number(row.votes);
      });
      setCounts(next);
      setMyVote((mineRes.data as { option_idx: number } | null)?.option_idx ?? null);
      setLoaded(true);
    })();
    return () => { active = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [postId]);

  async function vote(idx: number) {
    if (busy || isOwn || !currentUserId || !loaded || idx === myVote) return;
    haptics.select();
    setBusy(true);
    setSaveFailed(false);
    const prevVote = myVote;
    const prevCounts = counts;
    setCounts(moveVote(counts, prevVote, idx));
    setMyVote(idx);
    const { error } = await supabase
      .from("poll_votes")
      .upsert({ post_id: postId, voter_id: currentUserId, option_idx: idx }, { onConflict: "post_id,voter_id" });
    setBusy(false);
    if (error) {
      // Put the poll back as it was, and say so: rolling back without a word
      // looked like the tap simply had not registered.
      setCounts(prevCounts);
      setMyVote(prevVote);
      setSaveFailed(true);
    }
  }

  const shown = loaded && pollRevealed(isOwn, myVote);
  const total = counts.reduce((a, b) => a + b, 0);
  const pcts = pollPercents(counts);
  const leaders = pollLeaders(counts);
  const peek = open ? null : pollPeek(counts, myVote, shown);
  const folds = poll.options.length > PEEK_ROWS;

  // Bars mount at zero and grow on the next frame. Setting the width in the
  // same render that mounts them would draw them full with nothing to animate.
  const [grown, setGrown] = useState(false);
  useEffect(() => {
    if (!shown) return;
    const id = requestAnimationFrame(() => setGrown(true));
    return () => cancelAnimationFrame(id);
  }, [shown]);

  let foot: string;
  if (loadFailed) foot = "Couldn't load this poll";
  else if (saveFailed) foot = "Couldn't save your vote. Try again.";
  else if (isOwn) foot = "Your poll";
  else if (myVote !== null) foot = "Tap another to change";
  else foot = "Tap to vote";
  const failed = loadFailed || saveFailed;

  return (
    <div className="flex flex-col gap-1.5 px-4 pt-2.5">
      <div className="flex flex-col gap-2 rounded-[18px] border border-border bg-surface p-3">
        <div className="flex items-center justify-between px-0.5 text-[11px] font-extrabold uppercase tracking-[0.12em] text-faint">
          <span>Poll</span>
          <span className="tabular-nums">
            {shown ? `${total} ${total === 1 ? "vote" : "votes"}` : `${poll.options.length} options`}
          </span>
        </div>
        {poll.options.map((opt, i) => {
          if (peek && !peek.includes(i)) return null;
          const chosen = myVote === i;
          const lead = shown && leaders.has(i);
          return (
            <button
              key={i}
              type="button"
              data-poll-option={i}
              onClick={() => vote(i)}
              disabled={busy || isOwn || !loaded}
              aria-pressed={isOwn ? undefined : chosen}
              className={`relative flex min-h-[50px] w-full flex-wrap items-center gap-x-2.5 gap-y-2 rounded-[14px] border px-3 py-[11px] text-left transition-[transform,background-color,border-color] duration-200 active:scale-[0.97] disabled:cursor-default disabled:active:scale-100 motion-reduce:transition-none ${
                chosen ? "border-white/[0.14] bg-white/10" : "border-transparent bg-elevated"
              }`}
            >
              <span
                aria-hidden
                className={`grid h-6 w-6 shrink-0 place-items-center rounded-lg text-xs font-extrabold transition-colors duration-200 ${
                  chosen ? "bg-foreground text-accent-ink" : "bg-white/[0.08] text-[#e4e4e4]"
                }`}
              >
                {LETTERS[i]}
              </span>
              <span
                className={`min-w-0 flex-1 truncate text-sm ${
                  lead ? "font-extrabold" : shown ? "font-semibold text-muted" : "font-semibold"
                }`}
              >
                {opt}
              </span>
              {shown && (
                <>
                  {/* A squircle, not a pill: the app rounds at about a third
                      of the shorter side, and this tag is ~20px tall. */}
                  {lead && (
                    <span className="shrink-0 animate-[poll-tag_350ms_cubic-bezier(.3,1.6,.5,1)_750ms_both] rounded-[6px] bg-foreground px-[7px] py-0.5 text-[10.5px] font-extrabold uppercase tracking-[0.08em] text-accent-ink motion-reduce:animate-none">
                      Top
                    </span>
                  )}
                  <CountUp
                    value={pcts[i]}
                    className={`shrink-0 text-[15px] font-extrabold tabular-nums ${lead ? "" : "text-muted"}`}
                  />
                  <span aria-hidden className="block h-[5px] basis-full overflow-hidden rounded-full bg-white/[0.07]">
                    <span
                      className={`block h-full rounded-full transition-[width] ease-[cubic-bezier(.22,1,.36,1)] motion-reduce:transition-none ${
                        chosen ? "bg-foreground" : "bg-[#5c5c5c]"
                      }`}
                      style={{
                        width: `${grown ? pcts[i] : 0}%`,
                        transitionDuration: `${GROW_MS}ms`,
                        transitionDelay: `${i * STAGGER_MS}ms`,
                      }}
                    />
                  </span>
                </>
              )}
            </button>
          );
        })}
        {folds && (
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            className="flex min-h-9 w-full items-center justify-center gap-1 rounded-xl text-[13px] font-bold text-muted transition-colors hover:text-foreground"
          >
            {open ? "Show less" : `Show ${poll.options.length - PEEK_ROWS} more`}
            <svg
              aria-hidden
              viewBox="0 0 24 24"
              className={`h-4 w-4 fill-none stroke-current stroke-[2.2] ${open ? "rotate-180" : ""}`}
            >
              <path d="M6 9l6 6 6-6" />
            </svg>
          </button>
        )}
      </div>
      <p
        role={failed ? "alert" : undefined}
        className={`px-1 text-right text-xs font-medium ${failed ? "text-danger" : "text-faint"}`}
      >
        {foot}
      </p>
    </div>
  );
}

/**
 * A percentage that counts from where it was to where it is, so the number
 * moves with its bar. Reduced motion jumps straight to the value.
 */
function CountUp({ value, className }: { value: number; className?: string }) {
  const [shownValue, setShownValue] = useState(0);
  const from = useRef(0);

  useEffect(() => {
    const start = from.current;
    const reduce =
      typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      const k = reduce ? 1 : Math.min(1, (now - t0) / 650);
      const eased = 1 - Math.pow(1 - k, 3);
      const next = Math.round(start + (value - start) * eased);
      // Remembered as it is drawn, so a vote changed mid-count carries on
      // from the number on screen rather than jumping.
      from.current = next;
      setShownValue(next);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);

  return <span className={className}>{shownValue}%</span>;
}
