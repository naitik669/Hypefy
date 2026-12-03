"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUp, Check, Plus } from "@phosphor-icons/react";
import { Avatar } from "@/components/ui/Avatar";
import { useToast } from "@/components/ui/ToastProvider";
import { AccountSwitchOverlay } from "@/components/auth/AccountSwitchOverlay";
import { getSavedAccounts, type SavedAccount } from "@/lib/saved-accounts";
import { switchToSavedAccount } from "@/lib/switch-account";
import { haptics } from "@/lib/haptics";

/**
 * You, at the foot of the desktop rail, and the account switch that grows
 * out of you (designed and picked on 3 Dec, canvas "Final — to build", F1).
 *
 * The photo is a link to your profile. Hover it and a thin grey strip rises
 * from BEHIND it — "Switch account ↑", centred, with a grey arrow (3 Dec).
 * When the rail opens, your name and @username slide in beside it. Click the strip and it becomes the
 * header of a card that grows upward over the rail's other entries, still
 * tucked behind your photo: the darker sheet inside lists your accounts and
 * Add account.
 *
 * The desktop counterpart of the phone's hold-to-switch (AccountSwitchPad):
 * a mouse cannot hold-and-slide, so the switch is a hover and a click
 * instead. Same saved accounts, same switch step (switchToSavedAccount),
 * same overlay while the page reloads as the other account. Web only.
 */
export function RailAccount({
  currentUserId,
  displayName,
  username,
  labelClass,
  avatarUrl,
  avatarHue,
  onProfile,
  open,
  onOpenChange,
}: {
  currentUserId: string;
  displayName: string;
  username?: string | null;
  /** The rail's sliding-label classes, so this label arrives with the rest. */
  labelClass: string;
  avatarUrl?: string | null;
  avatarHue: number;
  onProfile: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const box = useRef<HTMLDivElement>(null);
  const [others, setOthers] = useState<SavedAccount[]>([]);
  const [switching, setSwitching] = useState<SavedAccount | null>(null);

  // Escape or a click anywhere outside closes it.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onOpenChange(false);
    const onDown = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) onOpenChange(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open, onOpenChange]);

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
    <div ref={box} data-rail-account className="group/me relative mt-1 shrink-0">
      {/* The card: behind the photo (z-10 < z-20), over the rail's entries. */}
      {open && (
        <div
          role="dialog"
          aria-label="Switch account"
          data-account-card
          className="absolute bottom-6 left-0 z-10 w-[208px] origin-bottom-left animate-[rail-card_.28s_cubic-bezier(.2,.8,.2,1)] rounded-t-[22px] rounded-b-md bg-[#262626] pb-7 shadow-[0_30px_70px_rgba(0,0,0,0.7)]"
        >
          <div className="flex h-11 items-center justify-center px-4 text-[13px] font-extrabold text-foreground">Switch account</div>
          <div className="mx-1.5 rounded-[20px] bg-[#141414] p-1.5">
            <div className="flex h-12 items-center gap-2.5 rounded-xl px-2.5 text-sm font-bold">
              <Avatar name={displayName} hue={avatarHue} src={avatarUrl ?? undefined} size={30} />
              <span className="min-w-0 flex-1 leading-tight">
                <span className="block truncate">{displayName}</span>
                {username && <span className="block truncate text-xs font-semibold text-faint">@{username}</span>}
              </span>
              <span className="flex h-[18px] w-[18px] items-center justify-center rounded-md bg-accent text-accent-ink">
                <Check size={12} weight="bold" aria-label="Current account" />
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
                  className="flex h-12 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-sm font-bold hover:bg-[#1f1f1f]"
                >
                  <Avatar name={name} hue={a.avatarHue ?? 200} src={a.avatarUrl ?? undefined} size={30} />
                  <span className="min-w-0 flex-1 leading-tight">
                    <span className="block truncate">{name}</span>
                    {a.username && <span className="block truncate text-xs font-semibold text-faint">@{a.username}</span>}
                  </span>
                </button>
              );
            })}
            <button
              type="button"
              data-add-account
              onClick={() => {
                haptics.tap();
                onOpenChange(false);
                router.push("/signin?add=1");
              }}
              className="flex h-12 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-sm font-bold text-muted hover:bg-[#1f1f1f] hover:text-foreground"
            >
              <span className="flex h-[30px] w-[30px] items-center justify-center rounded-[10px] border-[1.5px] border-dashed border-border">
                <Plus size={14} weight="bold" aria-hidden />
              </span>
              Add account
            </button>
          </div>
        </div>
      )}

      {/* The strip: rises from behind the photo on hover (or keyboard focus),
          and is the way in to the card. Gone while the card is open — the
          card's header takes its place. */}
      {!open && (
        <button
          type="button"
          data-account-strip
          onClick={() => {
            haptics.tap();
            // Read as the card opens, not on mount: an account added in
            // another tab shows up the next time the card is opened.
            setOthers(getSavedAccounts().filter((a) => a.userId !== currentUserId));
            onOpenChange(true);
          }}
          className="absolute bottom-[30px] left-0 z-10 flex h-[34px] w-[208px] translate-y-[22px] items-center justify-center gap-1.5 whitespace-nowrap rounded-t-[14px] rounded-b-[4px] bg-[#262626] pb-1 text-xs font-bold text-foreground opacity-0 transition-[opacity,translate] duration-200 ease-[cubic-bezier(.2,.8,.2,1)] focus-visible:translate-y-0 focus-visible:opacity-100 group-hover/me:translate-y-0 group-hover/me:opacity-100"
        >
          Switch account
          <ArrowUp size={13} weight="bold" className="text-muted" aria-hidden />
        </button>
      )}

      <Link
        href="/profile"
        aria-label="Profile"
        aria-current={onProfile ? "page" : undefined}
        data-sidenav-me
        onClick={() => haptics.select()}
        className={`relative z-20 flex h-12 items-center gap-4 rounded-xl px-[11px] text-[15px] transition-colors ${
          onProfile ? "bg-elevated font-bold text-foreground" : "font-semibold text-muted hover:text-foreground"
        }`}
      >
        <span className="flex w-6 shrink-0 flex-col items-center gap-1">
          {/* A black ring, so the strip and card read as BEHIND the photo. */}
          <span className="rounded-[11px] shadow-[0_0_0_3px_var(--color-background)]">
            <Avatar name={displayName} hue={avatarHue} src={avatarUrl ?? undefined} size={28} />
          </span>
          <span className={`h-[3px] rounded-full ${onProfile ? "w-4 bg-accent" : "w-1 bg-transparent"}`} />
        </span>
        {/* Who you are, as the rail opens: name over @username. */}
        <span data-me-label className={`min-w-0 leading-tight ${labelClass}`}>
          <span className="block truncate text-sm font-bold text-foreground">{displayName}</span>
          {username && <span className="block truncate text-xs font-semibold text-faint">@{username}</span>}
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
