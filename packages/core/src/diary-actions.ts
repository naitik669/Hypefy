/**
 * The words and the quick row for answering someone's page, shared by the
 * web's useDiaryActions and the phone's Spotlight. Moved from
 * src/components/diary/useDiaryActions.ts.
 */

/** What to say when an emoji, a reply or a hype on a page is refused. */
export function sendError(message: string | undefined): string {
  if (message?.includes("No active note")) return "This page has ended.";
  if (message?.includes("dm_restricted")) return "They only take DMs from people they follow.";
  if (message?.includes("blocked") || message?.includes("Blocked")) return "You can't reply to this account.";
  return "Couldn't send. Try again.";
}

/** The reactions a tap away; the ⋯ beside them reaches the rest. Five, so
 *  the row still has room for ⋯, the star and the arrow on a card. */
export const QUICK_EMOJIS = ["❤️", "😂", "🥰", "😮", "😢"] as const;
