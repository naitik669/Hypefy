"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import NotificationsPage from "@/app/(app)/notifications/page";
import { ActivityInDrawer, setActivityDrawerOpen, useActivityDrawerOpen } from "@/lib/activity-drawer";

/**
 * Activity as a drawer (his pick AP1, 16 Dec): the rail's star slides a
 * 400px panel out from the rail, over the page, and dims the page behind it.
 * The page underneath never changes. A row opens its post or Shot as a link,
 * which also closes the drawer; so do Esc, a click on the dimmed page, and
 * the star again.
 *
 * It holds the same Activity screen as /notifications (list, filter chips,
 * Tune, Read all), told by ActivityInDrawer to leave out its detail pane and
 * back button. Mounted only while open, so Activity loads when it is asked
 * for, not on every page.
 *
 * Desktop only, a platform-forced difference under the parity rule: the rail
 * exists only from lg, and phones (web and Expo) keep Activity as a page.
 */
export function ActivityDrawer() {
  const open = useActivityDrawerOpen();
  const pathname = usePathname();
  // Kept mounted for the slide-out, then dropped.
  const [shown, setShown] = useState(open);
  if (open && !shown) setShown(true);
  const panel = useRef<HTMLElement>(null);

  // Focus moves into the drawer as it opens. Left on the star, it would hold
  // the rail open (the rail widens while anything in it has focus) over the
  // drawer's left edge.
  useEffect(() => {
    if (open) panel.current?.focus({ preventScroll: true });
  }, [open, shown]);

  // Going anywhere (a row, the rail) closes it.
  useEffect(() => {
    setActivityDrawerOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setActivityDrawerOpen(false);
      // A keyboard close goes back to where it was opened from.
      document.querySelector<HTMLElement>('[data-sidenav="/notifications"]')?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!shown || typeof document === "undefined") return null;
  return createPortal(
    <div data-activity-drawer={open ? "open" : "closing"}>
      <div
        aria-hidden
        data-activity-drawer-veil
        onClick={() => setActivityDrawerOpen(false)}
        className={`fixed inset-y-0 left-[var(--sidenav-w)] right-0 z-[58] bg-black/60 ${open ? "activity-veil-in" : "activity-veil-out"}`}
      />
      <aside
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-label="Activity"
        data-activity-drawer-panel
        onAnimationEnd={() => {
          if (!open) setShown(false);
        }}
        className={`thin-scrollbar fixed inset-y-0 left-[var(--sidenav-w)] z-[59] w-[400px] overflow-y-auto overscroll-contain border-r outline-none border-border bg-[#0f0f0f] shadow-[30px_0_80px_rgba(0,0,0,0.8)] ${open ? "activity-drawer-in" : "activity-drawer-out"}`}
      >
        <ActivityInDrawer.Provider value>
          <NotificationsPage />
        </ActivityInDrawer.Provider>
      </aside>
    </div>,
    document.body,
  );
}
