"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CaretDown, CaretUp, Check, Plus } from "@phosphor-icons/react";
import { Avatar } from "@/components/ui/Avatar";
import { useToast } from "@/components/ui/ToastProvider";
import { AccountSwitchOverlay } from "@/components/auth/AccountSwitchOverlay";
import { getSavedAccounts, type SavedAccount } from "@/lib/saved-accounts";
import { switchToSavedAccount } from "@/lib/switch-account";
import { haptics } from "@/lib/haptics";

/**
 * You, at the foot of the desktop rail, and the account switch that grows
 * out of you. Design "C · Sheet", picked on 3 Dec (canvas, Round 4).
 *
 * The photo is a link to your profile; the rail opening slides your name and
 * @username in beside it. Hover anywhere on you and your row turns grey with
 * a notch on top — "Switch account" and an arrowhead — joined to the row by
 * curved shoulders. Hover the notch and the same grey shape grows upward into
 * the sheet: a heading, then your accounts on a darker inner sheet, with you
 * still at the bottom. Move the pointer off it and it closes, and the rail
 * collapses with it, like every other hover in the rail (asked for on 3 Dec;
 * the earlier click-to-open card held the rail open after the pointer left).
 *
 * A click on the notch opens it too, for a keyboard or a touch screen, and
 * then focus moves into the sheet so the rail, which stays open on
 * focus-within, stays open with it.
 *
 * The desktop counterpart of the phone's hold-to-switch (AccountSwitchPad):
 * a mouse cannot hold-and-slide. Same saved accounts, same switch step
 * (switchToSavedAccount), same overlay while the page reloads as the other
 * account. Web only.
 */

/** One grey for the whole shape — notch, your row on hover, and the sheet —
 *  so the sheet reads as the notch growing. Lighter than the card it
 *  replaced (#262626), as asked. */
const SHEET = "bg-[#323232]";

export function RailAccount({
  currentUserId,
  displayName,
  username,
  labelClass,
  avatarUrl,
  avatarHue,
  onProfile,
}: {
  currentUserId: string;
  displayName: string;
  username?: string | null;
  /** The rail's sliding-label classes, so this label arrives with the rest. */
  labelClass: string;
  avatarUrl?: string | null;
  avatarHue: number;
  onProfile: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const box = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [others, setOthers] = useState<SavedAccount[]>([]);
  const [switching, setSwitching] = useState<SavedAccount | null>(null);

  function openSheet(focus: boolean) {
    // Read as it opens, not on mount: an account added in another tab shows
    // up the next time the sheet opens.
    setOthers(getSavedAccounts().filter((a) => a.userId !== currentUserId));
    setOpen(true);
    if (focus) requestAnimationFrame(() => sheet.current?.querySelector<HTMLElement>("button")?.focus());
  }

  // Escape, or a tap anywhere outside (a touch screen has no pointer to
  // leave with), closes it.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDown = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  async function choose(account: SavedAccount) {
    setSwitching(account);
    if ((await switchToSavedAccount(account)) === "expired") {
      setOthers((list) => list.filter((a) => a.userId !== account.userId));
      setSwitching(null);
      toast("That account needs signing in again", "error");
      return;
    }
    haptics.success();
    // A full load, not router.push: every server component on the page was
    // rendered for the previous user.
    window.location.assign("/home");
  }

  return (
    <div
      ref={box}
      data-rail-account
      data-open={open ? "" : undefined}
      className="group/me relative mt-7 shrink-0"
      // mt-7 is the notch's room above your row, so it never covers Settings.
      // A mouse leaving closes it. Only a mouse: a finger lifting off a
      // touch screen also "leaves", straight after the tap that opened it.
      onPointerLeave={(e) => e.pointerType === "mouse" && setOpen(false)}
      onBlur={(e) => {
        if (!box.current?.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      {/* The sheet: the notch's grey grown upward, behind your row (z-10 <
          z-20), over the rail's other entries. pb-12 leaves your row's
          height free at the bottom, so you sit inside it. */}
      {open && (
        <div
          ref={sheet}
          role="dialog"
          aria-label="Switch account"
          data-account-card
          className={`absolute inset-x-0 bottom-0 z-10 origin-bottom animate-[rail-card_.26s_cubic-bezier(.2,.8,.2,1)] rounded-[20px] ${SHEET} px-1 pb-12 shadow-[0_24px_60px_rgba(0,0,0,0.7)]`}
        >
          <div className="flex h-8 items-center justify-center gap-1 text-[11px] font-extrabold text-foreground">
            Switch account
            <CaretDown size={10} weight="bold" className="text-muted" aria-hidden />
          </div>
          <div className="flex flex-col gap-px rounded-[16px] bg-[#141414] p-1">
            <div className="flex h-10 items-center gap-2.5 rounded-[11px] bg-[#1f1f1f] px-2">
              <Avatar name={displayName} hue={avatarHue} src={avatarUrl ?? undefined} size={24} />
              <span className="min-w-0 flex-1 leading-tight">
                <span className="block truncate text-[13px] font-bold">{displayName}</span>
                {username && <span className="block truncate text-[11px] font-semibold text-faint">@{username}</span>}
              </span>
              <span className="flex h-4 w-4 items-center justify-center rounded-[5px] bg-accent text-accent-ink">
                <Check size={10} weight="bold" aria-label="Current account" />
              </span>
            </div>
            {others.map((a) => {
              const name = a.displayName || a.username || a.email;
              return (
                <button
                  key={a.userId}
                  type="button"
                  data-switch-to={a.userId}
                  onClick={() => void choose(a)}
                  className="flex h-10 w-full items-center gap-2.5 rounded-[11px] px-2 text-left hover:bg-[#1f1f1f] focus-visible:bg-[#1f1f1f]"
                >
                  <Avatar name={name} hue={a.avatarHue ?? 200} src={a.avatarUrl ?? undefined} size={24} />
                  <span className="min-w-0 flex-1 leading-tight">
                    <span className="block truncate text-[13px] font-bold">{name}</span>
                    {a.username && <span className="block truncate text-[11px] font-semibold text-faint">@{a.username}</span>}
                  </span>
                </button>
              );
            })}
            <button
              type="button"
              data-add-account
              onClick={() => {
                haptics.tap();
                setOpen(false);
                router.push("/signin?add=1");
              }}
              className="flex h-10 w-full items-center gap-2.5 rounded-[11px] px-2 text-left text-[13px] font-bold text-muted hover:bg-[#1f1f1f] hover:text-foreground focus-visible:bg-[#1f1f1f]"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-lg border-[1.5px] border-dashed border-border">
                <Plus size={12} weight="bold" aria-hidden />
              </span>
              Add account
            </button>
          </div>
        </div>
      )}

      {/* The notch: on top of your row while you are hovered, joined to it by
          two curved shoulders (the radial gradients), the same grey. Hovering
          your row shows it; CLICKING it opens the sheet (asked 9 Dec: it used
          to open as soon as the mouse touched it, which opened it by accident
          on the way to your photo). Gone while the sheet is open. */}
      {!open && (
        <button
          type="button"
          data-account-notch
          onClick={() => {
            haptics.tap();
            openSheet(true);
          }}
          className={`absolute bottom-[calc(100%-1px)] left-1/2 z-10 flex h-7 -translate-x-1/2 translate-y-2 items-center gap-1 whitespace-nowrap rounded-t-[12px] ${SHEET} px-3.5 text-[11px] font-bold text-foreground opacity-0 transition-[opacity,translate] duration-200 ease-[cubic-bezier(.2,.8,.2,1)] before:absolute before:bottom-0 before:right-full before:h-3 before:w-3 before:bg-[radial-gradient(circle_at_0_0,transparent_11.5px,#323232_12px)] before:content-[''] after:absolute after:bottom-0 after:left-full after:h-3 after:w-3 after:bg-[radial-gradient(circle_at_100%_0,transparent_11.5px,#323232_12px)] after:content-[''] focus-visible:translate-y-0 focus-visible:opacity-100 group-hover/me:translate-y-0 group-hover/me:opacity-100`}
        >
          Switch account
          <CaretUp size={10} weight="bold" className="text-muted" aria-hidden />
        </button>
      )}

      <Link
        href="/profile"
        aria-label="Profile"
        aria-current={onProfile ? "page" : undefined}
        data-sidenav-me
        onClick={() => haptics.select()}
        className={`relative z-20 flex h-12 items-center gap-4 rounded-[14px] px-[11px] transition-colors group-hover/me:bg-[#323232] group-data-[open]/me:bg-transparent ${
          onProfile ? "bg-elevated" : ""
        }`}
      >
        <span className="flex w-6 shrink-0 flex-col items-center gap-1">
          <Avatar name={displayName} hue={avatarHue} src={avatarUrl ?? undefined} size={28} />
          <span className={`h-[3px] rounded-full ${onProfile ? "w-4 bg-accent" : "w-1 bg-transparent"}`} />
        </span>
        {/* Who you are, as the rail opens: name over @username. */}
        <span data-me-label className={`min-w-0 leading-tight ${labelClass}`}>
          <span className="block truncate text-[13px] font-bold text-foreground">{displayName}</span>
          {username && <span className="block truncate text-[11px] font-semibold text-faint">@{username}</span>}
        </span>
      </Link>

      {switching && (
        <AccountSwitchOverlay
          name={switching.displayName || switching.username || switching.email}
          username={switching.username}
          avatarUrl={switching.avatarUrl}
          avatarHue={switching.avatarHue}
        />
      )}
    </div>
  );
}
