"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, X } from "lucide-react";
import { safeBack } from "@/lib/safe-back";
import type { WallTerms } from "@hypefy/core/billing/wall";

/** The pieces the two payment walls share, so they cannot come to differ. */

export function WallClose({ className = "bg-elevated" }: { className?: string }) {
  const router = useRouter();
  return (
    <button
      type="button"
      onClick={() => safeBack(router)}
      aria-label="Close"
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-foreground transition active:scale-95 ${className}`}
    >
      <X size={20} />
    </button>
  );
}

/** The price and the renewal, always above the button they are about. */
export function WallBuy({
  terms,
  label,
  busy,
  onBuy,
}: {
  terms: WallTerms;
  label: string;
  busy: boolean;
  onBuy: () => void;
}) {
  return (
    <div className="flex flex-col gap-3" data-wall-buy>
      <p className="text-center text-[13px] leading-snug text-[#a0a0a0] [text-wrap:balance]">
        <strong className="font-bold text-foreground">{terms.lead}</strong> {terms.rest}
      </p>
      <button
        type="button"
        onClick={onBuy}
        disabled={busy}
        className="flex h-14 w-full items-center justify-center gap-2 rounded-[18px] bg-accent text-[17px] font-extrabold text-accent-ink transition active:scale-[0.99] disabled:opacity-70"
      >
        {busy && <Loader2 size={18} className="animate-spin" />}
        {label}
      </button>
    </div>
  );
}

/** Where the button would be, when there is nothing to buy here. */
export function WallNote({ children }: { children: React.ReactNode }) {
  return <p className="rounded-[18px] bg-surface px-5 py-5 text-center text-sm text-muted">{children}</p>;
}

export function WallManage({ title }: { title: string }) {
  return (
    <Link
      href="/settings/subscription"
      className="flex min-h-14 items-center justify-between gap-3 rounded-[18px] bg-elevated px-5 py-3 transition active:scale-[0.99]"
    >
      <span className="text-[17px] font-extrabold">{title}</span>
      <span className="text-sm font-semibold text-muted">Manage plan</span>
    </Link>
  );
}

const LINK = "flex min-h-11 items-center px-2.5 text-[#a0a0a0] underline underline-offset-2 hover:text-foreground";

/**
 * Terms, Privacy, and any extra link the wall adds. The app also has Restore
 * here, for a plan bought on another phone; a plan bought on the website is
 * on the account already, so there is nothing to restore.
 */
export function WallLinks({ children }: { children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap justify-center gap-1 text-[13px]">
      {children}
      <Link href="/terms#paid" className={LINK}>Terms</Link>
      <Link href="/privacy" className={LINK}>Privacy</Link>
    </div>
  );
}

export const WALL_LINK = LINK;
