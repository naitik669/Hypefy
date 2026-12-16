"use client";

import { createContext, useContext, useSyncExternalStore } from "react";

/**
 * Activity as a drawer on the desktop (his pick AP1, 16 Dec: "activity
 * should be a popup sliding not a new page"). The rail's star opens it over
 * the page instead of going to /notifications; /notifications stays a page
 * for phones and for links.
 *
 * One open flag for the whole window, held outside React so the rail (which
 * toggles it) and the drawer (which shows it) need no shared parent.
 */
let open = false;
const listeners = new Set<() => void>();

export function isActivityDrawerOpen() {
  return open;
}

export function setActivityDrawerOpen(next: boolean) {
  if (open === next) return;
  open = next;
  listeners.forEach((l) => l());
}

export function subscribeActivityDrawer(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useActivityDrawerOpen() {
  return useSyncExternalStore(subscribeActivityDrawer, isActivityDrawerOpen, () => false);
}

/** True inside the drawer: the Activity screen then shows its list only (no
 *  detail pane, no back button) and each row opens its post as a link. */
export const ActivityInDrawer = createContext(false);
export const useInActivityDrawer = () => useContext(ActivityInDrawer);
