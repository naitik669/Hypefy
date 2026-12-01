"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { haptics } from "@/lib/haptics";
import { moveVote, pollLeaders, pollPercents, pollRevealed } from "@hypefy/core/post-poll";

export type Poll = { options: string[] };

/** Parse a posts.poll jsonb defensively — bad shapes become null. */
export function parsePoll(raw: unknown): Poll | null {
  if (!raw || typeof raw !== "object") return null;
  const opts = (raw as Record<string, unknown>).options;
  if (!Array.isArray(opts)) return null;
  const options = opts.map((o) => String(o)).filter((o) => o.trim().length > 0).slice(0, 4);
  return options.length >= 2 ? { options } : null;
}

/** How long a tile takes to fill, and the gap between one tile and the next. */
const GROW_MS = 800;
const STAGGER_MS = 70;

/**
 * Voteable poll under a post caption: direction C, "Versus", picked by Naitik
 * from three on 1 Dec 2026.
 *
 * Every option is a big tile you tap. Two options sit side by side with "OR"
 * between them; three or four make a two-column grid, the third of three
 * spanning the row. Once you vote (or straight away on your own post) each
 * tile fills from the bottom to its share, one after another, its percentage
 * counts up, and a split bar underneath divides the same way. Your choice is
 * the brighter fill and the brighter edge, white and grey as in the sticker
 * drawer; lime is not used here.
 *
 * Votes are changeable (tap another option) but cannot be taken back: the
 * table has no delete rule for them.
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
  else if (!shown) foot = "Tap to vote";
  else foot = `${total} ${total === 1 ? "vote" : "votes"}${isOwn ? " · Your poll" : ""}`;
  const failed = loadFailed || saveFailed;
  const two = poll.options.length === 2;

  return (
    <div className="flex flex-col gap-2 px-4 pt-2.5">
      <div className="relative grid grid-cols-2 gap-2">
        {poll.options.map((opt, i) => {
          const chosen = myVote === i;
          const lead = shown && leaders.has(i);
          const spans = poll.options.length === 3 && i === 2;
          return (
            <button
              key={i}
              type="button"
              onClick={() => vote(i)}
              disabled={busy || isOwn || !loaded}
              aria-pressed={isOwn ? undefined : chosen}
              data-lead={lead || undefined}
              className={`relative flex flex-col justify-end overflow-hidden rounded-2xl border bg-surface p-3 text-left transition-[transform,border-color] duration-200 active:scale-[0.96] disabled:cursor-default disabled:active:scale-100 motion-reduce:transition-none ${
                two ? "min-h-[92px]" : "min-h-[76px]"
              } ${spans ? "col-span-2" : ""} ${chosen ? "border-white/30" : "border-border"}`}
            >
              <span
                aria-hidden
                className={`absolute inset-x-0 bottom-0 transition-[height] ease-[cubic-bezier(.22,1,.36,1)] motion-reduce:transition-none ${
                  chosen ? "bg-white/[0.16]" : "bg-white/[0.06]"
                }`}
                style={{
                  height: `${shown && grown ? pcts[i] : 0}%`,
                  transitionDuration: `${GROW_MS}ms`,
                  transitionDelay: `${i * STAGGER_MS}ms`,
                }}
              />
              {shown && (
                <CountUp
                  value={pcts[i]}
                  className={`relative text-[28px] font-extrabold leading-none tracking-[-0.03em] tabular-nums ${
                    lead ? "text-foreground" : "text-muted"
                  }`}
                />
              )}
              <span className={`relative mt-1.5 line-clamp-2 break-words text-[15px] font-bold leading-snug ${shown && !lead ? "text-muted" : ""}`}>
                {opt}
              </span>
            </button>
          );
        })}
        {two && !shown && (
          <span
            aria-hidden
            className="pointer-events-none absolute left-1/2 top-1/2 grid h-[30px] w-[30px] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-border bg-background text-[10.5px] font-extrabold text-muted"
          >
            OR
          </span>
        )}
      </div>
      {shown && (
        <div aria-hidden className="flex h-1.5 gap-[3px] overflow-hidden rounded-full">
          {counts.map((c, i) => (
            <span
              key={i}
              className={`block h-full basis-0 rounded-full transition-[flex-grow] ease-[cubic-bezier(.22,1,.36,1)] motion-reduce:transition-none ${
                myVote === i ? "bg-foreground" : "bg-[#3a3a3a]"
              }`}
              style={{ flexGrow: grown && total > 0 ? c : 1, transitionDuration: `${GROW_MS}ms` }}
            />
          ))}
        </div>
      )}
      <div className="flex justify-between gap-3 px-0.5 text-xs font-medium">
        <span role={failed ? "alert" : undefined} className={failed ? "text-danger" : "text-faint"}>
          {foot}
        </span>
        {!failed && !isOwn && myVote !== null && <span className="text-muted">Tap another to change</span>}
      </div>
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
