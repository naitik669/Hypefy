/**
 * The sections listed down the left of desktop Settings (his pick ST1,
 * 16 Dec: "two panes, the sections left, the open one right").
 *
 * The same rows as the Settings page itself (settings/page.tsx), grouped as
 * drawn: you, your account, your things. tests/desktop-settings.test.ts holds
 * every href here to a row on that page, so the two cannot drift apart.
 * Web only: the Expo app has no desktop shape.
 */
export type SettingsNavItem = { href: string; label: string };

export const SETTINGS_NAV: SettingsNavItem[][] = [
  [
    { href: "/settings/profile", label: "Edit profile" },
    { href: "/settings/style", label: "Your style" },
    { href: "/marketplace", label: "Marketplace" },
  ],
  [
    { href: "/settings/account", label: "Account" },
    { href: "/settings/security", label: "Security" },
    { href: "/settings/privacy", label: "Privacy" },
    { href: "/settings/notifications", label: "Notifications" },
    { href: "/settings/topics", label: "Topics you follow" },
  ],
  [
    { href: "/library", label: "Library" },
    { href: "/hypers", label: "Hype buddies" },
    { href: "/settings/archive", label: "Archive" },
    { href: "/help", label: "Help" },
  ],
];

/**
 * Which row is open: the one whose path is the page or a parent of it, by
 * whole segments (/settings/profile is open on /settings/profile/photo, and
 * nothing is open on /settings itself, the overview).
 */
export function openNavHref(pathname: string): string | null {
  for (const group of SETTINGS_NAV)
    for (const item of group)
      if (pathname === item.href || pathname.startsWith(`${item.href}/`)) return item.href;
  return null;
}
