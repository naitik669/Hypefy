"use client";

import { useWideShots } from "@/lib/wide-shots";

/**
 * Marks a profile as laid out for the desktop (his pick "Cover",
 * 24 Dec: a tall banner with the photo, name, numbers and buttons on it, the
 * grid three across). Renders nothing visible; its presence is what globals.css
 * keys the wide profile on ([data-desktop-wide] widens the page,
 * [data-profile-wide] rearranges the header and grids). Only with a mouse
 * and room: phones and tablets keep the phone profile. Web only, a
 * platform-forced difference under the parity rule: the Expo app has no
 * desktop shape.
 */
export function DesktopWideMark() {
  const wide = useWideShots();
  return wide ? <span hidden data-desktop-wide="" data-profile-wide="" /> : null;
}
