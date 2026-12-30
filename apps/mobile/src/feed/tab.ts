import { useSyncExternalStore } from "react";
import { type FeedTab } from "@hypefy/core/feed-tabs";

/**
 * Which feed Home is showing, kept outside React.
 *
 * The switcher is in the tabs' top bar and the feed is in the Home screen,
 * and neither is the other's parent — the web keeps them in step through
 * the URL (?feed=), which Expo's tab navigator has no equivalent of. A
 * module store is the same idea with no router in it, and it is the pattern
 * nav/hold.ts already uses for the hold menu.
 */
let tab: FeedTab = "foryou";
const watchers = new Set<() => void>();

export const feedTab = {
  get: (): FeedTab => tab,
  set(next: FeedTab) {
    if (next === tab) return;
    tab = next;
    for (const tell of watchers) tell();
  },
  subscribe(tell: () => void) {
    watchers.add(tell);
    return () => void watchers.delete(tell);
  },
};

export function useFeedTab(): FeedTab {
  return useSyncExternalStore(feedTab.subscribe, feedTab.get, feedTab.get);
}
