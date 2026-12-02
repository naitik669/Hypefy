"use client";

import Link from "next/link";
import { Avatar } from "@/components/ui/Avatar";

type Actor = { display_name: string | null; username: string | null; avatar_hue: number | null; avatar_url: string | null };

/**
 * Asks once about a kind of notification someone has not chosen yet, using a
 * real one as the example: "riya added a page to their Spotlight", then
 * "Want these when friends add pages?". After an answer it says what changed,
 * with Undo, until the screen is next opened.
 *
 * Drawn as an ordinary Activity row with the question tucked under it, the
 * way Approve / Deny sit under a follow request (design C, Naitik, 2 Dec
 * 2026). It used to be a lime-outlined card with a full-width lime button,
 * which made a settings question the loudest thing on the screen. No lime
 * here: the answers are the house grey and hollow squircles, the same
 * 10px shape as the Follow button beside it.
 */
export function InterestCard({
  actor,
  href,
  ago,
  answered,
  onAnswer,
  onUndo,
}: {
  actor: Actor | null;
  href: string;
  /** How long ago the example happened, already formatted ("2h"). */
  ago?: string;
  answered: "yes" | "no" | null;
  onAnswer: (interested: boolean) => void;
  onUndo: () => void;
}) {
  if (answered) {
    return (
      <div className="mx-3 my-2 flex items-center gap-3 rounded-[10px] bg-white/[0.06] px-3.5 py-2.5" data-interest-card="answered">
        <p className="min-w-0 flex-1 text-xs text-muted">
          {answered === "yes"
            ? "You'll see friends' Spotlight pages here."
            : "Spotlight pages hidden. Change it in Tune."}
        </p>
        <button type="button" onClick={onUndo} className="text-xs font-bold text-muted hover:text-foreground">
          Undo
        </button>
      </div>
    );
  }

  const name = actor?.username ?? actor?.display_name ?? "A friend";
  return (
    <div role="region" aria-label="New kind of notification" data-interest-card="">
      <Link href={href} className="flex items-center gap-3 px-4 pb-1.5 pt-3 transition-colors hover:bg-white/[0.03]">
        <Avatar name={name} hue={actor?.avatar_hue ?? 280} src={actor?.avatar_url ?? undefined} size={44} />
        <p className="min-w-0 flex-1 text-sm leading-snug">
          <span className="font-semibold">{name}</span>{" "}
          <span className="text-muted">added a page to their Spotlight</span>
          {ago ? <> <span className="text-xs text-faint">{ago}</span></> : null}
        </p>
      </Link>
      <div className="grid gap-2 pb-3 pl-[72px] pr-4">
        <p className="text-[12.5px] text-muted">Want these when friends add pages?</p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => onAnswer(true)}
            className="h-8 shrink-0 rounded-[10px] border border-white/[0.14] bg-white/10 px-3.5 text-xs font-bold text-foreground transition-colors hover:bg-white/[0.14] active:scale-[0.98]"
          >
            Yes, notify me
          </button>
          <button
            type="button"
            onClick={() => onAnswer(false)}
            className="h-8 shrink-0 rounded-[10px] border border-border bg-transparent px-3.5 text-xs font-bold text-muted transition-colors hover:text-foreground active:scale-[0.98]"
          >
            No thanks
          </button>
        </div>
      </div>
    </div>
  );
}
