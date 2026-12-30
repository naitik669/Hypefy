/**
 * The three feeds Home can show, and what they are called.
 *
 * Shared so that the two clients cannot drift: the phone had no way to
 * reach Following or Hype buddies at all (the audit's worst finding on the
 * app), and a switcher that named them differently from the website would
 * be a second mistake rather than a fix.
 */

export type FeedTab = "foryou" | "following" | "hypers";

export const FEED_TABS: readonly { value: FeedTab; label: string }[] = [
  { value: "foryou", label: "For You" },
  { value: "following", label: "Following" },
  { value: "hypers", label: "Hype buddies" },
];

/** A tab name from anywhere untrusted — a URL, a stored value. */
export function asFeedTab(raw: unknown): FeedTab {
  return FEED_TABS.some((t) => t.value === raw) ? (raw as FeedTab) : "foryou";
}

/** What each tab says when it has nothing in it. */
export const FEED_TAB_EMPTY: Record<FeedTab, { title: string; body: string }> = {
  foryou: { title: "Nothing here yet", body: "Follow a few people and their posts turn up here. Pull down to check again." },
  following: {
    title: "Nothing from the people you follow",
    body: "Follow a few more people, or look at For You to find some.",
  },
  hypers: {
    title: "No Hype buddies yet",
    body: "Pick a few close people and their posts come first here. Nobody is told.",
  },
};
