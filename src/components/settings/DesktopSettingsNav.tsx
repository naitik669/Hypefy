"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { SETTINGS_NAV, openNavHref } from "@/lib/settings-nav";

/**
 * Settings' sections down the left on a desktop (his pick ST1, 16 Dec), so
 * going from Privacy to Notifications is one click rather than back and
 * forward. The open section fills the rest of the window (globals.css pins
 * the page there while this list is shown).
 *
 * Rendered on every screen size and shown only at
 * (min-width: 1024px) and (pointer: fine) by globals.css, as the Messages
 * pane is: a phone or tablet keeps Settings as one list. Web only, a
 * platform-forced difference under the parity rule: the Expo app has no
 * desktop shape.
 */
export function DesktopSettingsNav() {
  const open = openNavHref(usePathname() ?? "");
  return (
    <nav
      aria-label="Settings sections"
      data-settings-nav
      className="fixed inset-y-0 left-[var(--sidenav-w)] z-10 w-[280px] flex-col overflow-y-auto bg-background px-4 pb-8 pt-6"
    >
      <Link href="/settings" className="px-3 pb-4 text-2xl font-extrabold">
        Settings
      </Link>
      {SETTINGS_NAV.map((group, i) => (
        <div key={i} className="flex flex-col gap-0.5">
          {i > 0 && <div aria-hidden className="mx-3 my-2 h-px bg-border" />}
          {group.map((item) => {
            const on = item.href === open;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={on ? "page" : undefined}
                className={`flex h-10 items-center rounded-xl px-3 text-[13px] font-bold transition-colors ${
                  on ? "bg-elevated text-foreground" : "text-muted hover:bg-white/[0.04] hover:text-foreground"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
