"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Bookmark,
  ChevronLeft,
  EyeOff,
  Flag,
  Link2,
  Loader2,
  MoreHorizontal,
  Music,
  UserMinus,
  X,
  type LucideIcon,
} from "lucide-react";
import { SoundBox } from "@/components/music/SoundBox";
import { soundHref } from "@/components/music/SoundPill";
import type { Track } from "@/lib/music";

/**
 * A Shot's sound and its menu, in one card.
 *
 * The rail used to carry both a three-dots button and, under it, the sound's
 * disc: two small round things stacked in a column, which is most of what
 * made the rail as tall as it was. They are one button now — the disc — and
 * this is what it opens.
 *
 * The card grows out of the disc rather than up from the bottom of the
 * screen. A sheet would cover the Shot, and what is in here is mostly about
 * the Shot you are looking at, so it sits beside it instead.
 *
 * It is anchored to the rail's own corner, and the close button is pinned to
 * its bottom-right at exactly the disc's size, so the cross lands on the
 * disc's own 44px box: you press the disc, and the thing that grows out of
 * it leaves a cross sitting where the disc was. The card then scales from
 * the middle of that cross, which is why the origin is set inline here and
 * not in the stylesheet — there is nowhere else that knows where the disc
 * is.
 *
 * Two pages. The first is the sound and the one-tap actions. The ⋯ turns the
 * same card to its second page, `more`, which the reel fills: for someone
 * else's Shot, everything named and grouped by whether it is about the Shot
 * or about the person; for your own, the things you can do to it. It used to
 * open a separate full-width sheet in a different look, which for a viewer
 * repeated four of the five things already on this card. Block, delete and
 * archive live only on that second page, under their full names — a
 * destructive action behind an unnamed icon is how you delete a Shot by
 * accident — and each keeps the confirmation or undo it had.
 *
 * "Open sound" is a grey squircle, not a lime pill: lime is kept for ticks
 * and the Add button. It opens the sound's page rather than the composer.
 * Whether a sound may be used for a new Shot is decided server-side (see
 * `canUse` on the sound page) and a reel has no way to know it, so sending
 * someone straight to the composer would sometimes send them somewhere they
 * are not allowed to be.
 */
/** The disc in the rail, and so the cross that replaces it. SoundBox's
 *  default size, which ShotSound uses. */
const DISC = 44;
/** How long the card takes to shrink back into the disc. Must match the CSS
 *  duration of `.animate-sound-card-out`. */
const EXIT_MS = 160;

export function ShotSoundMenu({
  track,
  open,
  onClose,
  isOwner,
  who,
  saved,
  onToggleSave,
  onCopyLink,
  onNotInterested,
  onMute,
  onReport,
  onMore,
  more,
}: {
  track: Track;
  open: boolean;
  onClose: () => void;
  /** The Shot is yours: the quiet actions are meaningless, the second page is not. */
  isOwner: boolean;
  /** The author, as the Mute action should name them. */
  who: string;
  /**
   * Whether this sound is in your Library. Undefined hides the bookmark:
   * signed out, still asking, or a sound that may not be kept (original
   * audio from a private account — the sound page hides its own bookmark
   * for the same sounds).
   */
  saved?: boolean;
  onToggleSave?: () => void;
  onCopyLink: () => void;
  onNotInterested: () => void;
  onMute: () => void;
  onReport: () => void;
  /** The card has turned to its second page. The reel loads what that
   *  page shows (an owner's comment setting) when it hears this. */
  onMore?: () => void;
  /** The second page's contents: MoreGroup, MoreRow and MoreSwitch. */
  more: React.ReactNode;
}) {
  /**
   * Kept on screen for the length of the closing animation after `open`
   * goes false, the way FloatingMenu does it. The parent still hears
   * `onClose` the moment it is pressed — nothing waits on the animation,
   * so an action and its toast happen at once and only the card lingers.
   */
  const [leaving, setLeaving] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  /** Which page the card is on. Every opening starts on the first. */
  const [page, setPage] = useState<"main" | "more">("main");
  /*
   * Adjusted while rendering rather than in an effect. The obvious shape —
   * an effect on `open` that calls setLeaving — is a setState in an effect
   * body: it renders the card once in the wrong state and then again, and
   * eslint rejects it here. This is React's documented way to adjust state
   * when a prop changes: the second render happens before anything is shown.
   * Opening again mid-exit lands here too, which is what stops a freshly
   * opened card from playing the closing animation and vanishing.
   */
  if (wasOpen !== open) {
    setWasOpen(open);
    setLeaving(wasOpen && !open);
    if (open) setPage("main");
  }
  // The timer only ever runs while leaving, and the effect's cleanup kills
  // it the moment the card is reopened.
  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(() => setLeaving(false), EXIT_MS);
    return () => clearTimeout(t);
  }, [leaving]);

  if (!open && !leaving) return null;

  /** Done, and the card goes away: every one of these leaves this screen. */
  const run = (fn: () => void) => () => {
    onClose();
    fn();
  };

  return (
    <>
      {/* A tap anywhere else closes it. Under the card, over everything
          else — including the rail, so a stray tap cannot hype a Shot you
          were only trying to dismiss a menu on. On the way out it stops
          taking taps at once: the Shot underneath is already back. */}
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        disabled={leaving}
        className={`absolute inset-0 z-40 cursor-default bg-black/40 transition-opacity duration-150 ${
          leaving ? "pointer-events-none opacity-0" : "opacity-100"
        }`}
      />

      <div
        role="menu"
        aria-label={page === "more" ? "More options" : "Sound and more"}
        data-shot-sound-menu
        data-page={page}
        // The middle of the close button, which is the middle of where the
        // disc sits: half a disc in from the card's right and bottom edges.
        style={{ transformOrigin: `calc(100% - ${DISC / 2}px) calc(100% - ${DISC / 2}px)` }}
        className={`${
          leaving ? "animate-sound-card-out pointer-events-none" : "animate-sound-card-in"
        } absolute bottom-6 right-3 z-50 flex max-h-[calc(100%-5rem)] w-[min(19rem,calc(100%-1.5rem))] flex-col rounded-[1.75rem] border border-white/15 bg-black/85 p-4 pb-0 text-white shadow-[0_16px_40px_rgba(0,0,0,0.6)] backdrop-blur-xl`}
      >
        {page === "main" ? (
          <div className="flex flex-col gap-4">
            <div className="flex items-center gap-3.5">
              <SoundBox track={track} size={84} spinning />
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <div className="min-w-0">
                  <p className="truncate text-[15px] font-extrabold">{track.title}</p>
                  {track.artist && <p className="truncate text-xs text-white/60">{track.artist}</p>}
                </div>
                <div className="flex items-center gap-2">
                  <Link
                    href={soundHref(track.id)}
                    prefetch={false}
                    role="menuitem"
                    onClick={onClose}
                    data-open-sound
                    className="flex h-[34px] items-center gap-1.5 rounded-[11px] bg-white/12 pl-3 pr-3.5 text-[13px] font-extrabold text-white transition-transform active:scale-95"
                  >
                    <Music size={14} strokeWidth={2.4} aria-hidden />
                    Open sound
                  </Link>
                  {saved !== undefined && onToggleSave && (
                    <button
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={saved}
                      aria-label={saved ? "Sound is in your Library. Remove it" : "Save sound to your Library"}
                      onClick={onToggleSave}
                      data-save-sound
                      className="flex h-[34px] w-[34px] items-center justify-center rounded-[11px] bg-white/12 text-white transition-transform active:scale-90"
                    >
                      <Bookmark size={16} strokeWidth={2.2} fill={saved ? "currentColor" : "none"} />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Clear of the cross, which is pinned to the card's own corner
                rather than sitting in this row — the row's contents change
                with who is looking, and the cross may not move with them.
                Not interested comes first: on a reel it is the one people
                reach for most. */}
            <div className="flex items-center gap-1 pr-11">
              {!isOwner && (
                <MenuIcon label="Not interested" short="Not for me" onClick={run(onNotInterested)}>
                  <EyeOff size={19} />
                </MenuIcon>
              )}
              <MenuIcon label="Copy link" short="Link" onClick={run(onCopyLink)}>
                <Link2 size={19} />
              </MenuIcon>
              {!isOwner && (
                <>
                  {/* A person, not a speaker: in a card about a sound, the
                      speaker-off glyph read as "mute this sound". */}
                  <MenuIcon label={`Mute ${who}`} short="Mute" onClick={run(onMute)}>
                    <UserMinus size={19} />
                  </MenuIcon>
                  <MenuIcon label="Report Shot" short="Report" danger onClick={run(onReport)}>
                    <Flag size={19} />
                  </MenuIcon>
                </>
              )}
              <MenuIcon
                label="More options"
                short="More"
                onClick={() => {
                  setPage("more");
                  onMore?.();
                }}
              >
                <MoreHorizontal size={19} />
              </MenuIcon>
            </div>
          </div>
        ) : (
          <>
            <div className="-mx-1 flex min-h-0 flex-col gap-2.5 overflow-y-auto px-1 pb-1">{more}</div>
            {/* Back sits on the cross's row, where the thumb already is. */}
            <div className="flex h-11 shrink-0 items-center pr-11">
              <button
                type="button"
                onClick={() => setPage("main")}
                className="flex h-11 items-center gap-1 pr-2 text-[13px] font-bold text-white/85"
              >
                <ChevronLeft size={20} strokeWidth={2.4} aria-hidden />
                Back
              </button>
            </div>
          </>
        )}

        {/* Exactly where the disc was: the card's bottom-right corner is the
            rail's bottom-right corner, and this is the disc's own box in it.
            Closing is a second press in the place you pressed first. */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          style={{ width: DISC, height: DISC }}
          className="absolute bottom-0 right-0 flex items-center justify-center rounded-full bg-white/10 text-white transition-transform active:scale-90"
        >
          <X size={20} strokeWidth={2.4} />
        </button>
      </div>
    </>
  );
}

/**
 * One action: the icon, and a word under it.
 *
 * The word is small, and it is there because this row holds Mute and Report
 * next to each other. Told apart by an unlabelled glyph they are a coin
 * flip, and both are the kind of thing a person only does once.
 */
function MenuIcon({
  label,
  short,
  danger,
  onClick,
  children,
}: {
  /** What it does, in full — the accessible name, and the word when it fits. */
  label: string;
  /** The word under the icon, where the full label is too long for 44px. */
  short?: string;
  danger?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      aria-label={label}
      onClick={onClick}
      className={`flex h-11 w-[42px] shrink-0 flex-col items-center justify-center gap-1 rounded-2xl transition-transform active:scale-90 ${
        danger ? "text-danger" : "text-white"
      }`}
    >
      {children}
      <span className="whitespace-nowrap text-[10px] font-semibold leading-none text-white/70">{short ?? label}</span>
    </button>
  );
}

/**
 * A titled group on the card's second page: "This Shot", or the person.
 * The rows sit in one grey squircle with hairlines between them.
 */
export function MoreGroup({
  title,
  face,
  danger,
  children,
}: {
  /** Leave out for a group that needs no heading, such as Delete on its own. */
  title?: string;
  /** A face to put beside the title, for the group about a person. */
  face?: React.ReactNode;
  /** Tints the whole squircle: a group holding only a destructive row. */
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-1.5">
      {title && (
        <div className="flex items-center gap-2 pl-1.5">
          {face}
          <h3 className="truncate text-xs font-bold text-white/55">{title}</h3>
        </div>
      )}
      <div
        className={`flex flex-col divide-y divide-white/[0.08] overflow-hidden rounded-2xl ${
          danger ? "bg-danger/12" : "bg-white/[0.07]"
        }`}
      >
        {children}
      </div>
    </section>
  );
}

/** One named action on the second page. */
export function MoreRow({
  icon: Icon,
  label,
  hint,
  danger,
  busy,
  disabled,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  /** A few quiet words on the right: what it does, when the name alone may not say. */
  hint?: string;
  danger?: boolean;
  /** Working: a spinner in place of the icon. */
  busy?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      disabled={disabled}
      className={`flex h-[46px] w-full items-center gap-3 px-3.5 text-left text-sm font-semibold transition-colors active:bg-white/5 disabled:opacity-50 ${
        danger ? "text-danger" : "text-white"
      }`}
    >
      {busy ? <Loader2 size={19} className="shrink-0 animate-spin" /> : <Icon size={19} className="shrink-0" />}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {hint && <span className="shrink-0 text-xs font-medium text-white/50">{hint}</span>}
    </button>
  );
}

/**
 * An on/off setting on the second page, drawn as a switch: a row that only
 * flips something you can flip back should look like it, not like an action
 * that does something once. Grey when on, not lime.
 */
export function MoreSwitch({
  icon: Icon,
  label,
  checked,
  disabled,
  onChange,
}: {
  icon: LucideIcon;
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitemcheckbox"
      aria-checked={checked}
      onClick={onChange}
      disabled={disabled}
      className="flex h-[46px] w-full items-center gap-3 px-3.5 text-left text-sm font-semibold text-white disabled:opacity-50"
    >
      <Icon size={19} className="shrink-0" />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span
        aria-hidden
        data-switch
        className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${checked ? "bg-white/85" : "bg-white/20"}`}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full shadow transition-[left] ${
            checked ? "left-[18px] bg-black" : "left-0.5 bg-white"
          }`}
        />
      </span>
    </button>
  );
}
