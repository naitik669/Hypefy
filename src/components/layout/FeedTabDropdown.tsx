"use client";

import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter, useSearchParams } from "next/navigation";
import { Check, ChevronDown } from "lucide-react";
import { FloatingMenu } from "@/components/ui/FloatingMenu";
import { haptics } from "@/lib/haptics";

export type FeedTab = "foryou" | "following" | "hypers";

/**
 * The tabs you can switch to.
 *
 * There was a Favourites tab too: a second private list of people, with
 * nearly the same purpose as Hypers and one entry in the whole app. The two
 * are one list now (migration 0111 moved everyone across), so an old
 * ?feed=favourite link simply falls back to For You.
 */
const OPTIONS: { value: FeedTab; label: string }[] = [
  { value: "foryou", label: "For You" },
  { value: "following", label: "Following" },
  { value: "hypers", label: "Hype buddies" },
];

/** Reads the active feed tab from the URL (?feed=), defaulting to "foryou". */
export function useFeedTab(): FeedTab {
  const params = useSearchParams();
  const raw = params.get("feed");
  return (OPTIONS.some((o) => o.value === raw) ? raw : "foryou") as FeedTab;
}

/**
 * Wordmark + tiny chevron that opens a small anchored menu for switching
 * the home feed's tab. Selecting an option updates the `?feed=` URL param;
 * FeedList reads the same param via useFeedTab so the two stay in sync
 * without any shared client state.
 */
export function FeedTabDropdown() {
  const router = useRouter();
  const active = useFeedTab();
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<{ left: number; top: number } | null>(null);

  function select(tab: FeedTab) {
    haptics.tap();
    setOpen(false);
    router.replace(tab === "foryou" ? "/home" : `/home?feed=${tab}`, { scroll: false });
  }

  /**
   * Toggle on pointerdown, not click.
   *
   * While the menu is open its click-catcher covers the whole viewport,
   * including this button, so the button never receives a pointerdown — the
   * catcher does, and closes. Tapping the wordmark again therefore closes and
   * cannot re-open. With onClick the behaviour was browser-dependent: the
   * pointerdown target (the catcher) is detached before pointerup, and where
   * the resulting click lands is not something to rely on.
   */
  function toggle() {
    if (open) return; // the catcher owns closing
    const r = btnRef.current?.getBoundingClientRect();
    if (r) setAnchor({ left: r.left, top: r.bottom + 8 });
    setOpen(true);
  }

  return (
    <div className="relative">
      <button
        ref={btnRef}
        type="button"
        onPointerDown={toggle}
        aria-label="Switch feed"
        aria-expanded={open}
        aria-haspopup="menu"
        className="relative flex items-center rounded-full px-1.5 py-1 transition-colors active:scale-95"
      >
        <span className="relative text-xl font-extrabold tracking-tight">
          {active === "foryou" ? (
            <>
              Hypefy
              {/* The accent dot hangs off the right instead of sitting in the
                  flow. In the flow it added ~8px to the wordmark's measured
                  width, so centring the whole string left the WORD about 4px
                  left of centre — the bit that still looked crooked after the
                  chevron was taken out of the flow. */}
              <span className="absolute left-full top-0 text-accent" aria-hidden>
                .
              </span>
            </>
          ) : (
            OPTIONS.find((o) => o.value === active)?.label
          )}
        </span>
        {/* Absolutely positioned, so it is out of the flow entirely and the
            wordmark is what gets centred by the top bar. In the flow it took
            its own width plus a gap, which pushed "Hypefy." left of centre by
            about half that — the reason the title never looked quite straight.

            Hidden until the menu is open, at the cost of the discoverability
            it was added for: the label still changes to the active tab's name
            once you leave For You, so the header answers "which feed am I
            looking at?" even when the chevron is not showing. */}
        <ChevronDown
          size={16}
          className={`pointer-events-none absolute left-full top-1/2 -translate-y-1/2 text-muted transition-all duration-200 ${
            // Clear the accent dot, which now hangs past the button's edge.
            active === "foryou" ? "ml-2.5" : "ml-1"
          } ${open ? "rotate-180 opacity-100" : "opacity-0"}`}
          aria-hidden
        />
      </button>

      {/* Portalled to <body> on purpose.
          FloatingMenu's click-catcher is `fixed inset-0`, but the top bar has
          backdrop-blur-xl, and a backdrop-filter creates a containing block for
          fixed-position descendants. Rendered in place, the "full-screen"
          catcher was clipped to the 56px header — measured at 548x55 in a
          563x419 viewport — so tapping anywhere below the bar could not close
          the menu. Both the catcher and the menu move out together, so their
          z-order relative to each other is unchanged. */}
      {open &&
        anchor &&
        typeof document !== "undefined" &&
        createPortal(
          <FloatingMenu
            open
            onClose={() => setOpen(false)}
            className="fixed w-48"
            style={{ left: anchor.left, top: anchor.top }}
            origin="top-left"
          >
            {OPTIONS.map((o) => (
              <button
                key={o.value}
                type="button"
                role="menuitem"
                onClick={() => select(o.value)}
                className={`flex w-full items-center justify-between px-4 py-2.5 text-left text-sm transition-colors hover:bg-white/5 ${
                  active === o.value ? "font-bold text-foreground" : "text-muted"
                }`}
              >
                {o.label}
                {active === o.value && <Check size={15} className="text-accent" />}
              </button>
            ))}
          </FloatingMenu>,
          document.body,
        )}
    </div>
  );
}

/**
 * The same switch as a row of tabs, for the desktop.
 *
 * The phone switches feeds from the wordmark in Home's top bar. The desktop
 * has no top bar — the rail is its navigation and carries the logo — so the
 * three feeds sit as tabs at the top of the column instead (the 3a layout
 * picked on 3 Dec). Same ?feed= param, same options, so a link or a reload
 * lands on the same feed on either. A platform-forced difference from the
 * Expo app, which only ever has the phone's top bar.
 *
 * Links, with aria-current, rather than the ARIA tab pattern: each loads a
 * different feed by URL, and the tab pattern would promise arrow-key
 * movement these do not implement.
 *
 * Two looks for the one switch: "tabs", underlined, at the top of the column
 * between 1024 and 1280px; "pill", a squircle segmented control at the top of
 * the right-hand column from 1280px, where that column exists (asked for on
 * 3 Dec, from the 3a sketch). The pill holds For You and Following only
 * ("only follow following should be there"); Hype buddies stays in the tabs
 * and the phone's menu, and its ?feed=hypers link still works.
 */
export function FeedTabs({ variant = "tabs" }: { variant?: "tabs" | "pill" }) {
  const pill = variant === "pill";
  const router = useRouter();
  const active = useFeedTab();
  return (
    <nav
      aria-label="Feeds"
      data-feed-switch={variant}
      className={pill ? "flex rounded-[16px] border border-border/60 bg-surface p-1" : "flex gap-7 px-1"}
    >
      {(pill ? OPTIONS.filter((o) => o.value !== "hypers") : OPTIONS).map((o) => {
        const on = active === o.value;
        return (
          <a
            key={o.value}
            href={o.value === "foryou" ? "/home" : `/home?feed=${o.value}`}
            aria-current={on ? "page" : undefined}
            data-feed-tab={o.value}
            onClick={(e) => {
              // A plain click switches in place, like the phone's menu; a
              // middle- or modified click still opens a new tab from the href.
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
              e.preventDefault();
              haptics.tap();
              router.replace(o.value === "foryou" ? "/home" : `/home?feed=${o.value}`, { scroll: false });
            }}
            className={
              pill
                ? `flex-1 whitespace-nowrap rounded-[12px] py-2 text-center text-[13px] font-bold transition-colors ${
                    on ? "bg-elevated text-foreground" : "text-faint hover:text-muted"
                  }`
                : `relative py-4 text-[15px] font-bold transition-colors ${
                    on ? "text-foreground" : "text-faint hover:text-muted"
                  }`
            }
          >
            {o.label}
            {!pill && (
              <span
                aria-hidden
                className={`absolute inset-x-0 bottom-0 h-[2px] rounded-full ${on ? "bg-accent" : "bg-transparent"}`}
              />
            )}
          </a>
        );
      })}
    </nav>
  );
}
