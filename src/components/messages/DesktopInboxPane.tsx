"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { MessageCircle } from "lucide-react";

/**
 * Messages in two panes on a desktop (9 Dec audit: Messages never split, so
 * opening a chat covered the list). The list stays on the left and the open
 * chat fills the rest; with no chat open, the right says so.
 *
 * Web only, and a platform-forced difference from the Expo app under the
 * parity rule: a phone has room for one of the two, so there the chat still
 * slides over the list. Shown only where globals.css allows it — a window
 * 1024px or wider with a mouse — and only on the inbox and an open chat, not
 * on the Vault, the locked chats, a new message or a chat's info pages.
 *
 * Shown or hidden from the pathname on the client: the messages layout does
 * not re-render on a client navigation, so a server decision would stick to
 * the page the visit started on.
 */
export function inboxPaneShownOn(pathname: string): "inbox" | "chat" | null {
  if (pathname === "/messages") return "inbox";
  const m = pathname.match(/^\/messages\/([^/]+)$/);
  if (!m) return null;
  // Sibling routes under /messages that are not a chat.
  if (["new", "vault", "locked", "diary", "spotlight", "pages"].includes(m[1])) return null;
  return "chat";
}

/*
 * Its scrollbar is thin and faint on a clear track (10 Dec: "the scrollbar is
 * a bit too off"): Windows drew a wide light-grey bar down the seam between
 * the list and the chat. The gutter is kept so rows do not shift when it
 * appears.
 */
export function DesktopInboxPane({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "";
  const shown = inboxPaneShownOn(pathname);
  return (
    <>
      <aside
        data-inbox-pane
        hidden={shown === null}
        aria-label="Chats"
        className="fixed inset-y-0 left-[var(--sidenav-w)] z-40 w-[360px] flex-col overflow-y-auto overscroll-contain border-r border-border/60 bg-background pb-4 [scrollbar-color:rgba(255,255,255,0.14)_transparent] [scrollbar-gutter:stable] [scrollbar-width:thin]"
      >
        {children}
      </aside>
      {shown === "inbox" && (
        <div
          data-inbox-empty
          className="fixed inset-y-0 left-[calc(var(--sidenav-w)+360px)] right-0 z-40 flex-col items-center justify-center gap-3 bg-background px-8 text-center"
        >
          <span className="flex h-16 w-16 items-center justify-center rounded-full border-2 border-white/80">
            <MessageCircle size={30} />
          </span>
          <p className="text-lg font-extrabold">Your messages</p>
          <p className="max-w-[280px] text-sm text-muted">Pick a chat on the left, or start a new one.</p>
          <Link
            href="/messages/new"
            className="mt-2 rounded-xl bg-accent px-5 py-2.5 text-sm font-bold text-accent-ink transition-transform active:scale-[0.98]"
          >
            New message
          </Link>
        </div>
      )}
    </>
  );
}
