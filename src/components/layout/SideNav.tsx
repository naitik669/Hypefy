"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Books,
  Chat,
  Compass,
  Gear,
  House,
  Lightning,
  Plus,
  ShoppingBag,
  Star,
  type Icon as PhosphorIcon,
} from "@phosphor-icons/react";
import { sideNavDestinations, destinationFor } from "@hypefy/core/navigation";
import { haptics } from "@/lib/haptics";
import { RailAccount } from "@/components/layout/RailAccount";
import { ActivityDrawer } from "@/components/notifications/ActivityDrawer";
import { isActivityDrawerOpen, setActivityDrawerOpen, useActivityDrawerOpen } from "@/lib/activity-drawer";

/**
 * Navigation for a screen wide enough to show it.
 *
 * Not a stretched bottom bar. Four destinations on the phone are reachable
 * only by holding a tab down — Search, Library, Marketplace, Settings, in
 * NavHoldMenu — and a mouse cannot hold. Right-click is wired as an alias,
 * which is correct and which nobody discovers. With room to spare, the
 * honest thing is to show them.
 *
 * A rail of icons that opens over the page. It takes 72px of the layout
 * (--sidenav-w) and, while the pointer is on it or focus is inside it, the
 * panel widens to --sidenav-open-w ON TOP of the page with a shadow. The page
 * underneath never moves, which was the point of choosing "over" rather than
 * "push": a feed that jumps sideways whenever the mouse brushes the edge is
 * worse than a rail without labels. Keyboard users get the same opening
 * through :focus-visible, so the labels are there for them as they tab down.
 * Not :focus-within: a clicked link keeps focus, so the rail stayed open over
 * the page until you clicked somewhere else.
 *
 * Where you are is the phone bar's own mark — the icon filled, with a short
 * lime line under it (BottomNav's NavDot) — on a faint grey tile, so the row
 * is findable from across the rail once it is open. Lime is otherwise kept
 * for the one action, Create.
 *
 * Rendered alongside the bottom bar and chosen between by breakpoint, never
 * by measuring the window. The app is server-rendered, and a layout that
 * depends on knowing the viewport width cannot be rendered on the server
 * without either guessing or flashing the wrong one.
 *
 * Web only: the Expo client never has a desktop shape, so there is nothing
 * there for this to match.
 */

/** Icons live here, not in core: a component cannot cross into shared code.
 *  Phosphor, the bottom bar's set, so the same place looks the same. */
const ICONS: Record<string, PhosphorIcon> = {
  "/home": House,
  "/discover": Compass,
  "/shots": Lightning,
  "/messages": Chat,
  // A star, not the phone top bar's bell (asked for on 3 Dec): a hype is a
  // star everywhere else in the app, and most of Activity is hypes.
  "/notifications": Star,
};

/**
 * The quieter group at the foot of the rail, above your photo, under a line
 * (his pick C, 3 Dec): the pages that are not where you spend your time but
 * should never be more than a click away. Not rail entries in core — the
 * phone reaches them by holding a tab — so they are listed here.
 */
const FOOT: { href: string; label: string; Icon: PhosphorIcon }[] = [
  { href: "/marketplace", label: "Marketplace", Icon: ShoppingBag },
  { href: "/library", label: "Library", Icon: Books },
  { href: "/settings", label: "Settings", Icon: Gear },
];

/**
 * Slides a label in from the icon as the rail opens, and back as it closes.
 * The panel's width grows over 200ms; the labels follow it out a beat later
 * (delay on the way in only), so they arrive with the edge rather than
 * appearing in front of it. Asked for on 3 Dec: "A but with a slide".
 */
const LABEL =
  "whitespace-nowrap -translate-x-3 opacity-0 transition-[opacity,translate] duration-200 ease-[cubic-bezier(.2,.8,.2,1)] group-hover/rail:translate-x-0 group-hover/rail:opacity-100 group-hover/rail:delay-75 group-has-[:focus-visible]/rail:translate-x-0 group-has-[:focus-visible]/rail:opacity-100 group-has-[:focus-visible]/rail:delay-75";

export function SideNav({
  currentUserId,
  username,
  avatarUrl,
  avatarHue,
  displayName,
}: {
  currentUserId: string;
  username?: string | null;
  avatarUrl?: string | null;
  avatarHue: number;
  displayName: string;
}) {
  const pathname = usePathname() ?? "";
  const here = destinationFor(pathname);
  const onProfile = here?.href === "/profile";
  const drawerOpen = useActivityDrawerOpen();

  return (
    // Pinned to the window's left edge (asked for on 3 Dec: "the side bar is
    // not aligned to the edge"). Fixed, so it is out of the flow; the shell
    // reserves its closed 72px with padding instead (layout.tsx), so opening
    // the rail still moves nothing. `data-sidenav-rail` is what --col-shift
    // keys on (globals.css).
    // z-[60]: above the column's own full-height surfaces (an open chat and
    // the loading frames are z-50, the Shots stage z-10), so the rail opens
    // over them rather than under; below every veil and dialog (z-70 up).
    <div
      data-sidenav-rail
      className="fixed left-0 top-0 z-[60] hidden h-dvh lg:block"
      style={{ width: "var(--sidenav-w)" }}
    >
      <nav
        aria-label="Main"
        className="group/rail absolute inset-y-0 left-0 flex w-[var(--sidenav-w)] flex-col gap-1 overflow-hidden border-r border-border/60 bg-background px-3 py-4 transition-[width,box-shadow] duration-200 ease-[cubic-bezier(.2,.8,.2,1)] hover:w-[var(--sidenav-open-w)] hover:shadow-[24px_0_48px_rgba(0,0,0,0.6)] has-[:focus-visible]:w-[var(--sidenav-open-w)] has-[:focus-visible]:shadow-[24px_0_48px_rgba(0,0,0,0.6)] lg:flex"
      >
        {/* "H." closed, "Hypefy." open: the letters grow out between the H
            and the dot, so the dot travels right as they appear. */}
        <Link
          href="/home"
          aria-label="Hypefy home"
          data-rail-logo
          className="mb-4 flex h-10 items-baseline px-3 pt-1 text-2xl font-black tracking-tight"
        >
          H
          <span
            aria-hidden
            className="inline-block max-w-0 overflow-hidden opacity-0 transition-[max-width,opacity] duration-200 ease-[cubic-bezier(.2,.8,.2,1)] group-hover/rail:max-w-[5ch] group-hover/rail:opacity-100 group-has-[:focus-visible]/rail:max-w-[5ch] group-has-[:focus-visible]/rail:opacity-100"
          >
            ypefy
          </span>
          <span className="text-accent">.</span>
        </Link>

        {sideNavDestinations().map((d) => {
          const Icon = ICONS[d.href] ?? House;
          // The star opens Activity as a drawer over the page (AP1) and shows
          // as where you are while it is open; the rest light up for the page.
          const activity = d.href === "/notifications";
          const on = activity && drawerOpen ? true : drawerOpen ? false : here?.href === d.href;
          return (
            <Link
              key={d.href}
              href={d.href}
              // aria-current, not role="tab": these are links that load a page.
              // The ARIA tab pattern would promise arrow-key navigation between
              // them that does not exist — the same correction the creator and
              // activity strips needed.
              aria-current={on ? "page" : undefined}
              data-sidenav={d.href}
              aria-expanded={activity ? drawerOpen : undefined}
              onClick={(e) => {
                haptics.select();
                // A plain click toggles the drawer. A modified click (new tab)
                // and a click while already on the Activity page stay links.
                if (!activity || pathname === "/notifications" || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                setActivityDrawerOpen(!isActivityDrawerOpen());
              }}
              className={`flex h-11 shrink-0 items-center gap-4 rounded-xl px-[12px] text-[15px] transition-colors ${
                on ? "bg-elevated font-bold text-foreground" : "font-semibold text-muted hover:bg-elevated/60 hover:text-foreground"
              }`}
            >
              <span className="flex w-6 shrink-0 flex-col items-center gap-1">
                <Icon size={22} weight={on ? "fill" : "regular"} aria-hidden />
                <span
                  data-rail-mark={on ? "on" : undefined}
                  className={`h-[3px] rounded-full ${on ? "w-4 bg-accent" : "w-1 bg-transparent"}`}
                />
              </span>
              <span className={LABEL}>{d.label}</span>
            </Link>
          );
        })}

        {/* The phone's centre (+) tab. Opens the composer, which offers Post,
            Shot, Show and Live; the phone's hold menu on (+) jumps straight to
            one, and a mouse cannot hold. */}
        <Link
          href="/create"
          aria-label="Create"
          data-sidenav-create
          onClick={() => haptics.select()}
          className="mt-3 flex h-11 shrink-0 items-center gap-4 rounded-[14px] bg-accent px-[11px] text-[15px] font-extrabold text-accent-ink transition-[filter] hover:brightness-105"
        >
          <Plus size={22} weight="bold" aria-hidden className="shrink-0" />
          <span className={LABEL}>Create</span>
        </Link>

        {/* The foot group, pushed to the bottom with you, under a line. */}
        <div data-rail-foot className="mt-auto flex flex-col gap-1 border-t border-border/60 pt-2">
          {FOOT.map(({ href, label, Icon }) => {
            const on = pathname === href || pathname.startsWith(`${href}/`);
            return (
              <Link
                key={href}
                href={href}
                aria-current={on ? "page" : undefined}
                data-sidenav={href}
                onClick={() => haptics.select()}
                className={`flex h-10 shrink-0 items-center gap-4 rounded-xl px-[12px] text-[14px] transition-colors ${
                  on ? "bg-elevated font-bold text-foreground" : "font-semibold text-faint hover:bg-elevated/60 hover:text-foreground"
                }`}
              >
                <span className="flex w-6 shrink-0 justify-center">
                  <Icon size={20} weight={on ? "fill" : "regular"} aria-hidden />
                </span>
                <span className={LABEL}>{label}</span>
              </Link>
            );
          })}
        </div>

        {/* You, at the foot of the rail, and the account switch (RailAccount). */}
        <RailAccount
          currentUserId={currentUserId}
          username={username}
          labelClass={LABEL}
          displayName={displayName}
          avatarUrl={avatarUrl}
          avatarHue={avatarHue}
          onProfile={onProfile}
        />
      </nav>
      <ActivityDrawer />
    </div>
  );
}
