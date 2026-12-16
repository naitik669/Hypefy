"use client";

import { createPortal } from "react-dom";

/**
 * The right-hand panel of desktop Library (his pick LB3, 16 Dec): your
 * playlists, and any you have been invited to, beside everything you saved.
 * The same playlist shelf the phone shows above its grid, holding and
 * dragging to reorder included, moved here; globals.css narrows the page to
 * the space left of it while it is in the document.
 *
 * Portalled to <body>: the page sits inside SwipeNav, whose transform would
 * make a `fixed` child position itself against the page instead of the
 * window. Only mounted where the window is wide and the pointer fine
 * (useWideShots in SavedScreen). Web only, a platform-forced difference
 * under the parity rule: the Expo app has no desktop shape.
 */
export function LibraryPanel({ children }: { children: React.ReactNode }) {
  if (typeof document === "undefined") return null;
  return createPortal(
    <aside
      data-library-panel
      aria-label="Playlists"
      className="fixed inset-y-0 right-0 z-10 w-[var(--library-panel-w)] overflow-y-auto bg-[#0f0f0f] pb-10 pt-6"
    >
      <p className="px-5 pb-2 text-[11px] font-extrabold uppercase tracking-[0.1em] text-faint">Playlists</p>
      {children}
    </aside>,
    document.body,
  );
}
