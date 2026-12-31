"use client";

import { didFirstThing } from "@hypefy/core/first-things";
import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useToast } from "@/components/ui/ToastProvider";

/*
 * The three states, the two actions they collapse to, and what each one
 * says are now in @hypefy/core/follow, because the Expo client needs the
 * same answers — above all that a follow of a PRIVATE account comes back
 * as "requested", and that unfollow_user covers cancelling one.
 */
import { optimisticFollow, settleFollow, followAction, followLabel as labelFor, type FollowState } from "@/lib/follow";

const FOLLOW_EVENT = "hypefy:follow";

export function FollowButton({
  targetUserId,
  initialFollowing,
  initialRequested = false,
  variant = "block",
  className = "",
  followLabel = "Follow",
  hollow = false,
}: {
  currentUserId?: string;
  targetUserId: string;
  targetUsername?: string | null;
  initialFollowing: boolean;
  initialRequested?: boolean;
  /** "block" fills its row (profile header, sheets). "inline" is a pill sized
   *  to sit at the end of a list row without stretching it. */
  variant?: "block" | "inline" | "cta" | "mini" | "shot";
  className?: string;
  /** What the button says before you follow, e.g. "Follow maya". */
  followLabel?: string;
  /**
   * Follow drawn in Following's colours — no fill, grey words — but ringed
   * in white, so it is still the one that asks to be pressed. The feed card
   * asks for this (Naitik, 1 Dec 2026): the raised chip was still the
   * brightest thing above every post, twenty times down one scroll.
   */
  hollow?: boolean;
}) {
  const supabase = createClient();
  const toast = useToast();
  const given: FollowState = initialFollowing ? "following" : initialRequested ? "requested" : "none";
  const [state, setState] = useState<FollowState>(given);
  /*
   * A parent that learns the answer after drawing — Activity, PeopleList —
   * hands it over as a new prop. This read the prop once and never again,
   * so a late "you follow them" was dropped and the button said Follow to
   * somebody already followed (Naitik, 2 Dec 2026). Adopt a new answer when
   * the prop changes; a tap in between still wins until it changes again.
   */
  const [lastGiven, setLastGiven] = useState<FollowState>(given);
  if (lastGiven !== given) {
    setLastGiven(given);
    setState(given);
  }
  const [pending, setPending] = useState(false);

  useEffect(() => {
    function sync(e: Event) {
      const d = (e as CustomEvent<{ target: string; state: FollowState }>).detail;
      if (d?.target === targetUserId) setState(d.state);
    }
    window.addEventListener(FOLLOW_EVENT, sync);
    return () => window.removeEventListener(FOLLOW_EVENT, sync);
  }, [targetUserId]);

  function announce(next: FollowState) {
    setState(next);
    window.dispatchEvent(new CustomEvent(FOLLOW_EVENT, { detail: { target: targetUserId, state: next } }));
  }

  async function toggle() {
    if (pending) return;
    const prev = state;
    setPending(true);

    // follow_user / unfollow_user are SECURITY DEFINER RPCs that own the follow
    // row + its notification, and gate private accounts behind a request.
    // Optimistic, then corrected from the RPC's return. Both the guess and
    // which RPC to call come from @hypefy/core/follow.
    announce(optimisticFollow(prev));
    if (followAction(prev) === "follow_user") {
      const { data, error } = await supabase.rpc("follow_user", {
        p_target: targetUserId,
      });
      // A follow that silently reverts is the one failure that quietly
      // produces an empty feed later, so it has to be said out loud.
      if (error) {
        announce(prev);
        toast("Couldn't follow. Try again.", "error");
      } else {
        announce(settleFollow(data));
        didFirstThing();
      }
    } else {
      // unfollow_user covers both unfollowing and cancelling a request.
      const { error } = await supabase.rpc("unfollow_user", {
        p_target: targetUserId,
      });
      if (error) {
        announce(prev);
        toast("Couldn't update that. Try again.", "error");
      }
    }
    setPending(false);
  }

  const label = labelFor(state, followLabel);
  const filled = state === "none";

  /**
   * Every word this button can say, so it is one width in all of them.
   *
   * "Follow" is six characters and "Following" is nine, so a button sized
   * to its text changed width under the thumb that pressed it — and in a
   * feed, where the ⋯ sits beside it, that shifts the ⋯ too.
   *
   * They are stacked in one grid cell rather than given a min-width in
   * pixels: a measured guess is only right for the font it was measured
   * in, and this is right by construction. The widest reserves the space,
   * the others are hidden from the screen and from a reader.
   */
  const widths = [...new Set([followLabel, "Following", "Requested"])];

  // On a Shot: Follow, then a tick in the same box, so nothing beside it moves.
  if (variant === "shot")
    return (
      <button
        type="button"
        data-follow-button
        onClick={toggle}
        disabled={pending}
        aria-label={state === "following" ? "Following. Tap to unfollow" : label}
        className={`flex min-h-11 shrink-0 items-center active:scale-95 ${className}`}
      >
        <span className="flex h-8 min-w-16 items-center justify-center rounded-[11px] bg-white/[0.16] px-2.5 text-[13px] font-bold text-white">
          {state === "following" ? <Check size={16} strokeWidth={3} /> : label}
        </span>
      </button>
    );

  return (
    <button
      type="button"
      data-follow-button
      onClick={toggle}
      disabled={pending}
      className={`flex items-center justify-center font-bold transition-colors disabled:opacity-60 ${
        variant === "inline"
          ? // The house rounded square, not a pill: every other copy of
            // this button and the Remove beside it in PeopleList are one.
            "h-8 shrink-0 rounded-[10px] px-4 text-xs"
          : variant === "mini"
          ? "rounded-[10px] px-3 py-1.5 text-[11.5px] font-extrabold active:scale-95"
          : variant === "cta"
          ? "rounded-[14px] px-5 py-2.5 text-sm font-extrabold active:scale-95"
          : "h-10 flex-1 rounded-xl text-sm"
      } ${
        /*
         * A raised chip, not a slab.
         *
         * This was the brand's lime and then pure white, and both were the
         * loudest thing on the card — brighter than the name above the
         * photo, and a feed is twenty of them down one scroll. It is the
         * app's raised surface now, lifted off the card by a hairline, so
         * it reads as a control without competing with the post.
         *
         * Following is quieter still: hollow, and grey rather than white.
         * Follow is a thing to do and Following is a state you are already
         * in, so the one that still wants pressing is the one with a fill.
         */
        filled && hollow
          ? "border border-white/[0.62] bg-transparent text-muted hover:text-foreground"
          : filled
          ? "border border-white/[0.14] bg-elevated text-foreground hover:bg-border"
          : "border border-border bg-transparent text-muted hover:text-foreground"
      } ${className}`}
    >
      <span className="grid">
        {widths.map((w) => (
          <span
            key={w}
            aria-hidden={w !== label}
            className={`col-start-1 row-start-1 ${w === label ? "" : "invisible"}`}
          >
            {w === label ? label : w}
          </span>
        ))}
      </span>
    </button>
  );
}
