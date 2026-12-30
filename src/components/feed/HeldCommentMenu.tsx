"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { LucideIcon } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { ImageIcon } from "lucide-react";
import { HELD_ARM_MS, HELD_INSET, heldPlacement, type HeldBox } from "@hypefy/core/held-comment";

/** One thing you can do to a held comment. */
export type HeldAction = {
  key: string;
  icon: LucideIcon;
  label: string;
  /** Deleting is drawn apart from the rest. */
  danger?: boolean;
  run: () => void;
};

/** Just enough of a comment to show it again, lifted. */
export type HeldComment = {
  body: string;
  image_url: string | null;
  profiles: {
    username: string | null;
    display_name: string | null;
    avatar_hue: number | null;
    avatar_url?: string | null;
  } | null;
};

/**
 * A held comment, lifted where it stands.
 *
 * It used to fly to the middle of the screen with its options under it,
 * which meant every hold moved the thing you were holding: you let go, the
 * comment jumped, and the menu you then read was nowhere near your thumb.
 * Now the comment lifts in place — the card reaches 6px past the row it is
 * copying and carries the same contents at the same size, so nothing
 * travels — and the options open directly beneath it, or above when the
 * comment is near the bottom of the sheet.
 *
 * Deleting sits in a card of its own, in its own colour: in one column with
 * the rest it was one more row to slide past.
 */
export function HeldCommentMenu({
  comment,
  anchor,
  actions,
  onClose,
}: {
  comment: HeldComment;
  /** Where the comment is in the thread, as it was when it was held. */
  anchor: HeldBox;
  actions: HeldAction[];
  onClose: () => void;
}) {
  // Nothing here can be pressed for the first moment: see HELD_ARM_MS.
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setArmed(true), HELD_ARM_MS);
    return () => clearTimeout(t);
  }, []);

  if (typeof document === "undefined") return null;

  const name = comment.profiles?.display_name || comment.profiles?.username || "Someone";
  const body = comment.body.trim();
  const place = heldPlacement(anchor, actions.length, {
    width: window.innerWidth,
    height: window.innerHeight,
  });
  const plain = actions.filter((a) => !a.danger);
  const danger = actions.filter((a) => a.danger);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Comment options"
      data-held-armed={armed ? "" : undefined}
      className={`fixed inset-0 z-[220] ${armed ? "" : "pointer-events-none"}`}
    >
      {/* The thread is still there, just out of focus — which is what says
          this is about one comment rather than a new screen. */}
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="animate-scrim-in absolute inset-0 bg-black/70 backdrop-blur-md"
      />

      <div
        data-held-comment
        className="animate-held-lift absolute overflow-hidden rounded-[22px] bg-[#262626] shadow-[0_18px_44px_rgba(0,0,0,0.6)]"
        style={{ left: place.card.left, top: place.card.top, width: place.card.width, padding: HELD_INSET }}
      >
        <div className="flex gap-3">
          <Avatar
            name={name}
            hue={comment.profiles?.avatar_hue ?? 200}
            src={comment.profiles?.avatar_url ?? undefined}
            size={34}
            className="shrink-0"
          />
          <div className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold">{name}</span>
            {comment.image_url && (
              // The picture itself, not a placeholder: a held comment that is
              // only a photo would otherwise lift as an empty card.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={comment.image_url} alt="" className="mt-1.5 max-h-[28vh] w-full rounded-[14px] object-cover" />
            )}
            {body !== "" ? (
              <p className="mt-0.5 max-h-[32vh] overflow-y-auto whitespace-pre-wrap break-words text-[15px] leading-relaxed text-foreground/90">
                {body}
              </p>
            ) : (
              !comment.image_url && (
                <p className="mt-0.5 flex items-center gap-1.5 text-[15px] italic text-faint">
                  <ImageIcon size={15} /> A picture
                </p>
              )
            )}
          </div>
        </div>
      </div>

      <div
        data-held-menu
        className="absolute flex flex-col gap-2"
        style={{ left: place.menu.left, top: place.menu.top, width: place.menu.width }}
      >
        <div className="overflow-hidden rounded-[22px] bg-[#262626] p-1 shadow-[0_18px_44px_rgba(0,0,0,0.6)]">
          {plain.map((a, i) => (
            <Option key={a.key} action={a} delay={40 + i * 22} />
          ))}
        </div>
        {danger.length > 0 && (
          <div className="overflow-hidden rounded-[22px] bg-[#3a1d1d] p-1 shadow-[0_18px_44px_rgba(0,0,0,0.6)]">
            {danger.map((a, i) => (
              <Option key={a.key} action={a} delay={40 + (plain.length + i) * 22} />
            ))}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

function Option({ action, delay }: { action: HeldAction; delay: number }) {
  return (
    <button
      type="button"
      onClick={action.run}
      style={{ animationDelay: `${delay}ms` }}
      className={`animate-held-tile flex w-full items-center gap-3.5 rounded-[18px] px-3 py-2.5 text-left text-[15px] font-semibold transition-colors active:bg-white/5 ${
        action.danger ? "text-danger" : "text-white/90"
      }`}
    >
      <action.icon size={20} strokeWidth={2.1} className="shrink-0" />
      {action.label}
    </button>
  );
}
